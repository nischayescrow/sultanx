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

  /**
   * NT-017: the Captain lost the lead (Max bid; M20). Push only: their max
   * stays in escrow until the close (Number Plate Economy #16), so there is
   * no refund receipt here.
   */
  async auctionOutbid(e: {
    userId: string;
    auctionId: string;
    newBidId: string;
    plate: string;
    currentBid: number;
    endsAt: Date;
  }): Promise<void> {
    await this.safe('NT-017', async () => {
      await this.push({
        userId: e.userId,
        nt: 'NT-017',
        variant: 'A',
        triggerRef: `bid:${e.newBidId}`,
        vars: {
          plate_number: e.plate,
          current_bid: e.currentBid,
          id: e.auctionId,
        },
        expiresAt: e.endsAt.toISOString(),
      });
    });
  }

  /** NT-018 Won (permanent ownership): Inbox (life of the account) + transactional push. */
  async auctionWon(e: {
    userId: string;
    auctionId: string;
    plate: string;
    finalBid: number;
  }): Promise<void> {
    await this.safe('NT-018', async () => {
      await this.writeInbox({
        userId: e.userId,
        type: InboxMessageType.AUCTION_RESULT,
        sourceRef: `auction:${e.auctionId}`,
        template: 'won',
        vars: { plate_no: e.plate, final_bid: e.finalBid },
        deeplink: 'sultanx://garage',
      });
      await this.push({
        userId: e.userId,
        nt: 'NT-018',
        variant: 'B',
        triggerRef: `won:${e.auctionId}`,
        vars: {
          plate_number: e.plate,
          final_bid: e.finalBid,
          id: e.auctionId,
        },
      });
    });
  }

  /**
   * NT-018 Refund: a losing escrow returned at close (Inbox, life of the
   * account). Cancelled auctions get the Inbox receipt only: the GDD refund
   * push says "closed at {final_bid}".
   */
  async auctionRefund(e: {
    userId: string;
    auctionId: string;
    escrowId: string;
    plate: string;
    refundRg: number;
    finalBid: number;
    cancelled: boolean;
  }): Promise<void> {
    await this.safe('NT-018', async () => {
      await this.writeInbox({
        userId: e.userId,
        type: InboxMessageType.AUCTION_REFUND,
        sourceRef: `escrow:${e.escrowId}`,
        vars: { plate_no: e.plate, refund_rg: e.refundRg },
        deeplink: `sultanx://auction/${e.auctionId}`,
      });
      if (e.cancelled) return;
      await this.push({
        userId: e.userId,
        nt: 'NT-018',
        variant: 'C',
        triggerRef: `refund:${e.escrowId}`,
        vars: {
          plate_number: e.plate,
          final_bid: e.finalBid,
          refund_rg: e.refundRg,
          id: e.auctionId,
        },
      });
    });
  }

  /**
   * NT-015 'Keep your build' (G07): a paid rental ends soon (7-day T-24h,
   * 1/3-day T-6h). Inbox (90 days) + push; once per rental (`rental:<id>`).
   */
  async rentalExpiring(e: {
    userId: string;
    rentalId: string;
    carCode: string;
    carName: string;
    hoursLeft: number;
  }): Promise<void> {
    await this.safe('NT-015', async () => {
      await this.writeInbox({
        userId: e.userId,
        type: InboxMessageType.RENTAL_EXPIRING,
        sourceRef: `rental:${e.rentalId}`,
        vars: { car_name: e.carName, hours_left: e.hoursLeft },
        deeplink: `sultanx://garage/rental/${e.carCode}`,
      });
      await this.push({
        userId: e.userId,
        nt: 'NT-015',
        variant: 'A',
        triggerRef: `rental:${e.rentalId}`,
        vars: { car_name: e.carName, hours_left: e.hoursLeft, car: e.carCode },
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
