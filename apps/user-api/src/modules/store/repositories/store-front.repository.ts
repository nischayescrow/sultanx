import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';
import {
  StoreArchive,
  StoreArchiveDocument,
  StoreArchiveStatus,
  StoreItemCycle,
  StoreItemCycleDocument,
  StoreItemStat,
  StoreItemStatDocument,
  StoreOrder,
  StoreOrderDocument,
  StoreOrderStatus,
  StorePlayer,
  StorePlayerDocument,
  StoreRental,
  StoreRentalDocument,
  StoreRentalStatus,
  type RentalNoticeMode,
  StoreSlot,
  StoreSlotDocument,
  StoreTestDrive,
  StoreTestDriveDocument,
  StoreVote,
  StoreVoteDocument,
} from '../schemas/store-front.schema';

export type StoreOrderRow = StoreOrder & { _id: Types.ObjectId };
export type StoreTestDriveRow = StoreTestDrive & { _id: Types.ObjectId };
export type StoreSlotRow = StoreSlot & { _id: Types.ObjectId };
export type StoreArchiveRow = StoreArchive & { _id: Types.ObjectId };
export type StoreRentalRow = StoreRental & { _id: Types.ObjectId };
export type StoreItemStatRow = StoreItemStat & { _id: Types.ObjectId };

const oid = (id: string) => new Types.ObjectId(id);
const VIEW_CAP = 30;

export const isDuplicateKey = (e: unknown) =>
  typeof e === 'object' &&
  e !== null &&
  (e as { code?: number }).code === 11000;

/** M17 store front collections. */
@Injectable()
export class StoreFrontRepository {
  constructor(
    @InjectModel(StoreOrder.name)
    private readonly orders: Model<StoreOrderDocument>,
    @InjectModel(StoreSlot.name)
    private readonly slots: Model<StoreSlotDocument>,
    @InjectModel(StoreItemStat.name)
    private readonly stats: Model<StoreItemStatDocument>,
    @InjectModel(StoreItemCycle.name)
    private readonly cycles: Model<StoreItemCycleDocument>,
    @InjectModel(StorePlayer.name)
    private readonly players: Model<StorePlayerDocument>,
    @InjectModel(StoreArchive.name)
    private readonly archive: Model<StoreArchiveDocument>,
    @InjectModel(StoreVote.name)
    private readonly votes: Model<StoreVoteDocument>,
    @InjectModel(StoreRental.name)
    private readonly rentals: Model<StoreRentalDocument>,
    @InjectModel(StoreTestDrive.name)
    private readonly testDrives: Model<StoreTestDriveDocument>,
  ) {}

  // ---------------------------------------------------------------- orders

  async findOrder(
    userId: string,
    key: string,
    session?: ClientSession | null,
  ): Promise<StoreOrderRow | null> {
    return this.orders
      .findOne({ userId: oid(userId), key })
      .session(session ?? null)
      .lean<StoreOrderRow>();
  }

  async findOrderById(
    id: string,
    userId: string,
  ): Promise<StoreOrderRow | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    return this.orders
      .findOne({ _id: oid(id), userId: oid(userId) })
      .lean<StoreOrderRow>();
  }

  /** Throws a duplicate-key error when the (user, key) order exists. */
  async insertOrder(
    row: Omit<StoreOrder, 'userId'> & { userId: string },
    session?: ClientSession | null,
  ): Promise<StoreOrderRow> {
    const [doc] = await this.orders.create(
      [{ ...row, userId: oid(row.userId) }],
      {
        session: session ?? undefined,
      },
    );
    return doc.toObject();
  }

  async updateOrder(
    id: Types.ObjectId,
    patch: Partial<StoreOrder>,
    session?: ClientSession | null,
  ): Promise<StoreOrderRow | null> {
    return this.orders
      .findOneAndUpdate(
        { _id: id },
        { $set: patch },
        { returnDocument: 'after', session: session ?? undefined },
      )
      .lean<StoreOrderRow>();
  }

  async deleteOrder(id: Types.ObjectId): Promise<void> {
    await this.orders.deleteOne({ _id: id, status: StoreOrderStatus.PENDING });
  }

  /** Completed item purchases of a player per item id. */
  async purchasedItems(userId: string): Promise<string[]> {
    const rows = await this.orders
      .find({
        userId: oid(userId),
        kind: 'item',
        status: StoreOrderStatus.COMPLETE,
      })
      .select({ itemCode: 1 })
      .lean<{ itemCode: string | null }[]>();
    return rows.map((r) => r.itemCode).filter((c): c is string => Boolean(c));
  }

  // ----------------------------------------------------------------- slots

  async findSlot(slot: string, period: string): Promise<StoreSlotRow | null> {
    return this.slots.findOne({ slot, period }).lean<StoreSlotRow>();
  }

  /** Writes the period's assignment once; a parallel first read gets the winner's row. */
  async insertSlot(
    row: StoreSlot,
  ): Promise<{ row: StoreSlotRow; created: boolean }> {
    try {
      const doc = await this.slots.create(row);
      return { row: doc.toObject(), created: true };
    } catch (e) {
      if (!isDuplicateKey(e)) throw e;
      return {
        row: (await this.findSlot(row.slot, row.period))!,
        created: false,
      };
    }
  }

  async slotsSince(slot: string, since: Date): Promise<StoreSlotRow[]> {
    return this.slots
      .find({ slot, startsAt: { $gte: since } })
      .sort({ startsAt: -1 })
      .lean<StoreSlotRow[]>();
  }

  // ----------------------------------------------------------------- stats

  async statsFor(codes?: readonly string[]): Promise<StoreItemStatRow[]> {
    return this.stats
      .find(codes ? { itemCode: { $in: [...codes] } } : {})
      .lean<StoreItemStatRow[]>();
  }

  /** The shared assignment counts as surfacing (21-day guarantee). */
  async markShared(codes: readonly string[], at: Date): Promise<void> {
    if (!codes.length) return;
    await this.stats.bulkWrite(
      codes.map((itemCode) => ({
        updateOne: {
          filter: { itemCode },
          update: { $max: { lastSharedAt: at }, $setOnInsert: { itemCode } },
          upsert: true,
        },
      })),
    );
  }

  async incViews(codes: readonly string[], cycle: number): Promise<void> {
    if (!codes.length) return;
    await Promise.all([
      this.stats.bulkWrite(
        codes.map((itemCode) => ({
          updateOne: {
            filter: { itemCode },
            update: { $inc: { views: 1 } },
            upsert: true,
          },
        })),
      ),
      this.cycles.bulkWrite(
        codes.map((itemCode) => ({
          updateOne: {
            filter: { itemCode, cycle },
            update: { $inc: { views: 1 } },
            upsert: true,
          },
        })),
      ),
    ]);
  }

  async incPurchase(code: string, cycle: number): Promise<void> {
    await Promise.all([
      this.stats.updateOne(
        { itemCode: code },
        { $inc: { purchases: 1 } },
        { upsert: true },
      ),
      this.cycles.updateOne(
        { itemCode: code, cycle },
        { $inc: { purchases: 1 } },
        { upsert: true },
      ),
    ]);
  }

  async incStat(
    code: string,
    field: 'wishlists' | 'testDrives' | 'itemViews',
    delta: number,
  ): Promise<void> {
    await this.stats.updateOne(
      { itemCode: code },
      { $inc: { [field]: delta } },
      { upsert: true },
    );
  }

  async markDeal(code: string, id: string, endsAt: Date): Promise<void> {
    await this.stats.updateOne(
      { itemCode: code },
      { $max: { lastDealEnd: endsAt }, $set: { lastDealId: id } },
      { upsert: true },
    );
  }

  /** code → score per cycle, newest cycle first. */
  async cycleScores(cycles: readonly number[]): Promise<Map<string, number>[]> {
    const rows = await this.cycles
      .find({ cycle: { $in: [...cycles] } })
      .lean<StoreItemCycle[]>();
    return cycles.map((c) => {
      const m = new Map<string, number>();
      for (const r of rows.filter((x) => x.cycle === c)) {
        m.set(r.itemCode, r.views > 0 ? (r.purchases * 1000) / r.views : 0);
      }
      return m;
    });
  }

  // --------------------------------------------------------------- players

  async player(userId: string): Promise<StorePlayer | null> {
    return this.players.findOne({ userId: oid(userId) }).lean<StorePlayer>();
  }

  /** True when the item was added (not already on the list). */
  async addWish(userId: string, code: string, at: Date): Promise<boolean> {
    const res = await this.players.updateOne(
      { userId: oid(userId), 'wishlist.code': { $ne: code } },
      { $push: { wishlist: { code, at } } },
    );
    if (res.modifiedCount) return true;
    const up = await this.players.updateOne(
      { userId: oid(userId) },
      {
        $setOnInsert: {
          userId: oid(userId),
          wishlist: [{ code, at }],
          views: [],
        },
      },
      { upsert: true },
    );
    return up.upsertedCount > 0;
  }

  /**
   * BF18 · Car Trial #10: the STO-08 nudge was shown for this car. True the
   * first time only (once per car per Captain).
   */
  async markRentNudged(
    userId: string,
    code: string,
    at: Date,
  ): Promise<boolean> {
    const res = await this.players.updateOne(
      { userId: oid(userId), 'rentNudged.code': { $ne: code } },
      { $push: { rentNudged: { code, at } } },
    );
    if (res.modifiedCount) return true;
    const up = await this.players.updateOne(
      { userId: oid(userId) },
      {
        $setOnInsert: {
          userId: oid(userId),
          wishlist: [],
          views: [],
          rentNudged: [{ code, at }],
        },
      },
      { upsert: true },
    );
    return up.upsertedCount > 0;
  }

  async removeWish(userId: string, code: string): Promise<boolean> {
    const res = await this.players.updateOne(
      { userId: oid(userId) },
      { $pull: { wishlist: { code } } },
    );
    return res.modifiedCount > 0;
  }

  async addView(userId: string, code: string, at: Date): Promise<void> {
    await this.players.updateOne(
      { userId: oid(userId) },
      { $pull: { views: { code } } },
    );
    await this.players.updateOne(
      { userId: oid(userId) },
      {
        $push: {
          views: { $each: [{ code, at }], $position: 0, $slice: VIEW_CAP },
        },
        $setOnInsert: { wishlist: [] },
      },
      { upsert: true },
    );
  }

  // --------------------------------------------------------------- archive

  async archiveRows(): Promise<StoreArchiveRow[]> {
    return this.archive.find({}).lean<StoreArchiveRow[]>();
  }

  async rest(
    codes: readonly string[],
    at: Date,
    actorId: string | null,
  ): Promise<number> {
    let n = 0;
    for (const itemCode of codes) {
      const res = await this.archive
        .updateOne(
          { itemCode, status: { $ne: StoreArchiveStatus.RESTING } },
          {
            $set: {
              status: StoreArchiveStatus.RESTING,
              restedAt: at,
              returnedAt: null,
              redropId: null,
              actorId,
            },
            $setOnInsert: { itemCode, cycle: 0 },
          },
          { upsert: true },
        )
        .catch((e: unknown) => {
          if (isDuplicateKey(e)) return { modifiedCount: 0, upsertedCount: 0 };
          throw e;
        });
      n += res.modifiedCount + res.upsertedCount;
    }
    return n;
  }

  /**
   * Re-Drop: the items return (votes reset: the vote round moves on). Limited
   * items resting by their window get a row here too.
   */
  async markReturned(
    codes: readonly string[],
    redropId: string,
    at: Date,
  ): Promise<void> {
    for (const itemCode of codes) {
      await this.archive.updateOne(
        { itemCode },
        {
          $set: {
            status: StoreArchiveStatus.RETURNED,
            returnedAt: at,
            redropId,
          },
          $inc: { cycle: 1 },
          $setOnInsert: { itemCode, restedAt: at, actorId: null },
        },
        { upsert: true },
      );
    }
  }

  // ----------------------------------------------------------------- votes

  /** True when the vote is new. */
  async vote(userId: string, code: string, cycle: number): Promise<boolean> {
    try {
      await this.votes.create({ userId: oid(userId), itemCode: code, cycle });
      return true;
    } catch (e) {
      if (isDuplicateKey(e)) return false;
      throw e;
    }
  }

  async votedBy(
    userId: string,
  ): Promise<{ itemCode: string; cycle: number }[]> {
    return this.votes
      .find({ userId: oid(userId) })
      .select({ itemCode: 1, cycle: 1 })
      .lean<{ itemCode: string; cycle: number }[]>();
  }

  /** Votes per item in its current round. */
  async voteCounts(
    rounds: ReadonlyMap<string, number>,
  ): Promise<Map<string, number>> {
    const split = await this.voteSplit(rounds);
    return new Map([...split].map(([c, v]) => [c, v.free + v.rentals]));
  }

  /**
   * Votes per item in its current round, split into free votes (1 per item
   * per player) and paid rentals of a resting car (Surfacing #24; A12).
   */
  async voteSplit(
    rounds: ReadonlyMap<string, number>,
  ): Promise<Map<string, { free: number; rentals: number }>> {
    const out = new Map<string, { free: number; rentals: number }>();
    if (!rounds.size) return out;
    const row = (c: string) => {
      let v = out.get(c);
      if (!v) out.set(c, (v = { free: 0, rentals: 0 }));
      return v;
    };
    const rows = await this.votes.aggregate<{
      _id: { c: string; r: number };
      n: number;
    }>([
      { $match: { itemCode: { $in: [...rounds.keys()] } } },
      { $group: { _id: { c: '$itemCode', r: '$cycle' }, n: { $sum: 1 } } },
    ]);
    for (const r of rows) {
      if (rounds.get(r._id.c) === r._id.r) row(r._id.c).free += r.n;
    }
    // G07: each paid rental of a resting car is a vote of its round (Surfacing #24)
    const rented = await this.rentals.aggregate<{
      _id: { c: string; r: number };
      n: number;
    }>([
      {
        $match: {
          carCode: { $in: [...rounds.keys()] },
          kind: 'paid',
          voteCycle: { $ne: null },
        },
      },
      { $group: { _id: { c: '$carCode', r: '$voteCycle' }, n: { $sum: 1 } } },
    ]);
    for (const r of rented) {
      if (rounds.get(r._id.c) === r._id.r) row(r._id.c).rentals += r.n;
    }
    return out;
  }

  async votersOf(code: string, cycle: number): Promise<string[]> {
    const rows = await this.votes
      .find({ itemCode: code, cycle })
      .select({ userId: 1 })
      .lean<{ userId: Types.ObjectId }[]>();
    return rows.map((r) => String(r.userId));
  }

  // --------------------------------------------------------------- rentals

  /** Idempotent on `key`. */
  async grantRental(
    row: Omit<StoreRental, 'userId'> & { userId: string },
  ): Promise<StoreRentalRow> {
    const doc = await this.rentals.findOneAndUpdate(
      { key: row.key },
      { $setOnInsert: { ...row, userId: oid(row.userId) } },
      { upsert: true, returnDocument: 'after' },
    );
    return doc.toObject();
  }

  async rentalsOf(userId: string): Promise<StoreRentalRow[]> {
    return this.rentals
      .find({ userId: oid(userId) })
      .sort({ createdAt: -1 })
      .lean<StoreRentalRow[]>();
  }

  async findRental(id: string, userId: string): Promise<StoreRentalRow | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    return this.rentals
      .findOne({ _id: oid(id), userId: oid(userId) })
      .lean<StoreRentalRow>();
  }

  /** Starts the timer once (first drive). */
  async startRental(
    id: Types.ObjectId,
    startedAt: Date,
    endsAt: Date,
  ): Promise<StoreRentalRow | null> {
    return this.rentals
      .findOneAndUpdate(
        { _id: id, status: StoreRentalStatus.GRANTED },
        { $set: { status: StoreRentalStatus.ACTIVE, startedAt, endsAt } },
        { returnDocument: 'after' },
      )
      .lean<StoreRentalRow>();
  }

  async convertRentals(
    userId: string,
    carCode: string,
    at: Date,
  ): Promise<number> {
    const res = await this.rentals.updateMany(
      {
        userId: oid(userId),
        carCode,
        status: { $in: [StoreRentalStatus.GRANTED, StoreRentalStatus.ACTIVE] },
      },
      { $set: { status: StoreRentalStatus.CONVERTED, convertedAt: at } },
    );
    return res.modifiedCount;
  }

  /** G07 paid rental row, on the purchase transaction's session. */
  async insertRental(
    row: Omit<StoreRental, 'userId'> & { userId: string },
    session: ClientSession | null,
  ): Promise<StoreRentalRow> {
    const [doc] = await this.rentals.create(
      [{ ...row, userId: oid(row.userId) }],
      { session: session ?? undefined },
    );
    return doc.toObject();
  }

  /**
   * G07: a new rental of the car replaces the running one (Car Trial #6
   * "renting again resets the term"; #12 the Day 5 rental never stacks).
   * Returns the replaced rows (their owned rows pass to the new rental).
   */
  async replaceActiveRentals(
    userId: string,
    carCode: string,
    at: Date,
    session: ClientSession | null,
  ): Promise<StoreRentalRow[]> {
    const rows = await this.rentals
      .find({
        userId: oid(userId),
        carCode,
        status: StoreRentalStatus.ACTIVE,
      })
      .session(session)
      .lean<StoreRentalRow[]>();
    if (!rows.length) return [];
    await this.rentals.updateMany(
      { _id: { $in: rows.map((r) => r._id) } },
      {
        $set: {
          status: StoreRentalStatus.ENDED,
          endedAt: at,
          endReason: 'replaced',
          seenAt: at,
        },
      },
      { session: session ?? undefined },
    );
    return rows;
  }

  /** G07: the owned rows / config a started rental made (Day 5 start). */
  async setRentalInstance(
    id: Types.ObjectId,
    rows: { field: string; assetId: number }[],
    madeConfig: boolean,
  ): Promise<void> {
    await this.rentals.updateOne({ _id: id }, { $set: { rows, madeConfig } });
  }

  /** G07 sweep: running rentals whose term is over. */
  async dueRentals(now: Date, limit = 200): Promise<StoreRentalRow[]> {
    return this.rentals
      .find({ status: StoreRentalStatus.ACTIVE, endsAt: { $lte: now } })
      .sort({ endsAt: 1 })
      .limit(limit)
      .lean<StoreRentalRow[]>();
  }

  /** G07: claims the end once (the sweep and a read can race). */
  async markRentalEnded(
    id: Types.ObjectId,
    at: Date,
    reason: 'expired' | 'replaced',
  ): Promise<boolean> {
    const res = await this.rentals.updateOne(
      { _id: id, status: StoreRentalStatus.ACTIVE },
      {
        $set: {
          status: StoreRentalStatus.ENDED,
          endedAt: at,
          endReason: reason,
        },
      },
    );
    return res.modifiedCount > 0;
  }

  /**
   * NT-015 step 1: running paid rentals ending within `withinMs` whose notice
   * plan is not set yet (each row is planned once, so it never comes back).
   */
  async rentalsToPlan(now: Date, withinMs: number): Promise<StoreRentalRow[]> {
    return this.rentals
      .find({
        kind: 'paid',
        status: StoreRentalStatus.ACTIVE,
        noticePlannedAt: null,
        endsAt: { $gt: now, $lte: new Date(now.getTime() + withinMs) },
      })
      .sort({ endsAt: 1 })
      .limit(500)
      .lean<StoreRentalRow[]>();
  }

  /** Sets the NT-015 plan once (a parallel sweep loses). */
  async planRentalNotice(
    id: Types.ObjectId,
    plan: {
      at: Date;
      mode: RentalNoticeMode | null;
      noticeDueAt: Date;
      lateDueAt: Date | null;
    },
  ): Promise<boolean> {
    const res = await this.rentals.updateOne(
      { _id: id, noticePlannedAt: null },
      {
        $set: {
          noticePlannedAt: plan.at,
          noticeMode: plan.mode,
          noticeDueAt: plan.noticeDueAt,
          lateDueAt: plan.lateDueAt,
        },
      },
    );
    return res.modifiedCount > 0;
  }

  /** NT-015 step 2: running paid rentals whose first notice is due now. */
  async rentalsNoticeDue(now: Date): Promise<StoreRentalRow[]> {
    return this.rentals
      .find({
        kind: 'paid',
        status: StoreRentalStatus.ACTIVE,
        notifiedAt: null,
        noticeDueAt: { $ne: null, $lte: now },
        endsAt: { $gt: now },
      })
      .sort({ endsAt: 1 })
      .limit(500)
      .lean<StoreRentalRow[]>();
  }

  /**
   * Claims the first notice once. `skipLate`: an EX-037 "both" first notice
   * sent already inside the T-6h window also closes the second one, so only
   * one fires (Nischay review #2).
   */
  async markRentalNotified(
    id: Types.ObjectId,
    at: Date,
    skipLate = false,
  ): Promise<boolean> {
    const res = await this.rentals.updateOne(
      { _id: id, notifiedAt: null },
      {
        $set: skipLate
          ? { notifiedAt: at, notifiedLateAt: at }
          : { notifiedAt: at },
      },
    );
    return res.modifiedCount > 0;
  }

  /**
   * NT-015 step 3, EX-037 arm "both": running paid rentals already told once
   * whose second (T-6h) notice is due now (`lateDueAt` is set only for that
   * arm, so no A/B lookup per row; Nischay review #1).
   */
  async rentalsLateNoticeDue(now: Date): Promise<StoreRentalRow[]> {
    return this.rentals
      .find({
        kind: 'paid',
        status: StoreRentalStatus.ACTIVE,
        notifiedAt: { $ne: null },
        notifiedLateAt: null,
        lateDueAt: { $ne: null, $lte: now },
        endsAt: { $gt: now },
      })
      .sort({ endsAt: 1 })
      .limit(500)
      .lean<StoreRentalRow[]>();
  }

  async markRentalNotifiedLate(id: Types.ObjectId, at: Date): Promise<boolean> {
    const res = await this.rentals.updateOne(
      { _id: id, notifiedLateAt: null },
      { $set: { notifiedLateAt: at } },
    );
    return res.modifiedCount > 0;
  }

  /** INV-02 rental-ended notice: read once. */
  async markRentalSeen(id: string, userId: string, at: Date): Promise<boolean> {
    if (!Types.ObjectId.isValid(id)) return false;
    const res = await this.rentals.updateOne(
      { _id: oid(id), userId: oid(userId), seenAt: null },
      { $set: { seenAt: at } },
    );
    return res.modifiedCount > 0;
  }

  /** Car Trial #10: this Captain's paid rentals of a car (count, RG paid). */
  async paidRentalsOf(
    userId: string,
    carCode: string,
    session: ClientSession | null = null,
  ): Promise<{ count: number; rg: number }> {
    const rows = await this.rentals
      .find({ userId: oid(userId), carCode, kind: 'paid' })
      .select({ priceRg: 1 })
      .session(session)
      .lean<{ priceRg: number | null }[]>();
    return {
      count: rows.length,
      rg: rows.reduce((s, r) => s + (r.priceRg ?? 0), 0),
    };
  }

  // ------------------------------------------------------------ test drives

  async testDriveOf(
    userId: string,
    carCode: string,
  ): Promise<StoreTestDriveRow | null> {
    return this.testDrives
      .findOne({ userId: oid(userId), carCode })
      .lean<StoreTestDriveRow>();
  }

  async testDrivesOf(userId: string): Promise<StoreTestDriveRow[]> {
    return this.testDrives
      .find({ userId: oid(userId) })
      .lean<StoreTestDriveRow[]>();
  }

  async testDriveBySession(
    userId: string,
    sessionId: string,
  ): Promise<StoreTestDriveRow | null> {
    return this.testDrives
      .findOne({ userId: oid(userId), sessionId })
      .lean<StoreTestDriveRow>();
  }

  async testDriveByLastSession(
    userId: string,
    sessionId: string,
  ): Promise<StoreTestDriveRow | null> {
    return this.testDrives
      .findOne({ userId: oid(userId), lastSessionId: sessionId })
      .lean<StoreTestDriveRow>();
  }

  /** G07: the paid rental a purchase made (key `paid:<user>:<idempotency key>`). */
  async rentalByKey(key: string): Promise<StoreRentalRow | null> {
    return this.rentals.findOne({ key }).lean<StoreRentalRow>();
  }

  /**
   * Opens a drive: only when none is in progress (`sessionId` null), so two
   * taps never open two. Null when one is already open.
   */
  async openTestDrive(
    userId: string,
    carCode: string,
    set: {
      sessionId: string;
      startedAt: Date;
      rows: { field: string; assetId: number }[];
      madeConfig: boolean;
      prevSkin: number | null;
      prevCar: number | null;
    },
  ): Promise<StoreTestDriveRow | null> {
    try {
      return await this.testDrives
        .findOneAndUpdate(
          { userId: oid(userId), carCode, sessionId: null },
          {
            $set: { ...set, beatAt: set.startedAt, sessionS: 0 },
            $inc: { drives: 1 },
          },
          { upsert: true, returnDocument: 'after' },
        )
        .lean<StoreTestDriveRow>();
    } catch (e) {
      if (isDuplicateKey(e)) return null;
      throw e;
    }
  }

  /** A heartbeat: adds driven seconds (already clamped by the caller). */
  async beatTestDrive(
    id: Types.ObjectId,
    sessionId: string,
    addS: number,
    at: Date,
  ): Promise<StoreTestDriveRow | null> {
    return this.testDrives
      .findOneAndUpdate(
        { _id: id, sessionId },
        { $inc: { usedS: addS, sessionS: addS }, $set: { beatAt: at } },
        { returnDocument: 'after' },
      )
      .lean<StoreTestDriveRow>();
  }

  /** Closes the drive once (the end call and the sweep can race). */
  async closeTestDrive(
    id: Types.ObjectId,
    sessionId: string,
  ): Promise<StoreTestDriveRow | null> {
    return this.testDrives
      .findOneAndUpdate(
        { _id: id, sessionId },
        {
          $set: {
            sessionId: null,
            lastSessionId: sessionId,
            startedAt: null,
            beatAt: null,
            sessionS: 0,
            rows: [],
            madeConfig: false,
            prevSkin: null,
            prevCar: null,
          },
        },
        { returnDocument: 'before' },
      )
      .lean<StoreTestDriveRow>();
  }

  /** Drives whose client went quiet before `before` (app closed mid-drive). */
  async staleTestDrives(before: Date): Promise<StoreTestDriveRow[]> {
    return this.testDrives
      .find({ sessionId: { $ne: null }, beatAt: { $lte: before } })
      .limit(200)
      .lean<StoreTestDriveRow[]>();
  }

  /** NT-014 card shown on the Store pedestal (14-day cap). */
  async markTestDriveCard(
    userId: string,
    carCode: string,
    at: Date,
  ): Promise<void> {
    await this.testDrives.updateOne(
      { userId: oid(userId), carCode },
      { $set: { cardAt: at } },
      { upsert: true },
    );
  }

  /**
   * BF53 · NT-014: the first pedestal view of each car (kept once; a later
   * view never moves it).
   */
  async markTestDriveSeen(
    userId: string,
    carCodes: readonly string[],
    at: Date,
  ): Promise<void> {
    await Promise.all(
      carCodes.map((carCode) =>
        // a pipeline update keeps the first view's time; Mongoose 9 refuses an array update without updatePipeline
        // (500 on GET /store/front, BF53 Play Mode 2026-12-12)
        this.testDrives.updateOne(
          { userId: oid(userId), carCode },
          [{ $set: { seenAt: { $ifNull: ['$seenAt', at] } } }],
          { upsert: true, updatePipeline: true },
        ),
      ),
    );
  }

  // ----------------------------------------------------------- account purge

  async deleteByUserId(userId: string): Promise<number> {
    const [p, v, r, t] = await Promise.all([
      this.players.deleteMany({ userId: oid(userId) }),
      this.votes.deleteMany({ userId: oid(userId) }),
      this.rentals.deleteMany({ userId: oid(userId) }),
      this.testDrives.deleteMany({ userId: oid(userId) }),
    ]);
    return p.deletedCount + v.deletedCount + r.deletedCount + t.deletedCount;
  }
}
