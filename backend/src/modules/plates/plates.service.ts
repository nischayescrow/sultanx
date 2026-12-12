import {
  BadRequestException,
  ConflictException,
  forwardRef,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type Redis from 'ioredis';
import { ClientSession, Types } from 'mongoose';
import { RemoteConfigService } from '../config/config.service';
import {
  PLATE_TIERS_DEFAULTS,
  type PlateTiersConfig,
} from '../config/keys/plate-tiers.schema';
import {
  PLATES_DEFAULTS,
  type PlatesConfig,
} from '../config/keys/plates.schema';
import { ClockService } from '../clock/clock.service';
import { NotifTriggerService } from '../notif/notif-trigger.service';
import { ServerAnalyticsService } from '../analytics/server-analytics.service';
import { REDIS_CLIENT } from '../redis/redis.constant';
import { PlayerInventoryService } from '../player-inventory/player-inventory.service';
import { StorePurchaseService } from '../store/purchase/store-purchase.service';
import { AssetType } from '../assetData/schemas/assetData.schema';
import type { PlateTag } from '../player-inventory/plate-tier';
import { parsePlate, text, view, type PlateIdView } from './plate-id';
import {
  classOf,
  defaultSegment,
  isShopClass,
  ladderAt,
  nextDropWindow,
  rarityOf,
  shopPrice,
  type PlatePrice,
  type PlateRarity,
  type PlateSegment,
} from './plate-pricing';
import {
  PlatesRepository,
  type DropRow,
  type PlateRow,
} from './plates.repository';
import { PlateReminderRepository } from './plate-reminder.repository';
import type { DropPlate, PlateSource } from './schemas/plate.schema';
import { PlateReminderTarget } from './schemas/plate-reminder.schema';

/**
 * BF53 TC-417 (Number Plate Economy #34): the weekly Drop Day slot (config
 * `plates.drop_day`) stands in as the next drop while live ops has not set
 * that drop up yet, so the Next strip counts down to it and Remind me stays
 * available. Its id is the slot's start as an ObjectId with no random part:
 * the same slot always has the same id.
 */
export function slotDropId(startsAt: Date): string {
  return Types.ObjectId.createFromTime(
    Math.floor(startsAt.getTime() / 1000),
  ).toHexString();
}

/** True for a weekly-slot id (`slotDropId`), never for a stored drop. */
export function isSlotDropId(id: string): boolean {
  return /^[0-9a-f]{8}0{16}$/i.test(id);
}

/** A slot reminder follows a drop that starts within a day of the slot. */
const SLOT_MATCH_MS = 24 * 3600_000;

export type PlateStatus =
  /** Direct buy, nobody owns it. */
  | 'available'
  | 'owned'
  /** Someone else owns it. */
  | 'taken'
  /** Crown plate · auction only (#9). */
  | 'crown'
  /** Sold only as an Edition on a Plate Drop Day (#24). */
  | 'edition';

export interface PlateCard extends PlateIdView {
  /** One tag word (#29): Crown, Edition, else the shop class. */
  tag: PlateTag | null;
  rarity: PlateRarity;
  segment: PlateSegment;
  status: PlateStatus;
  /** Direct-buy price, RC or RG (#22); null when the shop does not sell it. */
  price: PlatePrice | null;
}

export interface PlateOwnedView {
  plateNo: number;
  key: string;
  country: string;
  code: string;
  number: string;
  display: string;
  tag: PlateTag | null;
  rarity: PlateRarity;
  source: PlateSource;
  currency: 'RC' | 'RG';
  price: number;
  edition: number | null;
  copies: number | null;
  acquiredAt: Date;
}

/** One line of the Drop Day ticker ("Faisal got A 007 · #34 · 12s ago"). */
export interface DropBuyView {
  /** The buyer's display name only (Captains never see ids of others). */
  name: string;
  key: string;
  display: string;
  edition: number | null;
  copies: number | null;
  at: Date;
}

/** GET /plates/drops/feed: the Drop Day ticker and the next drop (round 2). */
export interface DropFeedView {
  serverNow: Date;
  /** The live drop's copies left (null when no drop is open). */
  live: {
    id: string;
    endsAt: Date;
    plates: {
      key: string;
      display: string;
      copies: number;
      sold: number;
      left: number;
    }[];
  } | null;
  /** The next drop to open, with the Captain's Remind me state. */
  next: { id: string; startsAt: Date; endsAt: Date; reminded: boolean } | null;
  /** The live drop's latest Edition buys, newest first. */
  recent: DropBuyView[];
  /** Captains with Drop Day open in the last minute; null when unknown or under 10 (#32). */
  here: number | null;
}

const CODES = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

/** Ticker lines returned per feed read. */
const FEED_RECENT = 10;
/** "players here now": Captains whose Drop Day polled the feed within this window. */
const HERE_WINDOW_MS = 60_000;
/** The count is hidden under this many Captains (Number Plate Economy #32). */
const HERE_MIN_SHOWN = 10;
/** Due reminders handled per sweep. */
const REMINDER_SWEEP_LIMIT = 500;

/**
 * M20 · Number plates (Number Plate Economy): the plate registry, class
 * pricing, Find your number (search + 3 suggestions), direct buy in RC or RG
 * through the M17 purchase pipeline, Plate Drop Day editions and the Crown
 * Holders wall. Crown auctions live in `plate-auction` and grant through
 * `grantCrown` here.
 *
 * Every price comes from the server (`plates` + `plate_tiers` config); the
 * client never sends one. Purchases only debit; nothing here credits RC.
 */
@Injectable()
export class PlatesService {
  private readonly logger = new Logger(PlatesService.name);

  constructor(
    private readonly repo: PlatesRepository,
    private readonly config: RemoteConfigService,
    private readonly clock: ClockService,
    @Inject(forwardRef(() => StorePurchaseService))
    private readonly purchase: StorePurchaseService,
    @Inject(forwardRef(() => PlayerInventoryService))
    private readonly inventory: PlayerInventoryService,
    private readonly reminders: PlateReminderRepository,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(forwardRef(() => NotifTriggerService))
    private readonly notif: NotifTriggerService,
    private readonly analytics: ServerAnalyticsService,
  ) {}

  // -------------------------------------------------------------- config

  async platesConfig(): Promise<PlatesConfig> {
    try {
      return await this.config.get('plates');
    } catch (error) {
      this.logger.warn(`plates config unavailable: ${String(error)}`);
      return PLATES_DEFAULTS;
    }
  }

  async tiersConfig(): Promise<PlateTiersConfig> {
    try {
      return await this.config.get('plate_tiers');
    } catch (error) {
      this.logger.warn(`plate_tiers config unavailable: ${String(error)}`);
      return PLATE_TIERS_DEFAULTS;
    }
  }

  // ---------------------------------------------------------------- cards

  /** Cards for several plate IDs with one registry + segment read. */
  async cards(
    plates: PlateIdView[],
    userId: string | null,
    cfg?: { plates: PlatesConfig; tiers: PlateTiersConfig },
  ): Promise<PlateCard[]> {
    const c = cfg ?? {
      plates: await this.platesConfig(),
      tiers: await this.tiersConfig(),
    };
    const keys = plates.map((p) => p.key);
    const [owned, segments, mine] = await Promise.all([
      this.repo.findOwnedKeys(keys),
      this.repo.segmentsFor(keys),
      userId ? this.repo.findByOwner(userId) : Promise.resolve([]),
    ]);
    const myKeys = new Set(mine.map((r) => r.key));
    return plates.map((p) => {
      const tag = classOf(p, c.tiers);
      const segment = this.segmentFrom(tag, segments.get(p.key)?.segment);
      const status: PlateStatus = myKeys.has(p.key)
        ? 'owned'
        : owned.has(p.key)
          ? 'taken'
          : segment === 'crown'
            ? 'crown'
            : segment === 'edition'
              ? 'edition'
              : 'available';
      return {
        ...p,
        tag: segment === 'edition' ? 'Edition' : tag,
        rarity: rarityOf(p, tag),
        segment,
        status,
        price: segment === 'direct' ? shopPrice(p, tag, c.plates) : null,
      };
    });
  }

  /** The segment (#21): Crown-list plates stay Crown whatever admin stored. */
  private segmentFrom(
    tag: PlateTag | null,
    stored: PlateSegment | undefined,
  ): PlateSegment {
    if (tag === 'Crown') return 'crown';
    if (!isShopClass(tag)) return 'crown';
    return stored ?? defaultSegment(tag);
  }

  async card(p: PlateIdView, userId: string | null): Promise<PlateCard> {
    return (await this.cards([p], userId))[0];
  }

  // ---------------------------------------------------- Find your number

  /**
   * STO-23 (#7, #9): the typed plate's card; when it is taken, Crown-only or
   * an Edition, `suggestions` holds up to 3 available plates in the same
   * country. Shop search is digits only (names exist only as Crown plates).
   */
  async search(
    userId: string,
    q: { country?: unknown; code?: unknown; number?: unknown },
  ): Promise<{ plate: PlateCard; suggestions: PlateCard[] }> {
    const p = parsePlate(q);
    if (!/^\d+$/.test(p.number)) {
      throw new BadRequestException({
        code: 'BAD_PLATE',
        message: 'number: digits only',
      });
    }
    const cfg = {
      plates: await this.platesConfig(),
      tiers: await this.tiersConfig(),
    };
    const [plate] = await this.cards([p], userId, cfg);
    if (plate.status === 'available' || cfg.plates.search.suggestions === 0) {
      return { plate, suggestions: [] };
    }
    const pool = await this.cards(this.candidates(p), userId, cfg);
    const suggestions = pool
      .filter((c) => c.status === 'available' && c.key !== p.key)
      .slice(0, cfg.plates.search.suggestions);
    return { plate, suggestions };
  }

  /**
   * Suggestion candidates in the same country: the same number in the next
   * codes (code A last: it costs double), then numbers next to it. A 1–2
   * digit (Crown) number is widened to 3–4 digit forms first.
   */
  candidates(p: PlateIdView): PlateIdView[] {
    const n = p.number;
    const numbers: string[] = [];
    if (n.length < 3) {
      numbers.push(
        n.padStart(3, '0'),
        n.padEnd(3, '0'),
        n.padStart(4, '0'),
        n.padEnd(4, '0'),
      );
    } else {
      numbers.push(n);
      const max = 10 ** n.length - 1;
      for (let d = 1; d <= 6; d++) {
        for (const v of [Number(n) + d, Number(n) - d]) {
          if (v >= 0 && v <= max)
            numbers.push(String(v).padStart(n.length, '0'));
        }
      }
    }
    const at = Math.max(0, CODES.indexOf(p.code));
    const codes = [
      p.code,
      ...CODES.slice(at + 1),
      ...CODES.slice(1, at),
    ].filter((c) => c !== 'A');
    codes.push('A');
    const out: PlateIdView[] = [];
    for (const num of numbers) {
      for (const code of codes) {
        if (code === p.code && num === n) continue;
        out.push(view({ country: p.country, code, number: num }));
        if (out.length >= 80) return out;
      }
    }
    return out;
  }

  // ----------------------------------------------------------- direct buy

  /**
   * Direct buy (#2, #22) in RC or RG through the M17 pipeline: one Mongo
   * transaction for the order, the debit, the registry row and the
   * inventory grant. The unique registry index refuses a second buyer; a
   * retry with the same key is the same purchase and charges nothing.
   */
  async buyDirect(
    userId: string,
    body: {
      country?: unknown;
      code?: unknown;
      number?: unknown;
      currency?: unknown;
      idempotencyKey?: unknown;
    },
  ): Promise<{ plate: PlateOwnedView; orderId: string; replay: boolean }> {
    const p = parsePlate(body);
    const currency = text(body.currency).toUpperCase();
    if (currency !== 'RC' && currency !== 'RG') {
      throw new BadRequestException({
        code: 'CURRENCY_NOT_ACCEPTED',
        message: 'RC or RG',
      });
    }
    const key = text(body.idempotencyKey);
    const sku = `plate:${p.key}`;
    const done = await this.replayed(userId, key, sku);
    if (done) return done;

    const card = await this.card(p, userId);
    this.assertBuyable(card);
    const price = card.price![currency === 'RC' ? 'rc' : 'rg'];
    const at = this.clock.now();
    const res = await this.purchase.spend(
      {
        userId,
        key,
        sku,
        kind: 'plate',
        itemCode: null,
        currency,
        listPrice: price,
        price,
        deal: null,
        meta: {
          plate: p.key,
          display: p.display,
          class: card.tag,
          rarity: card.rarity,
        },
      },
      async (session) => {
        const row = await this.grant(
          userId,
          p,
          {
            segment: 'direct',
            source: 'plate_shop',
            currency,
            price,
            display: p.display,
            at,
            orderKey: key,
          },
          session,
        );
        return [this.grantItem(row)];
      },
    );
    return this.afterBuy(userId, key, res.order._id, !res.created);
  }

  /**
   * A retry of a finished purchase: the M17 pipeline replays the order (no
   * charge, no grant) and the plate is read back by the idempotency key.
   */
  private async replayed(
    userId: string,
    key: string,
    sku: string,
  ): Promise<{
    plate: PlateOwnedView;
    orderId: string;
    replay: boolean;
  } | null> {
    const row = await this.repo.findByOrderKey(userId, key);
    if (!row) return null;
    const res = await this.purchase.spend(
      {
        userId,
        key,
        sku,
        kind: sku.startsWith('plate_edition:') ? 'plate_edition' : 'plate',
        itemCode: null,
        currency: row.currency,
        listPrice: Math.max(1, row.price),
        price: Math.max(1, row.price),
        deal: null,
      },
      () => {
        throw new ConflictException({
          code: 'IDEMPOTENCY_KEY_REUSED',
          message: 'This key was used for another purchase',
        });
      },
    );
    return {
      plate: await this.ownedView(row),
      orderId: String(res.order._id),
      replay: true,
    };
  }

  private async afterBuy(
    userId: string,
    key: string,
    orderId: unknown,
    replay: boolean,
  ): Promise<{ plate: PlateOwnedView; orderId: string; replay: boolean }> {
    await this.inventory.refreshCaches(userId);
    const row = await this.repo.findByOrderKey(userId, key);
    if (!row) throw new NotFoundException('PLATE_GRANT_MISSING');
    return {
      plate: await this.ownedView(row),
      orderId: String(orderId),
      replay,
    };
  }

  private assertBuyable(card: PlateCard): void {
    if (card.status === 'owned') {
      throw new ConflictException({
        code: 'ALREADY_OWNED',
        message: 'You own this plate',
      });
    }
    if (card.status === 'taken') {
      throw new ConflictException({
        code: 'PLATE_TAKEN',
        message: 'This plate has an owner',
      });
    }
    if (card.status === 'crown') {
      throw new ConflictException({
        code: 'CROWN_AUCTION_ONLY',
        message: 'Crown plate · auction only',
      });
    }
    if (card.status === 'edition' || !card.price) {
      throw new ConflictException({
        code: 'EDITION_ONLY',
        message: 'Sold only on a Plate Drop Day',
      });
    }
  }

  private grantItem(row: PlateRow) {
    return {
      itemCode: `PLATE:${row.key}${row.edition ? `#${row.edition}` : ''}`,
      assetType: AssetType.NUMBER_PLATE_NUMBER,
      assetId: row.plateNo,
      kit: false,
    };
  }

  /**
   * Writes the registry row and the inventory plate (inside the purchase
   * transaction when there is one). A duplicate key means the plate (or this
   * Captain's Edition copy) is already owned: 409, and the purchase rolls back.
   */
  private async grant(
    userId: string,
    p: PlateIdView,
    g: {
      segment: PlateSegment;
      source: PlateSource;
      currency: 'RC' | 'RG';
      price: number;
      display: string;
      at: Date;
      orderKey?: string | null;
      edition?: number | null;
      copies?: number | null;
      dropId?: string | null;
      auctionId?: string | null;
    },
    session: ClientSession | null,
  ): Promise<PlateRow> {
    const plateNo = await this.repo.nextPlateNo(session);
    let row: PlateRow;
    try {
      row = await this.repo.insertPlate(
        {
          plateNo,
          key: p.key,
          country: p.country,
          code: p.code,
          number: p.number,
          display: g.display,
          segment: g.segment,
          ownerId: new Types.ObjectId(userId),
          source: g.source,
          currency: g.currency,
          price: g.price,
          edition: g.edition ?? null,
          copies: g.copies ?? null,
          dropId: g.dropId ?? null,
          orderKey: g.orderKey ?? null,
          auctionId: g.auctionId ?? null,
          acquiredAt: g.at,
        },
        session,
      );
    } catch (error) {
      if ((error as { code?: number })?.code === 11000) {
        throw new ConflictException({
          code: g.segment === 'edition' ? 'EDITION_LIMIT' : 'PLATE_TAKEN',
          message:
            g.segment === 'edition'
              ? '1 copy per player per plate'
              : 'This plate has an owner',
        });
      }
      throw error;
    }
    await this.inventory.pushOwnedIfAbsent(
      userId,
      'ownPlateNumbers',
      {
        assetId: plateNo,
        isNew: true,
        source: g.source,
        acquiredAt: g.at,
        country: p.country,
        display: g.display,
      },
      session,
    );
    return row;
  }

  // ------------------------------------------------------------- Drop Day

  /**
   * STO-23b: the open (or next) Plate Drop Day with each plate's ladder;
   * `reminded` is the Captain's Remind me on an upcoming drop. `schedule` is
   * the weekly Drop Day slot from config (`plates.drop_day`, GST), for the
   * "WEEKLY · EVERY SUNDAY 8 PM GST" header (Maulik §42.2: live ops can move
   * it).
   */
  async drops(userId: string) {
    const now = this.clock.now();
    const [rows, cfg] = await Promise.all([
      this.repo.findCurrentDrops(now),
      this.platesConfig(),
    ]);
    const upcoming = rows.filter((d) => now < d.startsAt);
    // BF53 TC-417 (#34): no upcoming drop set up yet → the weekly slot is the next one
    const slot = upcoming.length ? null : nextDropWindow(now, cfg.drop_day);
    const slotId = slot ? slotDropId(slot.startsAt) : null;
    const [owned, reminded, tiers] = await Promise.all([
      this.repo.findByOwner(userId),
      this.reminders.remindedIds(userId, PlateReminderTarget.DROP, [
        ...upcoming.map((d) => String(d._id)),
        // a Remind me set on the slot before live ops set the drop up
        ...upcoming.map((d) => slotDropId(d.startsAt)),
        ...(slotId ? [slotId] : []),
      ]),
      this.tiersConfig(),
    ]);
    const mine = new Set(owned.map((r) => r.key));
    return {
      serverNow: now,
      schedule: {
        weekday: cfg.drop_day.weekday,
        hourGst: cfg.drop_day.hour_gst,
      },
      drops: [
        ...rows.map((d) => this.dropView(d, now, mine, tiers, reminded)),
        ...(slot && slotId
          ? [
              {
                id: slotId,
                startsAt: slot.startsAt,
                endsAt: slot.endsAt,
                state: 'upcoming' as const,
                reminded: reminded.has(slotId),
                plates: [],
              },
            ]
          : []),
      ],
    };
  }

  private dropView(
    d: DropRow,
    now: Date,
    mine: Set<string>,
    tiers: PlateTiersConfig,
    reminded: Set<string>,
  ) {
    const open = d.startsAt <= now && now < d.endsAt;
    return {
      id: String(d._id),
      startsAt: d.startsAt,
      endsAt: d.endsAt,
      state: open ? 'open' : now < d.startsAt ? 'upcoming' : 'closed',
      reminded:
        reminded.has(String(d._id)) ||
        (now < d.startsAt && reminded.has(slotDropId(d.startsAt))),
      plates: [...d.plates]
        .sort((a, b) => a.featured - b.featured)
        .map((p) => {
          const pos = ladderAt(p.ladder, p.sold, p.copies);
          const id = view({
            country: p.country as PlateIdView['country'],
            code: p.code,
            number: p.number,
          });
          const tag = classOf(id, tiers);
          return {
            key: p.key,
            country: p.country,
            code: p.code,
            number: p.number,
            display: p.display,
            tag: 'Edition' as const,
            rarity: rarityOf(id, tag),
            copies: p.copies,
            sold: p.sold,
            left: p.copies - p.sold,
            featured: p.featured,
            ladder: p.ladder,
            step: pos.step,
            price: pos.price,
            leftAtPrice: pos.leftAtPrice,
            nextCopy: pos.step >= 0 ? p.sold + 1 : null,
            owned: mine.has(p.key),
          };
        }),
    };
  }

  /**
   * Drop Day ticker + next drop (Ashish Q14, round 2): the live drop's copies
   * left, its latest Edition buys (Username only; the client shows "A Captain"
   * when there is none, #33) and the "players here now" count (null under 10,
   * #32), plus the next drop's open time and the Captain's Remind me (#34).
   * Reading the feed counts the Captain as here (the client polls while
   * Drop Day is on screen).
   */
  async feed(userId: string): Promise<DropFeedView> {
    const now = this.clock.now();
    const rows = await this.repo.findCurrentDrops(now);
    const liveRow = rows.find((d) => d.startsAt <= now && now < d.endsAt);
    const nextRow = rows.find((d) => now < d.startsAt) ?? null;
    const [buys, reminded, here] = await Promise.all([
      liveRow
        ? this.repo.recentDropBuys(String(liveRow._id), FEED_RECENT)
        : Promise.resolve([]),
      nextRow
        ? this.reminders.remindedIds(userId, PlateReminderTarget.DROP, [
            String(nextRow._id),
          ])
        : Promise.resolve(new Set<string>()),
      liveRow ? this.markHere(String(liveRow._id), userId, now) : null,
    ]);
    const names = await this.repo.names(
      buys
        .map((b) => b.ownerId)
        .filter((id): id is Types.ObjectId => id !== null),
    );
    const plateOf = new Map(
      (liveRow?.plates ?? []).map((p) => [p.key, p] as const),
    );
    return {
      serverNow: now,
      live: liveRow
        ? {
            id: String(liveRow._id),
            endsAt: liveRow.endsAt,
            plates: [...liveRow.plates]
              .sort((a, b) => a.featured - b.featured)
              .map((p) => ({
                key: p.key,
                display: p.display,
                copies: p.copies,
                sold: p.sold,
                left: p.copies - p.sold,
              })),
          }
        : null,
      next: nextRow
        ? {
            id: String(nextRow._id),
            startsAt: nextRow.startsAt,
            endsAt: nextRow.endsAt,
            reminded: reminded.has(String(nextRow._id)),
          }
        : null,
      recent: buys.map((b) => ({
        name: names.get(String(b.ownerId)) ?? '',
        key: b.key,
        display: plateOf.get(b.key)?.display ?? b.display.split(' · ')[0],
        edition: b.edition,
        copies: b.copies,
        at: b.acquiredAt,
      })),
      here: here !== null && here >= HERE_MIN_SHOWN ? here : null,
    };
  }

  /**
   * "players here now" (Number Plate Economy #32): distinct Captains who read
   * the live drop's feed in the last minute. A Redis sorted set per drop; a
   * Redis failure gives null (the client hides the count).
   */
  private async markHere(
    dropId: string,
    userId: string,
    now: Date,
  ): Promise<number | null> {
    const key = `plates:drop:here:${dropId}`;
    const t = now.getTime();
    try {
      const res = await this.redis
        .multi()
        .zadd(key, t, userId)
        .zremrangebyscore(key, '-inf', t - HERE_WINDOW_MS)
        .zcard(key)
        .pexpire(key, HERE_WINDOW_MS * 2)
        .exec();
      const card = res?.[2];
      if (!card || card[0]) return null;
      return Number(card[1]);
    } catch (error) {
      this.logger.warn(`drop here count unavailable: ${String(error)}`);
      return null;
    }
  }

  /** Remind me on an upcoming Drop Day (STO-23b, Ashish Q15); idempotent. */
  async setDropReminder(
    userId: string,
    dropId: string,
  ): Promise<{ reminded: boolean; opensAt: Date }> {
    const drop = await this.repo.findDrop(dropId);
    if (!drop || drop.cancelled) return this.setSlotReminder(userId, dropId);
    if (this.clock.now() >= drop.startsAt) {
      throw new BadRequestException({
        code: 'NOT_UPCOMING',
        message: 'Only an upcoming drop takes a reminder',
      });
    }
    const created = await this.reminders.set(
      userId,
      PlateReminderTarget.DROP,
      dropId,
      drop.startsAt,
    );
    if (created) this.reminderEvent(userId, dropId, 'set');
    return { reminded: true, opensAt: drop.startsAt };
  }

  /**
   * BF53 TC-417 (#34): Remind me on the next weekly slot before live ops has
   * set its drop up (`drops` sends the slot as the upcoming drop). The push
   * goes when a drop opens on that slot (`sendDueDropReminders`).
   */
  private async setSlotReminder(
    userId: string,
    dropId: string,
  ): Promise<{ reminded: boolean; opensAt: Date }> {
    if (!isSlotDropId(dropId)) throw new NotFoundException('DROP_NOT_FOUND');
    const now = this.clock.now();
    const opensAt = new Types.ObjectId(dropId).getTimestamp();
    if (now >= opensAt) {
      throw new BadRequestException({
        code: 'NOT_UPCOMING',
        message: 'Only an upcoming drop takes a reminder',
      });
    }
    const cfg = await this.platesConfig();
    if (slotDropId(nextDropWindow(now, cfg.drop_day).startsAt) !== dropId)
      throw new NotFoundException('DROP_NOT_FOUND');
    const created = await this.reminders.set(
      userId,
      PlateReminderTarget.DROP,
      dropId,
      opensAt,
    );
    if (created) this.reminderEvent(userId, dropId, 'set');
    return { reminded: true, opensAt };
  }

  /** Clears the Captain's Remind me on a drop (and on its weekly slot); idempotent. */
  async clearDropReminder(
    userId: string,
    dropId: string,
  ): Promise<{ reminded: boolean }> {
    if (!Types.ObjectId.isValid(dropId)) {
      throw new NotFoundException('DROP_NOT_FOUND');
    }
    let changed = await this.reminders.clear(
      userId,
      PlateReminderTarget.DROP,
      dropId,
    );
    // BF53 TC-417: a Remind me set on the slot before this drop was set up
    const drop = isSlotDropId(dropId) ? null : await this.repo.findDrop(dropId);
    if (drop)
      changed =
        (await this.reminders.clear(
          userId,
          PlateReminderTarget.DROP,
          slotDropId(drop.startsAt),
        )) || changed;
    if (changed) this.reminderEvent(userId, dropId, 'clear');
    return { reminded: false };
  }

  /**
   * BF53 TC-417: the drop a weekly-slot reminder stands for: the one open now
   * that started within a day of the slot, else the next one starting within
   * a day of it (the reminder then waits for that start).
   */
  private async slotDrop(opensAt: Date, now: Date): Promise<DropRow | null> {
    const near = (d: DropRow) =>
      Math.abs(d.startsAt.getTime() - opensAt.getTime()) <= SLOT_MATCH_MS;
    const rows = (await this.repo.findCurrentDrops(now)).filter(near);
    return (
      rows.find((d) => d.startsAt <= now) ??
      rows.find((d) => now < d.startsAt) ??
      null
    );
  }

  /** EV-031 `reminder_set` (Analytics), only when the state changed. */
  private reminderEvent(
    userId: string,
    dropId: string,
    action: 'set' | 'clear',
  ): void {
    this.analytics.emit({
      name: 'reminder_set',
      userId,
      params: { target: 'dropday', target_id: dropId, action },
    });
  }

  /**
   * The Drop Day reminder sweep (every minute): each due reminder is claimed
   * once (sentAt), then pushed while its drop is open. A cancelled or
   * already-closed drop is claimed without a push; a drop that now starts
   * later waits for its new start.
   */
  async sendDueDropReminders(now: Date = this.clock.now()): Promise<number> {
    const due = await this.reminders.due(
      PlateReminderTarget.DROP,
      now,
      REMINDER_SWEEP_LIMIT,
    );
    const drops = new Map<string, DropRow | null>();
    let sent = 0;
    for (const r of due) {
      const id = String(r.targetId);
      if (!drops.has(id))
        drops.set(
          id,
          (await this.repo.findDrop(id)) ??
            // BF53 TC-417: a weekly-slot reminder follows the drop set up on that slot
            (isSlotDropId(id) ? await this.slotDrop(r.opensAt, now) : null),
        );
      const drop = drops.get(id) ?? null;
      if (drop && !drop.cancelled && now < drop.startsAt) {
        await this.reminders.reschedule(r._id, drop.startsAt);
        continue;
      }
      if (!(await this.reminders.claim(r._id, now))) continue;
      if (!drop || drop.cancelled || now >= drop.endsAt) continue;
      await this.notif.plateDropReminder({
        userId: String(r.userId),
        dropId: String(drop._id),
        plateCount: drop.plates.length,
        endsAt: drop.endsAt,
      });
      sent++;
    }
    return sent;
  }

  /**
   * Buys the next numbered copy of a drop plate in RC (#24–#27): the price is
   * the ladder step the copy falls on; 1 copy per player per plate; the copy
   * number and the debit commit together (the step must not move between the
   * quote and the sale, else 409 `PRICE_CHANGED`).
   */
  async buyEdition(
    userId: string,
    dropId: string,
    body: { key?: unknown; idempotencyKey?: unknown },
  ): Promise<{ plate: PlateOwnedView; orderId: string; replay: boolean }> {
    const key = text(body.key);
    const idem = text(body.idempotencyKey);
    const sku = `plate_edition:${dropId}:${key}`;
    const done = await this.replayed(userId, idem, sku);
    if (done) return done;

    const drop = await this.repo.findDrop(dropId);
    const now = this.clock.now();
    if (!drop || drop.cancelled) throw new NotFoundException('DROP_NOT_FOUND');
    if (now < drop.startsAt || now >= drop.endsAt) {
      throw new ConflictException({
        code: 'DROP_CLOSED',
        message:
          now < drop.startsAt
            ? 'The drop has not opened yet'
            : 'The drop has closed',
      });
    }
    const plate = drop.plates.find((p: DropPlate) => p.key === key);
    if (!plate) throw new NotFoundException('DROP_PLATE_NOT_FOUND');
    if (await this.repo.findOwnerCopy(key, userId)) {
      throw new ConflictException({
        code: 'EDITION_LIMIT',
        message: '1 copy per player per plate',
      });
    }
    const pos = ladderAt(plate.ladder, plate.sold, plate.copies);
    if (pos.step < 0 || pos.price === null) {
      throw new ConflictException({
        code: 'SOLD_OUT',
        message: 'Every copy is sold',
      });
    }
    const id = view({
      country: plate.country as PlateIdView['country'],
      code: plate.code,
      number: plate.number,
    });
    const tiers = await this.tiersConfig();
    const at = now;
    const price = pos.price;
    const res = await this.purchase.spend(
      {
        userId,
        key: idem,
        sku,
        kind: 'plate_edition',
        itemCode: null,
        currency: 'RC',
        listPrice: price,
        price,
        deal: null,
        meta: {
          plate: key,
          dropId,
          step: pos.step,
          rarity: rarityOf(id, classOf(id, tiers)),
        },
      },
      async (session) => {
        const copy = await this.repo.takeCopy(
          dropId,
          key,
          pos.stepStart,
          pos.stepEnd,
          session,
        );
        if (copy === null) {
          throw new ConflictException({
            code: 'PRICE_CHANGED',
            message: 'The price step moved on; check the new price',
          });
        }
        const row = await this.grant(
          userId,
          id,
          {
            segment: 'edition',
            source: 'edition_drop',
            currency: 'RC',
            price,
            display: `${id.display} · #${copy}/${plate.copies}`,
            at,
            orderKey: idem,
            edition: copy,
            copies: plate.copies,
            dropId,
          },
          session,
        );
        return [this.grantItem(row)];
      },
    );
    return this.afterBuy(userId, idem, res.order._id, !res.created);
  }

  // -------------------------------------------------------- Crown grants

  /**
   * Crown auction close (#11): the winner owns the plate permanently.
   * Idempotent: a retry for the same winner returns the existing row.
   */
  async grantCrown(
    userId: string,
    p: PlateIdView,
    price: number,
    auctionId: string,
  ): Promise<PlateRow> {
    const existing = await this.repo.findUnique(p.key);
    if (existing) {
      if (String(existing.ownerId) === userId) return existing;
      throw new ConflictException(`Crown plate ${p.key} already has an owner`);
    }
    const row = await this.grant(
      userId,
      p,
      {
        segment: 'crown',
        source: 'crown_auction',
        currency: 'RG',
        price,
        display: p.display,
        at: this.clock.now(),
        auctionId,
      },
      null,
    );
    await this.inventory.refreshCaches(userId);
    return row;
  }

  /** Captain Usernames (`users.firstName`) by user id. */
  displayNames(ids: Types.ObjectId[]): Promise<Map<string, string>> {
    return this.repo.names(ids);
  }

  /** True once the plate ID has an owner (a Crown plate is auctioned once). */
  async isOwned(key: string): Promise<boolean> {
    return Boolean(await this.repo.findUnique(key));
  }

  // ---------------------------------------------------------------- reads

  /** STO-24 Holders wall (#18): who owns every Crown plate. */
  async holders(country: string | null, page: number, limit: number) {
    const size = Math.min(Math.max(limit || 30, 1), 100);
    const skip = Math.max(page || 0, 0) * size;
    const [rows, total] = await Promise.all([
      this.repo.findCrownHolders(country, skip, size),
      this.repo.countCrownHolders(country),
    ]);
    const names = await this.repo.names(
      rows
        .map((r) => r.ownerId)
        .filter((id): id is Types.ObjectId => id !== null),
    );
    return {
      total,
      holders: rows.map((r) => ({
        key: r.key,
        country: r.country,
        code: r.code,
        number: r.number,
        display: r.display,
        holder: r.ownerId ? (names.get(String(r.ownerId)) ?? '') : null,
        price: r.price,
        acquiredAt: r.acquiredAt,
      })),
    };
  }

  async mine(userId: string): Promise<PlateOwnedView[]> {
    const rows = await this.repo.findByOwner(userId);
    const tiers = await this.tiersConfig();
    return rows.map((r) => this.toOwned(r, tiers));
  }

  private async ownedView(row: PlateRow): Promise<PlateOwnedView> {
    return this.toOwned(row, await this.tiersConfig());
  }

  private toOwned(r: PlateRow, tiers: PlateTiersConfig): PlateOwnedView {
    const id = view({
      country: r.country as PlateIdView['country'],
      code: r.code,
      number: r.number,
    });
    const tag = classOf(id, tiers);
    return {
      plateNo: r.plateNo,
      key: r.key,
      country: r.country,
      code: r.code,
      number: r.number,
      display: r.display,
      tag: r.edition ? 'Edition' : tag,
      rarity: rarityOf(id, tag),
      source: r.source,
      currency: r.currency,
      price: r.price,
      edition: r.edition,
      copies: r.copies,
      acquiredAt: r.acquiredAt,
    };
  }

  exportRows(userId: string): Promise<unknown[]> {
    return this.repo.exportRows(userId);
  }

  async purge(userId: string): Promise<number> {
    const [retired] = await Promise.all([
      this.repo.retireOwner(userId),
      this.reminders.purge(userId),
    ]);
    return retired;
  }
}
