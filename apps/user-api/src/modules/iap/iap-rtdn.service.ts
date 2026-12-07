import {
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { OAuth2Client } from 'google-auth-library';
import { IapService } from './iap.service';
import { SubscriptionService } from './subscription.service';
import { IapRtdnEventRepository } from './repositories/iap-rtdn-event.repository';
import {
  RtdnVoidedProductType,
  type PubSubPushBody,
  type RtdnDeveloperNotification,
} from './types/iap.types';
import {
  RECEIPT_VALIDATOR,
  type ReceiptValidator,
} from './validators/receipt-validator';

/**
 * M18 · Play Real-time developer notifications (Pub/Sub push). One-time
 * product refunds / chargebacks (`voidedPurchaseNotification`) take the RG
 * back at once; the daily voided-purchases job is the safety net.
 * M19: subscription notifications re-read the token from the store;
 * refunded subscription orders revoke their term.
 *
 * Auth: the push's OIDC token (audience IAP_RTDN_AUDIENCE, sender
 * IAP_RTDN_SERVICE_ACCOUNT_EMAIL). Until IAP_RTDN_AUDIENCE is set the route
 * answers 404 (stub until the Play Console / Pub/Sub set-up exists). With
 * the fake validator (local / tests only) no token is needed.
 */
@Injectable()
export class IapRtdnService {
  private readonly logger = new Logger(IapRtdnService.name);
  private readonly jwt = new OAuth2Client();

  constructor(
    private readonly iap: IapService,
    private readonly subs: SubscriptionService,
    private readonly events: IapRtdnEventRepository,
    @Inject(RECEIPT_VALIDATOR) private readonly validator: ReceiptValidator,
  ) {}

  /** Throws to make Pub/Sub retry when processing fails; malformed or foreign messages are acknowledged. */
  async handle(
    authorization: string | undefined,
    body: PubSubPushBody,
  ): Promise<void> {
    await this.assertPushAuth(authorization);

    const messageId = body?.message?.messageId ?? body?.message?.message_id;
    let n: RtdnDeveloperNotification;
    try {
      n = JSON.parse(
        Buffer.from(body?.message?.data ?? '', 'base64').toString('utf8'),
      ) as RtdnDeveloperNotification;
    } catch {
      this.logger.warn(`rtdn: undecodable message ${String(messageId)}`);
      return;
    }
    if (!messageId || !n || typeof n !== 'object') {
      this.logger.warn('rtdn: message without id or data');
      return;
    }
    const pkg = process.env.GOOGLE_PLAY_PACKAGE_NAME;
    if (pkg && n.packageName && n.packageName !== pkg) {
      this.logger.warn('rtdn: message for another package');
      return;
    }

    const voided = n.voidedPurchaseNotification;
    const event = await this.events.begin({
      messageId,
      type: voided
        ? 'voided'
        : n.oneTimeProductNotification
          ? 'one_time'
          : n.subscriptionNotification
            ? 'subscription'
            : n.testNotification
              ? 'test'
              : 'unknown',
      purchaseToken:
        voided?.purchaseToken ??
        n.oneTimeProductNotification?.purchaseToken ??
        n.subscriptionNotification?.purchaseToken,
      payload: n as unknown as Record<string, unknown>,
    });
    if (event.processedAt) return;

    try {
      if (
        voided?.purchaseToken &&
        voided.productType !== RtdnVoidedProductType.SUBSCRIPTION
      ) {
        await this.iap.voidTokens([voided.purchaseToken]);
      }
      // M19: a refunded subscription order revokes its term (Subscriptions #16).
      if (
        voided?.purchaseToken &&
        voided.productType === RtdnVoidedProductType.SUBSCRIPTION
      ) {
        await this.subs.voidOrders([
          {
            purchaseToken: voided.purchaseToken,
            orderId: voided.orderId ?? null,
            voidedAt: new Date(Number(n.eventTimeMillis ?? Date.now())),
            kind: 'subscription',
          },
        ]);
      }
      // M19: renewed / cancelled / in grace / on hold / expired …: re-read
      // the token from the store (an unknown token waits for the client's verify).
      if (n.subscriptionNotification?.purchaseToken) {
        await this.subs.onStoreNotification(
          n.subscriptionNotification.purchaseToken,
        );
      }
      // oneTimeProductNotification (purchased / cancelled): the client's
      // verify grants; nothing to do here.
      await this.events.markProcessed(messageId);
    } catch (error) {
      await this.events.markFailed(messageId, String(error));
      this.logger.error(`rtdn ${messageId} failed: ${String(error)}`);
      throw error;
    }
  }

  private async assertPushAuth(authorization: string | undefined) {
    if (this.validator.name === 'fake') return;
    const audience = process.env.IAP_RTDN_AUDIENCE;
    if (!audience) throw new NotFoundException();

    const idToken = /^Bearer (.+)$/.exec(authorization ?? '')?.[1];
    if (!idToken) throw new UnauthorizedException();
    try {
      const ticket = await this.jwt.verifyIdToken({ idToken, audience });
      const payload = ticket.getPayload();
      const expected = process.env.IAP_RTDN_SERVICE_ACCOUNT_EMAIL;
      if (
        !payload?.email_verified ||
        (expected && payload.email !== expected)
      ) {
        throw new Error('unexpected push identity');
      }
    } catch (error) {
      this.logger.warn(`rtdn: rejected push token: ${String(error)}`);
      throw new UnauthorizedException();
    }
  }
}
