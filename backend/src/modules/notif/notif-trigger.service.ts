import { Inject, Injectable, Logger, forwardRef } from '@nestjs/common';
import { InboxService } from '@/modules/inbox/inbox.service';
import {
  InboxMessageType,
  type InboxWriteInput,
} from '@/modules/inbox/types/inbox.types';
import {
  CROWN_AUCTION_REMINDER_NT,
  PLATE_DROP_REMINDER_NT,
  findNt,
} from './notif.catalog';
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
   * 1/3-day T-6h). Inbox (90 days) + push; once per rental (`rental:<id>`),
   * plus the T-6h second notice of EX-037 arm "both" (`rental:<id>:late`).
   */
  async rentalExpiring(e: {
    userId: string;
    rentalId: string;
    carCode: string;
    carName: string;
    hoursLeft: number;
    late?: boolean;
  }): Promise<void> {
    const ref = `rental:${e.rentalId}${e.late ? ':late' : ''}`;
    await this.safe('NT-015', async () => {
      await this.writeInbox({
        userId: e.userId,
        type: InboxMessageType.RENTAL_EXPIRING,
        sourceRef: ref,
        vars: { car_name: e.carName, hours_left: e.hoursLeft },
        deeplink: `sultanx://garage/rental/${e.carCode}`,
      });
      await this.push({
        userId: e.userId,
        nt: 'NT-015',
        variant: 'A',
        triggerRef: ref,
        vars: { car_name: e.carName, hours_left: e.hoursLeft, car: e.carCode },
      });
    });
  }

  /**
   * NT-013 'Your vote won' (BF18; Store Design #12–13, Surfacing #26;
   * Notifications Copy 2026-11-26): a Captain's Archive vote picked an item
   * for this month's Re-Drop. Inbox (90 days) + push, once per Captain per
   * item of the Re-Drop (`redrop:<id>:<item>`); View opens the Featured page
   * Re-Drop band (`store/drop/{id}`). The push is dropped once the Re-Drop
   * has opened (expires on drop day).
   */
  async redropVoteWon(e: {
    userId: string;
    redropId: string;
    itemCode: string;
    itemName: string;
    opensAt: Date;
  }): Promise<void> {
    const ref = `redrop:${e.redropId}:${e.itemCode}`;
    await this.safe('NT-013', async () => {
      await this.writeInbox({
        userId: e.userId,
        type: InboxMessageType.REDROP_VOTE,
        sourceRef: ref,
        vars: { item_name: e.itemName, id: e.redropId },
        deeplink: `sultanx://store/drop/${e.redropId}`,
      });
      await this.push({
        userId: e.userId,
        nt: 'NT-013',
        variant: 'A',
        triggerRef: ref,
        vars: { item_name: e.itemName, id: e.redropId },
        expiresAt: e.opensAt.toISOString(),
      });
    });
  }

  /**
   * NT-035 Drop Day reminder (Number Plate Economy #34): one push when a drop
   * the Captain set Remind me on opens. In quiet hours the send service shifts
   * it to the end of the window; it is dropped once the drop has closed.
   */
  async plateDropReminder(e: {
    userId: string;
    dropId: string;
    plateCount: number;
    endsAt: Date;
  }): Promise<void> {
    await this.safe(PLATE_DROP_REMINDER_NT, async () => {
      await this.push({
        userId: e.userId,
        nt: PLATE_DROP_REMINDER_NT,
        variant: 'A',
        triggerRef: `drop:${e.dropId}`,
        vars: { count: e.plateCount },
        expiresAt: e.endsAt.toISOString(),
      });
    });
  }

  /**
   * NT-036 Crown auction reminder (Number Plate Economy #34): one push when
   * an auction the Captain set Remind me on opens. In quiet hours the send
   * service shifts it to the end of the window; it is dropped once the
   * auction has ended.
   */
  async crownAuctionReminder(e: {
    userId: string;
    auctionId: string;
    plate: string;
    hours: number;
    startRg: number;
    endsAt: Date;
  }): Promise<void> {
    await this.safe(CROWN_AUCTION_REMINDER_NT, async () => {
      await this.push({
        userId: e.userId,
        nt: CROWN_AUCTION_REMINDER_NT,
        variant: 'A',
        triggerRef: `auction:${e.auctionId}`,
        vars: {
          plate_number: e.plate,
          hours: e.hours,
          start_rg: e.startRg.toLocaleString('en-US'),
          id: e.auctionId,
        },
        expiresAt: e.endsAt.toISOString(),
      });
    });
  }

  /**
   * BF25 · NT-025 'You're invited' (Notifications Catalog / Triggers / Copy):
   * a friend request or a crew invite reached a Captain who is offline (an
   * online one already gets the in-game card over the socket). Push only,
   * Social, immediate; the caps, quiet hours, the Social toggle and the 72 h
   * dedupe (`invite:<id>`) are the send service's. Blocked senders never get
   * this far (the request is refused). The ">3 social pushes/day collapse
   * to digest" rule waits for Ashish (BF25 Q5: the daily cap of 2 already
   * stops a 3rd social push; no digest copy).
   */
  async socialInvite(e: {
    userId: string;
    inviteId: string;
    name: string;
    kind: 'friends' | 'crew';
    /** The crew's name for a crew invite. */
    crewName?: string | null;
  }): Promise<void> {
    await this.safe('NT-025', async () => {
      await this.push({
        userId: e.userId,
        nt: 'NT-025',
        variant: 'A',
        triggerRef: `invite:${e.inviteId}`,
        vars: {
          name: e.name,
          crew_or_friends: socialInviteTarget(e.kind, e.crewName),
        },
        // A crew invite opens the Crew screen (its invites list); a friend
        // request opens the catalog route (Friends).
        deeplink: e.kind === 'crew' ? 'sultanx://crew' : null,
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

/**
 * BF25 · NT-025 `{crew_or_friends}` (Catalog purpose: "Someone wants you in
 * their Crew / friends list"): the crew's name for a crew invite (else "their
 * Crew"), "their friends list" for a friend request.
 */
export function socialInviteTarget(
  kind: 'friends' | 'crew',
  crewName?: string | null,
): string {
  if (kind === 'friends') return 'their friends list';
  const name = crewName?.trim();
  return name ? name : 'their Crew';
}
