import { Inject, Injectable, Logger, forwardRef } from '@nestjs/common';
import { InboxService } from '@/modules/inbox/inbox.service';
import {
  InboxMessageType,
  type InboxWriteInput,
} from '@/modules/inbox/types/inbox.types';
import { findNt } from './notif.catalog';
import { NotifSendService, type SendRequest } from './notif-send.service';
import { NotifSourcesRepository } from './repositories/notif-sources.repository';

/**
 * Server events → Inbox leg + queued push (Architecture "Trigger engine").
 * The Inbox write is the mandatory leg and happens first; the push is
 * best-effort and goes through the send service guardrails. Every method
 * is fire-and-forget for the caller: it never throws into the game flow.
 */
@Injectable()
export class NotifTriggerService {
  private readonly logger = new Logger(NotifTriggerService.name);

  constructor(
    private readonly send: NotifSendService,
    private readonly sources: NotifSourcesRepository,
    @Inject(forwardRef(() => InboxService))
    private readonly inbox: InboxService,
  ) {}

  /** NT-017: a bid was passed (not a self-raise). Its refund is an Inbox receipt. */
  async auctionOutbid(e: {
    userId: string;
    auctionId: string;
    refundedBidId: string;
    newBidId: string;
    plateAssetId: number;
    currentBid: number;
    endsAt: Date;
  }): Promise<void> {
    await this.safe('NT-017', async () => {
      const plate = await this.sources.plateLabel(e.plateAssetId);
      await this.writeInbox({
        userId: e.userId,
        type: InboxMessageType.AUCTION_REFUND,
        sourceRef: `bid:${e.refundedBidId}`,
        vars: { plate_no: plate },
        deeplink: `sultanx://auction/${e.auctionId}`,
      });
      await this.push({
        userId: e.userId,
        nt: 'NT-017',
        variant: 'A',
        triggerRef: `bid:${e.newBidId}`,
        vars: {
          plate_number: plate,
          current_bid: e.currentBid,
          id: e.auctionId,
        },
        expiresAt: e.endsAt.toISOString(),
      });
    });
  }

  /** NT-018 Won: Inbox (life of the account) + transactional push. */
  async auctionWon(e: {
    userId: string;
    auctionId: string;
    plateAssetId: number;
    finalBid: number;
    leaseEnd: Date;
  }): Promise<void> {
    await this.safe('NT-018', async () => {
      const plate = await this.sources.plateLabel(e.plateAssetId);
      await this.writeInbox({
        userId: e.userId,
        type: InboxMessageType.AUCTION_RESULT,
        sourceRef: `auction:${e.auctionId}`,
        template: 'won',
        vars: { plate_no: plate, final_bid: e.finalBid },
        deeplink: 'sultanx://garage',
      });
      await this.push({
        userId: e.userId,
        nt: 'NT-018',
        variant: 'B',
        triggerRef: `won:${e.auctionId}`,
        vars: {
          plate_number: plate,
          final_bid: e.finalBid,
          lease_end: e.leaseEnd.toISOString().slice(0, 10),
          id: e.auctionId,
        },
      });
    });
  }

  /**
   * NT-018 Refund: a losing bid returned at close (Inbox, life of the
   * account). Cancelled auctions get the Inbox receipt only: the GDD refund
   * push says "closed at {final_bid}".
   */
  async auctionRefund(e: {
    userId: string;
    auctionId: string;
    bidId: string;
    plateAssetId: number;
    refundRg: number;
    finalBid: number;
    cancelled: boolean;
  }): Promise<void> {
    await this.safe('NT-018', async () => {
      const plate = await this.sources.plateLabel(e.plateAssetId);
      await this.writeInbox({
        userId: e.userId,
        type: InboxMessageType.AUCTION_REFUND,
        sourceRef: `bid:${e.bidId}`,
        vars: { plate_no: plate, refund_rg: e.refundRg },
        deeplink: `sultanx://auction/${e.auctionId}`,
      });
      if (e.cancelled) return;
      await this.push({
        userId: e.userId,
        nt: 'NT-018',
        variant: 'C',
        triggerRef: `refund:${e.bidId}`,
        vars: {
          plate_number: plate,
          final_bid: e.finalBid,
          refund_rg: e.refundRg,
          id: e.auctionId,
        },
      });
    });
  }

  /** Queues a push when the type has GDD copy; types without copy wait for it. */
  async push(req: SendRequest): Promise<void> {
    const item = findNt(req.nt);
    if (!item?.push) return;
    if (!req.copy && item.variants.length === 0) {
      this.logger.debug(`${req.nt}: no GDD copy yet, push skipped`);
      return;
    }
    await this.send.enqueue(req);
  }

  async writeInbox(input: InboxWriteInput): Promise<void> {
    await this.inbox.write(input);
  }

  private async safe(nt: string, run: () => Promise<void>): Promise<void> {
    try {
      await run();
    } catch (err) {
      this.logger.error(`${nt} trigger failed: ${String(err)}`);
    }
  }
}
