import {
  StoreRowsGuard,
  type GuardCollection,
  type GuardDb,
} from './store-rows-guard';

/**
 * The rules of the Store cleanup helper, without the dev DB (BF68).
 * Run: npx jest --rootDir . test/utils/store-rows-guard.spec.ts
 */

type Row = Record<string, unknown> & { _id: string };

const val = (x: unknown) => (x instanceof Date ? x.getTime() : x);
function matches(row: Row, filter: Record<string, unknown>): boolean {
  return Object.entries(filter).every(([key, cond]) => {
    if (key === '$or') {
      return (cond as Record<string, unknown>[]).some((f) => matches(row, f));
    }
    const v = val(row[key]);
    if (cond && typeof cond === 'object' && !(cond instanceof Date)) {
      const c = cond as Record<string, unknown>;
      if ('$in' in c) return (c.$in as unknown[]).map(val).includes(v);
      if ('$gt' in c)
        return v !== undefined && (v as number) > (val(c.$gt) as number);
      if ('$gte' in c)
        return v !== undefined && (v as number) >= (val(c.$gte) as number);
    }
    return v === val(cond);
  });
}

class FakeColl implements GuardCollection {
  rows: Row[] = [];
  find(filter: Record<string, unknown>) {
    return {
      toArray: async () =>
        this.rows.filter((r) => matches(r, filter)).map((r) => ({ ...r })),
    };
  }
  async deleteMany(filter: Record<string, unknown>) {
    this.rows = this.rows.filter((r) => !matches(r, filter));
  }
  async replaceOne(
    filter: Record<string, unknown>,
    doc: Record<string, unknown>,
    options?: Record<string, unknown>,
  ) {
    const i = this.rows.findIndex((r) => matches(r, filter));
    if (i >= 0) this.rows[i] = { ...(doc as Row) };
    else if (options?.upsert) this.rows.push({ ...(doc as Row) });
  }
}

class FakeDb implements GuardDb {
  colls: Record<string, FakeColl> = {};
  collection(name: string) {
    return (this.colls[name] ??= new FakeColl());
  }
  c(name: string) {
    return this.collection(name) as FakeColl;
  }
}

/** The cleanup the seven specs had before: every row touched since the start, for everyone. */
async function oldCleanup(db: FakeDb, started: Date) {
  for (const c of ['store_slots', 'store_item_stats', 'store_archive']) {
    await db.collection(c).deleteMany({
      $or: [{ createdAt: { $gte: started } }, { updatedAt: { $gte: started } }],
    });
  }
  await db.collection('store_item_cycles').deleteMany({ cycle: { $gte: 1 } });
}

const REAL_NOW = new Date('2026-12-16T12:00:00.000Z');
const STARTED = new Date('2026-12-16T11:59:00.000Z');
const IN_RUN = new Date('2026-12-16T12:00:30.000Z');
const LONG_AGO = new Date('2026-12-01T00:00:00.000Z');
const TEST_DAY = new Date('2027-03-01T00:00:00.000Z');

function seed() {
  const db = new FakeDb();
  db.c('store_item_stats').rows = [
    // used by the test, will change
    {
      _id: 's1',
      itemCode: 'CAR-005',
      views: 10,
      purchases: 2,
      updatedAt: LONG_AGO,
    },
    // not touched by the test
    {
      _id: 's2',
      itemCode: 'CAR-006',
      views: 7,
      purchases: 1,
      updatedAt: LONG_AGO,
    },
    // the dev server counted a view on this one in the same minutes (before the snapshot)
    {
      _id: 's3',
      itemCode: 'CAR-007',
      views: 3,
      purchases: 0,
      updatedAt: IN_RUN,
    },
  ];
  db.c('store_archive').rows = [
    { _id: 'a1', itemCode: 'CAR-008', status: 'resting', updatedAt: LONG_AGO },
  ];
  db.c('store_item_cycles').rows = [
    { _id: 'c1', itemCode: 'CAR-005', cycle: 3, views: 5, purchases: 1 },
    { _id: 'c2', itemCode: 'CAR-006', cycle: 3, views: 9, purchases: 4 },
  ];
  db.c('store_slots').rows = [
    // today's real period, made by the dev server before the snapshot
    {
      _id: 'p-real',
      slot: 'strip',
      period: '2026-12-16',
      startsAt: new Date('2026-12-16T00:00:00.000Z'),
      createdAt: IN_RUN,
    },
    // a future row that already existed (e.g. a real Re-Drop notice)
    {
      _id: 'p-notice',
      slot: 'redrop_notice',
      period: 'RD-1',
      startsAt: new Date('2027-01-20T00:00:00.000Z'),
      createdAt: LONG_AGO,
    },
  ];
  return db;
}

/** What the spec does to the shared rows (real code, shifted store day). */
function runTest(db: FakeDb) {
  const stats = db.c('store_item_stats');
  stats.rows[0] = {
    ...stats.rows[0],
    views: 25,
    purchases: 3,
    updatedAt: IN_RUN,
  }; // changed
  stats.rows.push({
    _id: 's-new',
    itemCode: 'CAR-005X',
    views: 1,
    updatedAt: IN_RUN,
  }); // new, made by the test
  db.c('store_archive').rows.push({
    _id: 'a-new',
    itemCode: 'CAR-009',
    status: 'resting',
    updatedAt: IN_RUN,
  });
  db.c('store_archive').rows = db
    .c('store_archive')
    .rows.filter((r) => r._id !== 'a1'); // the test deleted one
  const cyc = db.c('store_item_cycles');
  cyc.rows[0] = { ...cyc.rows[0], purchases: 2 };
  cyc.rows.push({
    _id: 'c-new',
    itemCode: 'CAR-005',
    cycle: 9,
    views: 1,
    purchases: 1,
  });
  db.c('store_slots').rows.push(
    {
      _id: 'p-test1',
      slot: 'strip',
      period: '2027-03-01',
      startsAt: TEST_DAY,
      createdAt: IN_RUN,
    },
    {
      _id: 'p-test2',
      slot: 'pedestal',
      period: '2027-03-01',
      startsAt: TEST_DAY,
      createdAt: IN_RUN,
    },
  );
}

const ids = (db: FakeDb, c: string) =>
  db
    .c(c)
    .rows.map((r) => r._id)
    .sort();

describe('StoreRowsGuard (BF68)', () => {
  it('puts a changed row back, deletes a new test row, re-inserts a deleted row, keeps everything else', async () => {
    const db = seed();
    const guard = new StoreRowsGuard(db, { now: () => REAL_NOW });
    await guard.snapshot();
    runTest(db);
    const report = await guard.restore();

    // existing row restored to its old values (also its old updatedAt)
    expect(db.c('store_item_stats').rows.find((r) => r._id === 's1')).toEqual({
      _id: 's1',
      itemCode: 'CAR-005',
      views: 10,
      purchases: 2,
      updatedAt: LONG_AGO,
    });
    // new test rows deleted
    expect(ids(db, 'store_item_stats')).toEqual(['s1', 's2', 's3']);
    expect(ids(db, 'store_item_cycles')).toEqual(['c1', 'c2']);
    expect(
      db.c('store_item_cycles').rows.find((r) => r._id === 'c1')?.purchases,
    ).toBe(1);
    // the archive row the test deleted is back, the new one is gone
    expect(ids(db, 'store_archive')).toEqual(['a1']);
    // untouched rows stay exactly as they were
    expect(db.c('store_item_stats').rows.find((r) => r._id === 's2')).toEqual(
      seed().c('store_item_stats').rows[1],
    );
    expect(db.c('store_item_cycles').rows.find((r) => r._id === 'c2')).toEqual(
      seed().c('store_item_cycles').rows[1],
    );
    // slots: only the new rows of the shifted periods go; today's real period and the earlier future row stay
    expect(ids(db, 'store_slots')).toEqual(['p-notice', 'p-real']);
    expect(report).toMatchObject({
      skipped: false,
      restored: 2,
      reinserted: 1,
      deleted: 3,
      slotsDeleted: 2,
    });
  });

  it('a row that did not change is not written again', async () => {
    const db = seed();
    const guard = new StoreRowsGuard(db, { now: () => REAL_NOW });
    await guard.snapshot();
    const spy = jest.spyOn(db.c('store_item_stats'), 'replaceOne');
    const report = await guard.restore();
    expect(spy).not.toHaveBeenCalled();
    expect(report).toMatchObject({
      restored: 0,
      reinserted: 0,
      deleted: 0,
      slotsDeleted: 0,
    });
  });

  it("with itemCodes it only looks at those items (another item's new row is left alone)", async () => {
    const db = seed();
    const guard = new StoreRowsGuard(db, {
      now: () => REAL_NOW,
      itemCodes: ['CAR-005'],
    });
    await guard.snapshot();
    db.c('store_item_stats').rows.push({
      _id: 'other-new',
      itemCode: 'CAR-099',
      views: 1,
      updatedAt: IN_RUN,
    });
    db.c('store_item_stats').rows.push({
      _id: 'mine-new',
      itemCode: 'CAR-005',
      views: 1,
      updatedAt: IN_RUN,
    });
    await guard.restore();
    expect(ids(db, 'store_item_stats')).toEqual([
      'other-new',
      's1',
      's2',
      's3',
    ]);
  });

  it('no snapshot means no deletes, also when restore is called after a failed beforeAll', async () => {
    const db = seed();
    runTest(db);
    const before = JSON.stringify(db.colls);
    const report = await new StoreRowsGuard(db, {
      now: () => REAL_NOW,
    }).restore();
    expect(report.skipped).toBe(true);
    expect(JSON.stringify(db.colls)).toBe(before);
  });

  it('the old cleanup deletes rows the test never touched (this is what the helper replaces)', async () => {
    const db = seed();
    runTest(db);
    await oldCleanup(db, STARTED);
    // the dev server's row for today's real period (created in the same minutes) is gone ...
    expect(ids(db, 'store_slots')).not.toContain('p-real');
    // ... and so is its stats row (a real Captain's counter), ...
    expect(ids(db, 'store_item_stats')).not.toContain('s3');
    // ... and every per-cycle row of every item (cycle >= 1), also c2 which the test never used.
    expect(ids(db, 'store_item_cycles')).toEqual([]);
    // the changed row s1 is NOT put back by it either (it is deleted, its old counters are lost)
    expect(ids(db, 'store_item_stats')).not.toContain('s1');
  });
});
