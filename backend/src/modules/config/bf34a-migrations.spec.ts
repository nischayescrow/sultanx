import { ClockService } from '../clock/clock.service';
import { RemoteConfigService } from './config.service';
import { AB_ROLES_DEFAULTS } from './keys/ab-roles.schema';
import { AB_EX006_NAME, upgradeStoredAb } from './keys/ab.schema';
import {
  fakeRedis,
  InMemoryConfigEntries,
  InMemoryConfigSnapshots,
} from './testing/in-memory-config.repos';

type Doc = Record<string, unknown>;
type Migration = {
  plan(db: unknown): Promise<Record<string, unknown>>;
  up(db: unknown): Promise<void>;
  down(db: unknown): Promise<void>;
};
type RenameMigration = Migration & {
  RENAMES: Record<string, string>;
  NAME: string;
  renameParams(p: unknown): {
    params: unknown;
    moved: Array<{ from: string; to: string }>;
  };
  upgrade(p: unknown): { payload: Doc; changes: Doc[] } | null;
};
type RolesMigration = Migration & {
  M26: Record<string, string[]>;
  NEXT: Record<string, string[]>;
  isM26Default(p: unknown): boolean;
};
/* eslint-disable @typescript-eslint/no-require-imports */
const rename =
  require('../../../migrations/20261130120000-bf34aDailyCalendarRename.js') as RenameMigration;
const roles =
  require('../../../migrations/20261130120100-bf34aAbRolesGdd.js') as RolesMigration;
const noticeIndex =
  require('../../../migrations/20261201120000-bf34aInboxNoticeIndex.js') as Omit<
    Migration,
    'plan'
  > & { INDEX_NAME: string; KEYS: Record<string, number> };
/* eslint-enable @typescript-eslint/no-require-imports */

const OLD = 'daily_reward.bonus_rc_shape';
const NEW = 'daily_calendar.daily_rc';

const ex006 = (params: Doc, name = 'Daily Bonus shape') => ({
  exp_id: 'EX-006',
  name,
  layer: 'LY-02',
  unit: 'user',
  state: 'running',
  risk_tier: 'medium',
  traffic_bp: 4_000,
  geos: null,
  variants: [
    { id: 'A', control: true, weight_bp: 5_000, params: {} },
    { id: 'B', control: false, weight_bp: 5_000, params },
  ],
});

/** Just enough of the Mongo driver for these migrations (`config_entries`). */
function fakeDb(rows: Doc[]) {
  let id = 0;
  const matches = (d: Doc, q: Doc) =>
    Object.entries(q).every(([k, v]) => d[k] === v);
  const coll = {
    findOne: async (q: Doc) => rows.find((d) => matches(d, q)) ?? null,
    find: (q: Doc) => {
      let list = rows.filter((d) => matches(d, q));
      const cursor = {
        sort: (s: { version: number }) => {
          list = [...list].sort(
            (a, b) =>
              s.version * ((a.version as number) - (b.version as number)),
          );
          return cursor;
        },
        limit: (n: number) => {
          list = list.slice(0, n);
          return cursor;
        },
        toArray: async () => list,
      };
      return cursor;
    },
    insertOne: async (doc: Doc) => {
      rows.push({ _id: `new-${++id}`, ...doc });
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
  return { collection: () => coll };
}

const row = (
  key: string,
  version: number,
  status: string,
  payload: unknown,
) => ({
  _id: `${key}-${version}`,
  key,
  version,
  status,
  payload,
});
const active = (rows: Doc[], key: string) =>
  rows.filter((r) => r.key === key && r.status === 'active');

describe('BF34a NEW-7 migration · daily_calendar rename (pure)', () => {
  it('renameParams: the old path moves; a value already under the new path wins', () => {
    expect(rename.RENAMES).toEqual({ [OLD]: NEW });
    expect(rename.NAME).toBe(AB_EX006_NAME);
    const shape = { day1: 175, day4: 175 };
    expect(rename.renameParams({ [OLD]: shape, x: 1 })).toEqual({
      params: { [NEW]: shape, x: 1 },
      moved: [{ from: OLD, to: NEW }],
    });
    expect(
      rename.renameParams({ [OLD]: { day1: 1, day4: 349 }, [NEW]: shape }),
    ).toEqual({ params: { [NEW]: shape }, moved: [{ from: OLD, to: NEW }] });
    const same = { [NEW]: shape };
    expect(rename.renameParams(same).params).toBe(same);
    expect(rename.renameParams(null)).toEqual({ params: null, moved: [] });
  });

  it('upgrade: renames the EX-006 param and name; null when nothing changes', () => {
    const other = {
      exp_id: 'EX-003',
      name: 'x',
      variants: [{ id: 'A', params: {} }],
    };
    const up = rename.upgrade({
      experiments: [ex006({ [OLD]: { day1: 175, day4: 175 } }), other],
    })!;
    expect(up.changes).toEqual([
      { exp_id: 'EX-006', variant: 'B', from: OLD, to: NEW },
      {
        exp_id: 'EX-006',
        field: 'name',
        from: 'Daily Bonus shape',
        to: AB_EX006_NAME,
      },
    ]);
    const exps = up.payload.experiments as ReturnType<typeof ex006>[];
    expect(exps[0].name).toBe(AB_EX006_NAME);
    expect(exps[0].variants[1].params).toEqual({
      [NEW]: { day1: 175, day4: 175 },
    });
    expect(exps[1]).toBe(other);
    // Second pass: nothing to do.
    expect(rename.upgrade(up.payload)).toBeNull();
    expect(rename.upgrade({ experiments: [] })).toBeNull();
    expect(rename.upgrade(null)).toBeNull();
  });

  it('upgradeStoredAb (registry read) renames the same way and agrees with the migration', () => {
    const stored = {
      experiments: [ex006({ [OLD]: { day1: 175, day4: 175 } })],
    };
    const read = upgradeStoredAb(stored) as typeof stored;
    expect(read.experiments[0].variants[1].params).toEqual({
      [NEW]: { day1: 175, day4: 175 },
    });
    expect(read.experiments[0].variants[1].params).toEqual(
      (
        rename.upgrade(stored)!.payload.experiments as typeof stored.experiments
      )[0].variants[1].params,
    );
    const fresh = { experiments: [ex006({ [NEW]: { day1: 150, day4: 200 } })] };
    expect(upgradeStoredAb(fresh)).toBe(fresh);
  });

  it('a stored pre-BF34a ab version is served with the new param (not the empty default)', async () => {
    const clock = new ClockService();
    const redis = fakeRedis();
    const entries = new InMemoryConfigEntries();
    const config = new RemoteConfigService(
      entries as never,
      new InMemoryConfigSnapshots() as never,
      redis.service as never,
      redis.client as never,
      { record: jest.fn().mockResolvedValue(undefined) } as never,
      clock,
    );
    await config.onModuleInit();
    const old = await entries.insertDraft({
      key: 'ab',
      payload: { experiments: [ex006({ [OLD]: { day1: 175, day4: 175 } })] },
      reason: 'pre-BF34a row',
    });
    await config.activate('ab', old.version, { reason: 'test' });
    const live = await config.get('ab');
    expect(live.experiments).toHaveLength(1);
    expect(live.experiments[0].variants[1].params).toEqual({
      [NEW]: { day1: 175, day4: 175 },
    });
    expect(
      (await config.getVersion('ab', old.version)).payload.experiments[0]
        .variants[1].params,
    ).toEqual({ [NEW]: { day1: 175, day4: 175 } });
  });
});

describe('BF34a NEW-7 migration · up / down (fake db)', () => {
  it('up adds a new active version, retires the old one, runs twice safely; down restores', async () => {
    const payload = {
      experiments: [ex006({ [OLD]: { day1: 175, day4: 175 } })],
    };
    const rows: Doc[] = [
      row('ab', 1, 'retired', { experiments: [] }),
      row('ab', 2, 'active', payload),
      row('ab', 3, 'draft', payload),
    ];
    const db = fakeDb(rows);
    expect(await rename.plan(db)).toMatchObject({ active: { version: 2 } });
    await rename.up(db);
    expect(active(rows, 'ab').map((r) => r.version)).toEqual([4]);
    const added = rows.find((r) => r.version === 4)!;
    expect(added).toMatchObject({
      migration: 'bf34aDailyCalendarRename',
      previousVersion: 2,
    });
    const exp = (added.payload as typeof payload).experiments[0];
    expect(exp.name).toBe(AB_EX006_NAME);
    expect(exp.variants[1].params).toEqual({ [NEW]: { day1: 175, day4: 175 } });
    // The draft stays as stored (read through upgradeStoredAb).
    expect(rows.find((r) => r.version === 3)!.payload).toBe(payload);

    await rename.up(db);
    expect(rows).toHaveLength(4);

    await rename.down(db);
    expect(rows).toHaveLength(3);
    expect(active(rows, 'ab').map((r) => r.version)).toEqual([2]);
  });

  it('no active ab row: nothing to do', async () => {
    const rows: Doc[] = [];
    await rename.up(fakeDb(rows));
    expect(rows).toEqual([]);
  });
});

describe('BF34a #15 migration · ab_roles GDD defaults', () => {
  it('NEXT is the code default; only the untouched M26 value is replaced', async () => {
    expect(roles.NEXT).toEqual(AB_ROLES_DEFAULTS);
    expect(roles.isM26Default(roles.M26)).toBe(true);
    expect(
      roles.isM26Default({
        create: ['LEAD', 'ADMIN'],
        edit: ['ADMIN', 'LEAD'],
        approve: ['ADMIN', 'LEAD'],
        ramp: ['LEAD', 'ADMIN'],
      }),
    ).toBe(true);
    expect(
      roles.isM26Default({
        ...roles.M26,
        create: ['ADMIN', 'LEAD', 'LIVE_OPS'],
      }),
    ).toBe(false);
    expect(roles.isM26Default(null)).toBe(false);

    const rows: Doc[] = [row('ab_roles', 1, 'active', roles.M26)];
    const db = fakeDb(rows);
    expect(await roles.plan(db)).toMatchObject({
      replace: true,
      next: roles.NEXT,
    });
    await roles.up(db);
    expect(active(rows, 'ab_roles')).toMatchObject([
      { version: 2, payload: roles.NEXT, previousVersion: 1 },
    ]);
    await roles.up(db);
    expect(rows).toHaveLength(2);
    await roles.down(db);
    expect(active(rows, 'ab_roles')).toMatchObject([{ version: 1 }]);
    expect(rows).toHaveLength(1);
  });

  it('an ADMIN-changed value stays', async () => {
    const custom = { ...roles.M26, create: ['ADMIN', 'LEAD', 'LIVE_OPS'] };
    const rows: Doc[] = [row('ab_roles', 1, 'active', custom)];
    const db = fakeDb(rows);
    expect(await roles.plan(db)).toMatchObject({ replace: false, next: null });
    await roles.up(db);
    expect(rows).toHaveLength(1);
  });
});

describe('BF34a §112 #4 migration · Inbox notice index (fake db)', () => {
  function fakeDb(missing = false) {
    const indexes: { name: string; key: unknown }[] = [
      { name: '_id_', key: { _id: 1 } },
    ];
    const coll = {
      listIndexes: () => ({
        toArray: async () => {
          if (missing) throw new Error('ns not found');
          return indexes.map((i) => ({ ...i }));
        },
      }),
      createIndex: jest.fn(async (key: unknown, o: { name: string }) => {
        missing = false;
        indexes.push({ name: o.name, key });
        return o.name;
      }),
      dropIndex: jest.fn(async (name: string) => {
        indexes.splice(
          indexes.findIndex((i) => i.name === name),
          1,
        );
      }),
    };
    const db = { collection: jest.fn(() => coll) };
    return { db, coll, indexes };
  }

  it('builds { after.userIds, at -1 } only when missing; down drops it', async () => {
    const log = jest.spyOn(console, 'log').mockImplementation(() => {});
    const { db, coll, indexes } = fakeDb(true);
    await noticeIndex.up(db);
    expect(db.collection).toHaveBeenCalledWith('admin_audit_log');
    expect(coll.createIndex).toHaveBeenCalledWith(
      { 'after.userIds': 1, at: -1 },
      { name: 'after_userIds_at' },
    );
    await noticeIndex.up(db);
    expect(coll.createIndex).toHaveBeenCalledTimes(1);
    await noticeIndex.down(db);
    expect(indexes.map((i) => i.name)).toEqual(['_id_']);
    await noticeIndex.down(db);
    expect(coll.dropIndex).toHaveBeenCalledTimes(1);
    log.mockRestore();
  });
});
