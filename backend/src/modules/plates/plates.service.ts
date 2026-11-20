import {
  BadRequestException,
  ConflictException,
  forwardRef,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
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
import type { DropPlate, PlateSource } from './schemas/plate.schema';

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

const CODES = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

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

  /** STO-23b: the open (or next) Plate Drop Day with each plate's ladder. */
  async drops(userId: string) {
    const now = this.clock.now();
    const rows = await this.repo.findCurrentDrops(now);
    const mine = new Set(
      (await this.repo.findByOwner(userId)).map((r) => r.key),
    );
    const tiers = await this.tiersConfig();
    return {
      serverNow: now,
      drops: rows.map((d) => this.dropView(d, now, mine, tiers)),
    };
  }

  private dropView(
    d: DropRow,
    now: Date,
    mine: Set<string>,
    tiers: PlateTiersConfig,
  ) {
    const open = d.startsAt <= now && now < d.endsAt;
    return {
      id: String(d._id),
      startsAt: d.startsAt,
      endsAt: d.endsAt,
      state: open ? 'open' : now < d.startsAt ? 'upcoming' : 'closed',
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

  /** Captain display names (first names) by user id. */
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

  purge(userId: string): Promise<number> {
    return this.repo.retireOwner(userId);
  }
}
