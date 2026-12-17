import { isDeepStrictEqual } from 'util';

/**
 * BF68: puts the shared Store rows back after an e2e spec.
 *
 * The Store specs move the store clock to a 2027 day and use the real
 * front / purchase code, which writes shared rows: item stats, the archive,
 * the per-cycle counters and the slot rows of the periods it opens. The old
 * cleanup deleted every such row touched since the spec started, for everyone
 * (also what the dev server or a tester wrote in the same minutes), and the
 * per-cycle rows of every item with `cycle >= 1`.
 *
 * Rules:
 *  - `snapshot()` is taken before the spec's first write. Without a snapshot
 *    `restore()` does nothing (it never deletes on a missing snapshot).
 *  - store_item_stats / store_archive / store_item_cycles (limited to
 *    `itemCodes` when the spec can tell): a row that existed before and now
 *    differs gets its old values back; a row that was deleted is put back; a
 *    row that is new is deleted; a row that is equal is not touched.
 *  - store_slots: only a row that is new AND belongs to a period the spec
 *    opened through its shifted store day (`isTestPeriod`; by default a period
 *    that starts after the real clock now) is deleted. A slot row of today's
 *    real period stays, it may come from the dev server.
 *
 * What can still be lost: restoring a row puts back the values from the
 * snapshot, so a counter the dev server raised on the same item in the same
 * minutes (a real Captain's view, wishlist or purchase) goes back by that
 * much. A new row made by the dev server for another item in that window
 * (stats / archive / cycles without `itemCodes`) is deleted with the spec's
 * own. Rows are matched by `_id`.
 */

/** The slice of a native MongoDB collection this helper uses. */
export interface GuardCollection {
  find(
    filter: Record<string, unknown>,
    options?: Record<string, unknown>,
  ): { toArray(): Promise<Array<Record<string, unknown>>> };
  deleteMany(filter: Record<string, unknown>): Promise<unknown>;
  replaceOne(
    filter: Record<string, unknown>,
    doc: Record<string, unknown>,
    options?: Record<string, unknown>,
  ): Promise<unknown>;
}
export interface GuardDb {
  collection(name: string): GuardCollection;
}

/** Collections keyed by item code (limited to `itemCodes` when given). */
const ITEM_COLLECTIONS = [
  'store_item_stats',
  'store_archive',
  'store_item_cycles',
] as const;
const SLOTS = 'store_slots';

export interface RestoreReport {
  skipped: boolean;
  restored: number;
  reinserted: number;
  deleted: number;
  slotsDeleted: number;
}

const idKey = (row: Record<string, unknown>) => String(row._id);

export class StoreRowsGuard {
  private taken = false;
  private readonly before = new Map<
    string,
    Map<string, Record<string, unknown>>
  >();
  private slotIds = new Set<string>();
  private realNow = new Date();

  constructor(
    private readonly db: GuardDb,
    private readonly options: {
      /** Limit stats / archive / cycles to these item codes (when the spec can tell). */
      itemCodes?: readonly string[];
      /** Is this new slot row a period the spec opened? Default: starts after the real clock. */
      isTestPeriod?: (row: Record<string, unknown>, realNow: Date) => boolean;
      /** The real clock (a test can fix it). */
      now?: () => Date;
    } = {},
  ) {}

  private scope(): Record<string, unknown> {
    const codes = this.options.itemCodes;
    return codes ? { itemCode: { $in: [...codes] } } : {};
  }

  private isTestPeriod(row: Record<string, unknown>): boolean {
    if (this.options.isTestPeriod) {
      return this.options.isTestPeriod(row, this.realNow);
    }
    const at = row.startsAt;
    return at instanceof Date && at.getTime() > this.realNow.getTime();
  }

  /** Read the rows as they are now. Call before the spec's first write. */
  async snapshot(): Promise<void> {
    this.realNow = (this.options.now ?? (() => new Date()))();
    for (const name of ITEM_COLLECTIONS) {
      const rows = await this.db.collection(name).find(this.scope()).toArray();
      this.before.set(name, new Map(rows.map((r) => [idKey(r), r])));
    }
    const future = await this.db
      .collection(SLOTS)
      .find({ startsAt: { $gt: this.realNow } }, { projection: { _id: 1 } })
      .toArray();
    this.slotIds = new Set(future.map(idKey));
    this.taken = true;
  }

  /** Put the shared rows back. Safe to call when `snapshot()` never ran or failed. */
  async restore(): Promise<RestoreReport> {
    const report: RestoreReport = {
      skipped: !this.taken,
      restored: 0,
      reinserted: 0,
      deleted: 0,
      slotsDeleted: 0,
    };
    if (!this.taken) return report;

    for (const name of ITEM_COLLECTIONS) {
      const coll = this.db.collection(name);
      const was = this.before.get(name) ?? new Map();
      const now = await coll.find(this.scope()).toArray();
      const seen = new Set<string>();
      const newIds: unknown[] = [];
      for (const row of now) {
        const key = idKey(row);
        seen.add(key);
        const old = was.get(key);
        if (!old) newIds.push(row._id);
        else if (!isDeepStrictEqual(old, row)) {
          await coll.replaceOne({ _id: old._id }, old);
          report.restored += 1;
        }
      }
      if (newIds.length) {
        await coll.deleteMany({ _id: { $in: newIds } });
        report.deleted += newIds.length;
      }
      for (const [key, old] of was) {
        if (seen.has(key)) continue;
        await coll.replaceOne({ _id: old._id }, old, { upsert: true });
        report.reinserted += 1;
      }
    }

    const slots = this.db.collection(SLOTS);
    const future = await slots
      .find({ startsAt: { $gt: this.realNow } })
      .toArray();
    const mine = future
      .filter((row) => !this.slotIds.has(idKey(row)) && this.isTestPeriod(row))
      .map((row) => row._id);
    if (mine.length) {
      await slots.deleteMany({ _id: { $in: mine } });
      report.slotsDeleted = mine.length;
    }
    return report;
  }
}
