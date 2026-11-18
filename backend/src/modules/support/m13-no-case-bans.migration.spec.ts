import { Types } from 'mongoose';
import { STAFF_ROLES } from '../user/schemas/user.schema';
import { NO_CASE_BAN_REASON, SUSPENSION_REASONS } from './types/support.types';

type Doc = Record<string, unknown>;
type Migration = {
  STAFF_ROLES: number[];
  NO_CASE_BAN_REASON: string;
  APPEAL_COUNTER_START: number;
  SOURCE: string;
  plan(db: unknown): Promise<{ counts: Record<string, number> }>;
  up(db: unknown): Promise<void>;
  down(db: unknown): Promise<void>;
};
/* eslint-disable @typescript-eslint/no-require-imports */
const migration =
  require('../../../migrations/20261118120000-m13NoCaseBans.js') as Migration;
/* eslint-enable @typescript-eslint/no-require-imports */

/** Just enough of the Mongo driver for this migration. */
function fakeDb(data: Record<string, Doc[]>) {
  const same = (a: unknown, b: unknown) => String(a) === String(b);
  const matches = (doc: Doc, q: Doc): boolean =>
    Object.entries(q).every(([k, v]) => {
      const cur = doc[k];
      if (v && typeof v === 'object' && !(v instanceof Types.ObjectId)) {
        const op = v as { $in?: unknown[]; $nin?: unknown[] };
        if (op.$in) return op.$in.some((x) => same(x, cur));
        if (op.$nin) return cur == null || !op.$nin.includes(cur);
      }
      return v === null ? cur == null : same(cur, v);
    });
  const coll = (name: string) => {
    const rows = (data[name] ??= []);
    return {
      find: (q: Doc) => ({ toArray: async () => rows.filter((d) => matches(d, q)) }),
      distinct: async (field: string, q: Doc) =>
        rows.filter((d) => matches(d, q)).map((d) => d[field]),
      findOneAndUpdate: async (q: Doc, u: { $inc: { seq: number } }) => {
        let row = rows.find((d) => matches(d, q));
        if (!row) rows.push((row = { ...q, seq: 0 }));
        row.seq = (row.seq as number) + u.$inc.seq;
        return { ...row };
      },
      insertOne: async (doc: Doc) => {
        const clash = rows.some(
          (d) => same(d.userId, doc.userId) && d.status === 'active',
        );
        if (clash) throw Object.assign(new Error('E11000'), { code: 11000 });
        rows.push({ _id: new Types.ObjectId(), ...doc });
      },
      updateOne: async (q: Doc, u: { $set: Doc }) => {
        const row = rows.find((d) => matches(d, q));
        if (row) Object.assign(row, u.$set);
      },
      deleteOne: async (q: Doc) => {
        const i = rows.findIndex((d) => matches(d, q));
        if (i >= 0) rows.splice(i, 1);
      },
    };
  };
  return { collection: coll };
}

describe('migration m13NoCaseBans (Customer Support rule 17, 2026-11-18)', () => {
  const BANNED_AT = new Date('2026-09-01T08:00:00Z');
  const legacy = new Types.ObjectId();
  const noDate = new Types.ObjectId();
  const cased = new Types.ObjectId();
  const staff = new Types.ObjectId();
  const deleting = new Types.ObjectId();
  const active = new Types.ObjectId();
  let data: Record<string, Doc[]>;

  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    data = {
      users: [
        { _id: legacy, accStatus: 0, bannedAt: BANNED_AT },
        { _id: noDate, accStatus: 0, bannedAt: null, role: null },
        { _id: cased, accStatus: 0, bannedAt: null },
        { _id: staff, accStatus: 0, bannedAt: BANNED_AT, role: 2 },
        { _id: deleting, accStatus: 0, bannedAt: null },
        { _id: active, accStatus: 1, bannedAt: null },
      ],
      suspensions: [
        { _id: new Types.ObjectId(), userId: cased, status: 'active', reason: 'cheating', caseNo: 'SX-BAN-30001' },
      ],
      'account-deletion-requests': [{ userId: deleting, status: 'deleting' }],
      support_counters: [{ _id: 'appeal', seq: 4 }],
    };
  });

  afterEach(() => jest.restoreAllMocks());

  it('uses the API constants', () => {
    expect(migration.STAFF_ROLES).toEqual([...STAFF_ROLES]);
    expect(migration.NO_CASE_BAN_REASON).toBe(NO_CASE_BAN_REASON);
    expect(SUSPENSION_REASONS).toContain(migration.NO_CASE_BAN_REASON);
    expect(migration.APPEAL_COUNTER_START).toBe(30000);
  });

  it('plan (dry run): counts and writes nothing', async () => {
    const before = JSON.stringify(data);
    const p = await migration.plan(fakeDb(data));
    expect(p.counts).toEqual({
      blocked_players: 4,
      with_active_case: 1,
      being_deleted: 1,
      cases_to_make: 2,
      of_which_with_bannedAt: 1,
    });
    expect(JSON.stringify(data)).toBe(before);
  });

  it('up: a permanent `other` case for each ban without one; bannedAt cleared; twice = no change', async () => {
    const db = fakeDb(data);
    await migration.up(db);
    const made = data.suspensions.filter((s) => s.source === migration.SOURCE);
    expect(made.map((s) => String(s.userId)).sort()).toEqual(
      [String(legacy), String(noDate)].sort(),
    );
    const forLegacy = made.find((s) => String(s.userId) === String(legacy));
    expect(forLegacy).toMatchObject({
      reason: 'other',
      status: 'active',
      endsAt: null,
      durationDays: null,
      caseId: null,
      createdBy: null,
      appealTicketId: null,
      startsAt: BANNED_AT,
      legacyBannedAt: BANNED_AT,
    });
    expect(made.map((s) => s.caseNo).sort()).toEqual(['SX-BAN-30005', 'SX-BAN-30006']);
    expect(data.support_counters[0].seq).toBe(6);
    const user = (id: Types.ObjectId) => data.users.find((u) => u._id === id);
    expect(user(legacy)).toMatchObject({ accStatus: 0, bannedAt: null });
    expect(user(staff)?.bannedAt).toBe(BANNED_AT);

    await migration.up(db);
    expect(data.suspensions).toHaveLength(3);
    expect(data.support_counters[0].seq).toBe(6);
    expect((await migration.plan(db)).counts.cases_to_make).toBe(0);
  });

  it('up: skips a ban a sign-in gave its case meanwhile', async () => {
    const db = fakeDb(data);
    const real = db.collection;
    db.collection = (name: string) => {
      const c = real(name);
      if (name !== 'suspensions') return c;
      return {
        ...c,
        // The sign-in lands between the scan and the insert.
        distinct: async (field: string, q: Doc) => {
          const out = await c.distinct(field, q);
          data.suspensions.push({ userId: legacy, status: 'active', reason: 'other' });
          return out;
        },
      };
    };
    await migration.up(db);
    expect(
      data.suspensions.filter((s) => String(s.userId) === String(legacy)),
    ).toHaveLength(1);
    expect(data.users.find((u) => u._id === legacy)?.bannedAt).toBe(BANNED_AT);
  });

  it('down: removes its unappealed active cases and puts bannedAt back', async () => {
    const db = fakeDb(data);
    await migration.up(db);
    const appealed = data.suspensions.find(
      (s) => String(s.userId) === String(noDate),
    );
    appealed!.appealTicketId = new Types.ObjectId();
    await migration.down(db);
    expect(data.suspensions.map((s) => String(s.userId)).sort()).toEqual(
      [String(cased), String(noDate)].sort(),
    );
    expect(data.users.find((u) => u._id === legacy)?.bannedAt).toBe(BANNED_AT);
  });
});
