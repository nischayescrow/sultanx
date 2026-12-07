import { abFreezeWindows, frozenBy } from './ab-governance';
import type { AbExperiment } from './keys/ab.schema';
import {
  BATTLE_PASSES_DEFAULTS,
  battlePassesSchema,
} from './keys/battle-passes.schema';
import {
  CALENDAR_WINDOWS_DEFAULTS,
  CALENDAR_WINDOWS_LAUNCH_2027,
  calendarWindowsSchema,
} from './keys/calendar-windows.schema';
import {
  MISSION_BOARDS_DEFAULTS,
  missionBoardsSchema,
} from './keys/mission-boards.schema';
import {
  SEASON_CALENDAR_DEFAULTS,
  seasonCalendarSchema,
} from './keys/season-calendar.schema';
import {
  SUBSCRIPTIONS_DEFAULTS,
  subscriptionsSchema,
} from './keys/subscriptions.schema';
import { resolvePasses } from '../battle-pass/battle-pass.rules';
import { memberCarDue, seasonMonthOf } from '../iap/subscription.rules';
import { riyadhSeasonAt } from '../clock/clock.util';
import { CATALOG_BY_CODE } from '../catalog/catalog.data';
import { CONFIG_REGISTRY } from './keys/registry';
import { TimedCarService } from '../store/rental/timed-car.service';

type Upgrade = (payload: unknown) => unknown;
type Migration = {
  upgrades: Record<string, Upgrade>;
};
/* eslint-disable @typescript-eslint/no-require-imports */
const migration =
  require('../../../migrations/20261126120000-bf19LaunchCalendar.js') as Migration;
/* eslint-enable @typescript-eslint/no-require-imports */

/** Riyadh is UTC+3 all year: 00:00 Riyadh = 21:00 UTC the day before. */
const at = (iso: string) => new Date(iso);
const LAST_MS_2026 = at('2026-12-31T20:59:59.999Z'); // 31 Dec 23:59:59.999 Riyadh
const JAN_1 = at('2026-12-31T21:00:00.000Z'); // 1 Jan 2027 00:00 Riyadh
const LAST_MS_JAN = at('2027-01-31T20:59:59.999Z'); // 31 Jan 23:59:59.999 Riyadh
const FEB_1 = at('2027-01-31T21:00:00.000Z'); // 1 Feb 2027 00:00 Riyadh

const seasons = SEASON_CALENDAR_DEFAULTS.seasons;
const passAt = (t: Date) => {
  const r = resolvePasses(BATTLE_PASSES_DEFAULTS, t);
  return {
    active: r.active?.pass.id ?? null,
    grace: r.grace?.pass.id ?? null,
    next: r.next?.pass.id ?? null,
  };
};
const exp = (over: Partial<AbExperiment>): AbExperiment => ({
  exp_id: 'EX-900',
  name: 'test',
  layer: 'LY-01',
  unit: 'user',
  state: 'draft',
  risk_tier: 'low',
  traffic_bp: 1_000,
  geos: null,
  variants: [
    { id: 'A', control: true, weight_bp: 5_000, params: {} },
    { id: 'B', control: false, weight_bp: 5_000, params: {} },
  ],
  ...over,
});
/**
 * Freeze window ids that stop `e` from starting at `t`, once an ADMIN has
 * activated the launch calendar draft (§75.8).
 */
const frozenAt = (e: AbExperiment, t: Date) =>
  abFreezeWindows(CALENDAR_WINDOWS_LAUNCH_2027)
    .filter(
      (w) =>
        frozenBy(e, w) &&
        Date.parse(w.from) <= t.getTime() &&
        t.getTime() < Date.parse(w.to),
    )
    .map((w) => w.id);
const medium = exp({ risk_tier: 'medium' });
const economy = exp({ layer: 'LY-02' });

describe('BF19 launch calendar (GDD 2026-11-26, Riyadh server clock)', () => {
  describe('31 Dec → 1 Jan 2027: Season 1 (soft launch) opens', () => {
    it('31 Dec 23:59:59 Riyadh is before Season 1; no pass is live yet, S1 is next', () => {
      expect(riyadhSeasonAt(LAST_MS_2026, seasons)).toBeNull();
      expect(seasonMonthOf(LAST_MS_2026, seasons)).toBeNull();
      expect(passAt(LAST_MS_2026)).toEqual({
        active: null,
        grace: null,
        next: 'S1',
      });
      expect(
        memberCarDue(
          seasonMonthOf(LAST_MS_2026, seasons),
          SUBSCRIPTIONS_DEFAULTS,
        ),
      ).toBeNull();
    });

    it('1 Jan 00:00 Riyadh (31 Dec 21:00 UTC) = Season 1, S1 Sandstorm Trial on sale (BF30), member car CAR-M01 due', () => {
      expect(riyadhSeasonAt(JAN_1, seasons)).toMatchObject({
        id: 1,
        start: '2027-01',
        months: 1,
        passes: 1,
      });
      expect(passAt(JAN_1)).toEqual({ active: 'S1', grace: null, next: 'BP1' });
      const s1 = BATTLE_PASSES_DEFAULTS.passes.find((p) => p.id === 'S1');
      expect(s1?.name.en).toBe('Sandstorm Trial');
      expect(s1?.test_rewards).toBe(false);
      expect(s1?.tiers).toHaveLength(30);
      expect(
        memberCarDue(seasonMonthOf(JAN_1, seasons), SUBSCRIPTIONS_DEFAULTS),
      ).toEqual({
        kind: 'car',
        code: 'CAR-M01',
        season: 1,
      });
    });

    it('no freeze window is open in January (soft-launch tests may start)', () => {
      expect(frozenAt(medium, JAN_1)).toEqual([]);
      expect(frozenAt(economy, JAN_1)).toEqual([]);
      expect(
        frozenAt(exp({ risk_tier: 'high', layer: 'LY-02' }), LAST_MS_JAN),
      ).toEqual([]);
    });
  });

  describe('31 Jan → 1 Feb 2027: Ramadan season + GCC launch freeze', () => {
    it('31 Jan 23:59:59 Riyadh is still Season 1 with S1 live', () => {
      expect(riyadhSeasonAt(LAST_MS_JAN, seasons)?.id).toBe(1);
      expect(passAt(LAST_MS_JAN).active).toBe('S1');
    });

    it('1 Feb 00:00 Riyadh = Season 2 "Ramadan season", month 1; BP1 live, S1 in its grace week', () => {
      expect(riyadhSeasonAt(FEB_1, seasons)).toMatchObject({
        id: 2,
        start: '2027-02',
        months: 2,
        passes: 2,
        name: { en: 'Ramadan season' },
      });
      expect(seasonMonthOf(FEB_1, seasons)).toEqual({ season: 2, month: 1 });
      expect(passAt(FEB_1)).toEqual({
        active: 'BP1',
        grace: 'S1',
        next: 'BP2',
      });
      // Ramadan season member car CAR-M02 (Subscriptions #21), due on day 1.
      expect(
        memberCarDue(seasonMonthOf(FEB_1, seasons), SUBSCRIPTIONS_DEFAULTS),
      ).toEqual({ kind: 'car', code: 'CAR-M02', season: 2 });
      expect(
        memberCarDue(
          seasonMonthOf(at('2027-01-31T20:59:59.999Z'), seasons),
          SUBSCRIPTIONS_DEFAULTS,
        ),
      ).toEqual({ kind: 'car', code: 'CAR-M01', season: 1 });
    });

    it('GCC launch month Feb 1–28: no Medium/High starts; Low and economy-Low are untouched until Ramadan', () => {
      expect(frozenAt(medium, FEB_1)).toEqual(['gcc_launch_2027']);
      expect(frozenAt(exp({}), FEB_1)).toEqual([]);
      expect(frozenAt(economy, FEB_1)).toEqual([]);
      expect(frozenAt(medium, at('2027-02-28T20:59:59.999Z'))).toEqual([
        'gcc_launch_2027',
      ]);
      expect(frozenAt(medium, at('2027-02-28T21:00:00.000Z'))).toEqual([]);
    });

    it('Ramadan Feb 8 – Mar 10 (end day included): no economy or pricing tests', () => {
      expect(frozenAt(economy, at('2027-02-07T20:59:59.999Z'))).toEqual([]);
      expect(frozenAt(economy, at('2027-02-07T21:00:00.000Z'))).toEqual([
        'ramadan_2027',
      ]);
      expect(
        frozenAt(exp({ exp_id: 'EX-013' }), at('2027-02-07T21:00:00.000Z')),
      ).toEqual(['ramadan_2027']);
      expect(frozenAt(economy, at('2027-03-10T20:59:59.999Z'))).toEqual([
        'ramadan_2027',
      ]);
      expect(frozenAt(economy, at('2027-03-10T21:00:00.000Z'))).toEqual([]);
    });
  });

  describe('later launch months', () => {
    it('1 Mar = Season 2 month 2: BP2 live, BP1 in grace; member accessory RIM-M01 (Rims first)', () => {
      const MAR_1 = at('2027-02-28T21:00:00.000Z');
      expect(seasonMonthOf(MAR_1, seasons)).toEqual({ season: 2, month: 2 });
      expect(passAt(MAR_1)).toEqual({
        active: 'BP2',
        grace: 'BP1',
        next: null,
      });
      expect(
        SUBSCRIPTIONS_DEFAULTS.member_rewards.find((r) => r.season === 2),
      ).toMatchObject({ accessory_code: 'RIM-M01' });
    });

    it('1 Apr = Season 3 (Apr – May), then 2-month seasons repeat', () => {
      expect(
        riyadhSeasonAt(at('2027-03-31T21:00:00.000Z'), seasons),
      ).toMatchObject({
        id: 3,
        start: '2027-04',
        months: 2,
      });
      expect(riyadhSeasonAt(at('2027-03-31T20:59:59.999Z'), seasons)?.id).toBe(
        2,
      );
      expect(
        riyadhSeasonAt(at('2027-05-31T21:00:00.000Z'), seasons),
      ).toMatchObject({
        id: 4,
        start: '2027-06',
      });
    });

    it('the defaults are valid config', () => {
      expect(() =>
        seasonCalendarSchema.parse(SEASON_CALENDAR_DEFAULTS),
      ).not.toThrow();
      expect(() =>
        calendarWindowsSchema.parse(CALENDAR_WINDOWS_DEFAULTS),
      ).not.toThrow();
      expect(() =>
        calendarWindowsSchema.parse(CALENDAR_WINDOWS_LAUNCH_2027),
      ).not.toThrow();
      expect(
        MISSION_BOARDS_DEFAULTS.passes.map((p) => [p.pass_id, p.month]),
      ).toEqual([
        ['BP1', '2027-02'],
        ['BP2', '2027-03'],
      ]);
      expect(BATTLE_PASSES_DEFAULTS.passes.map((p) => [p.id, p.month])).toEqual(
        [
          ['S1', '2027-01'],
          ['BP1', '2027-02'],
          ['BP2', '2027-03'],
        ],
      );
    });
  });
});

/** The live (dev) config before BF19: the pre-2026-11-26 launch dates. */
const OLD = {
  season_calendar: {
    seasons: [
      { id: 1, start: '2026-12', months: 1, passes: 1 },
      { id: 2, start: '2027-01', months: 2, passes: 2 },
    ],
  },
};
function oldBattlePasses() {
  const p = structuredClone(BATTLE_PASSES_DEFAULTS);
  const months: Record<string, string> = {
    S1: '2026-12',
    BP1: '2027-01',
    BP2: '2027-02',
  };
  for (const pass of p.passes) pass.month = months[pass.id];
  return p;
}
function oldMissionBoards() {
  const p = structuredClone(MISSION_BOARDS_DEFAULTS);
  p.passes[0].month = '2027-01';
  p.passes[1].month = '2027-02';
  return p;
}
function oldSubscriptions() {
  return {
    ...structuredClone(SUBSCRIPTIONS_DEFAULTS),
    member_rewards: [{ season: 1, car_code: 'CAR-M01', accessory_code: null }],
  };
}

describe('migration bf19LaunchCalendar', () => {
  const up = migration.upgrades;

  it('moves every key from the old dates to the defaults, and a second run changes nothing', () => {
    const cases: [string, unknown, { parse(v: unknown): unknown }, unknown][] =
      [
        [
          'season_calendar',
          OLD.season_calendar,
          seasonCalendarSchema,
          SEASON_CALENDAR_DEFAULTS,
        ],
        [
          'battle_passes',
          oldBattlePasses(),
          battlePassesSchema,
          BATTLE_PASSES_DEFAULTS,
        ],
        [
          'mission_boards',
          oldMissionBoards(),
          missionBoardsSchema,
          MISSION_BOARDS_DEFAULTS,
        ],
        [
          'subscriptions',
          oldSubscriptions(),
          subscriptionsSchema,
          SUBSCRIPTIONS_DEFAULTS,
        ],
      ];
    for (const [key, before, schema, want] of cases) {
      const next = up[key](before);
      expect([key, schema.parse(next)]).toEqual([key, want]);
      expect([key, up[key](next)]).toEqual([key, null]);
    }
  });

  it('leaves calendar_windows to the bf19c draft (§75.8)', () => {
    expect(Object.keys(up)).toEqual([
      'season_calendar',
      'battle_passes',
      'mission_boards',
      'subscriptions',
    ]);
  });

  it('keeps Live Ops edits: season names, other member rows', () => {
    const named = up.season_calendar({
      seasons: [
        {
          id: 1,
          start: '2026-12',
          months: 1,
          passes: 1,
          name: { en: 'Soft launch', ar: null },
        },
        { id: 2, start: '2027-01', months: 2, passes: 2 },
        { id: 3, start: '2027-03', months: 2, passes: 2 },
        { id: 4, start: '2027-05', months: 2, passes: 2 },
      ],
    }) as { seasons: unknown[] };
    expect(seasonCalendarSchema.parse(named).seasons).toEqual([
      {
        id: 1,
        start: '2027-01',
        months: 1,
        passes: 1,
        name: { en: 'Soft launch', ar: null },
      },
      {
        id: 2,
        start: '2027-02',
        months: 2,
        passes: 2,
        name: { en: 'Ramadan season', ar: null },
      },
      { id: 3, start: '2027-04', months: 2, passes: 2 },
      { id: 4, start: '2027-06', months: 2, passes: 2 },
    ]);

    const subs = up.subscriptions({
      ...oldSubscriptions(),
      member_rewards: [
        { season: 2, car_code: 'CAR-M02', accessory_code: 'RIM-M01' },
        { season: 1, car_code: 'CAR-M01', accessory_code: null },
      ],
    }) as { member_rewards: unknown[] };
    expect(subs.member_rewards).toEqual([
      { season: 1, car_code: 'CAR-M01', accessory_code: null },
      { season: 2, car_code: 'CAR-M02', accessory_code: 'RIM-M01' },
    ]);
  });

  it('refuses a pass month another pass already holds', () => {
    const p = oldBattlePasses() as unknown as {
      passes: Record<string, unknown>[];
    };
    p.passes.push({ ...p.passes[2], id: 'BP3', month: '2027-03' });
    expect(() => up.battle_passes(p)).toThrow(/share 2027-03/);
  });
});

/** A tiny in-memory Mongo collection for the migration tests. */
type Doc = Record<string, unknown>;
const get = (d: Doc, path: string) =>
  path.split('.').reduce<unknown>((o, k) => (o as Doc | undefined)?.[k], d);
const coll = (docs: Doc[]) => {
  const hit = (f: Doc) => (d: Doc) =>
    Object.entries(f).every(([k, v]) => get(d, k) === v);
  return {
    docs,
    findOne: async (f: Doc) => docs.find(hit(f)) ?? null,
    find: (f: Doc) => ({
      toArray: async () => docs.filter(hit(f)),
      sort: () => ({
        limit: () => ({
          toArray: async () =>
            docs
              .filter(hit(f))
              .sort((a, b) => Number(b.version) - Number(a.version))
              .slice(0, 1),
        }),
      }),
    }),
    insertOne: async (d: Doc) =>
      void docs.push({ ...d, _id: `id${docs.length + 100}` }),
    updateOne: async (
      f: Doc,
      u: { $set?: Doc; $setOnInsert?: Doc },
      o?: { upsert?: boolean },
    ) => {
      const d = docs.find(hit(f));
      if (d && u.$set) Object.assign(d, u.$set);
      if (!d && o?.upsert)
        docs.push({ ...u.$setOnInsert, _id: `id${docs.length + 200}` });
    },
    deleteOne: async (f: Doc) => {
      const i = docs.findIndex(hit(f));
      if (i >= 0) docs.splice(i, 1);
    },
    deleteMany: async (f: Doc) => {
      for (let i = docs.length - 1; i >= 0; i--)
        if (hit(f)(docs[i])) docs.splice(i, 1);
    },
  };
};
describe('BF19 follow-up: Ramadan season member car CAR-M02 (Subscriptions #21)', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const bf19b =
    require('../../../migrations/20261126130000-bf19bMemberCarM02.js') as {
      upgrade(p: unknown): { member_rewards: unknown[] } | null;
    };

  it('the catalog has CAR-M02 (hidden, never sold, VIP, Legendary) with its 6-item kit', () => {
    const car = CATALOG_BY_CODE.get('CAR-M02');
    expect(car).toMatchObject({
      type: 'car_skin',
      rarity: 'legendary',
      source: 'vip',
      neverSold: true,
      hidden: true,
      priceRc: null,
      priceRg: null,
    });
    const kit = (car as { kit?: string[] }).kit ?? [];
    expect(kit).toEqual([1, 2, 3, 4, 5, 6].map((n) => `CAR-M02-K${n}`));
    for (const code of kit) {
      expect(CATALOG_BY_CODE.get(code)).toMatchObject({
        carCode: 'CAR-M02',
        neverSold: true,
        source: 'kit',
      });
    }
  });

  it.each(['CAR-M01', 'CAR-M02'])(
    '§76: the VIP grant puts %s, its model and all 6 kit items in, with the kit on the car',
    async (code) => {
      const car = CATALOG_BY_CODE.get(code)!;
      const put: [string, number][] = [];
      const inventory = {
        pushOwnedIfAbsent: jest.fn(
          async (_u: string, field: string, row: { assetId: number }) => {
            put.push([field, row.assetId]);
            return true;
          },
        ),
        claimTimedRow: jest.fn(),
      };
      const carConfigs = {
        createKitConfigInSession: jest.fn(async () => true),
      };
      const timed = new TimedCarService(
        inventory as never,
        carConfigs as never,
        {} as never,
      );
      const out = await timed.add(
        'u1',
        car,
        'vip',
        new Date('2027-02-01T00:00:00.000Z'),
        [],
        null,
      );
      const kit = (car.kit ?? []).map((k) => CATALOG_BY_CODE.get(k)!);
      expect(kit).toHaveLength(6);
      expect(put.map(([, id]) => id)).toEqual([
        car.assetId,
        TimedCarService.modelOf(car).assetId,
        ...kit.map((k) => k.assetId),
      ]);
      expect(out.rows).toHaveLength(8);
      const loadout = (
        carConfigs.createKitConfigInSession.mock.calls[0] as unknown[]
      )[3] as Record<string, unknown>;
      for (const k of kit.filter((x) => x.type !== 'decal')) {
        expect(Object.values(loadout)).toContainEqual(k.assetId);
      }
    },
  );

  it('defaults: Season 2 = CAR-M02 + RIM-M01; the schema accepts them', () => {
    expect(
      SUBSCRIPTIONS_DEFAULTS.member_rewards.find((r) => r.season === 2),
    ).toEqual({ season: 2, car_code: 'CAR-M02', accessory_code: 'RIM-M01' });
    expect(
      CONFIG_REGISTRY.subscriptions.schema.safeParse(SUBSCRIPTIONS_DEFAULTS)
        .success,
    ).toBe(true);
  });

  it('bf19b fills the Season 2 car on the BF19 payload, keeps a set car, and a re-run is a no-op', () => {
    const shipped = {
      ...structuredClone(SUBSCRIPTIONS_DEFAULTS),
      member_rewards: [
        { season: 1, car_code: 'CAR-M01', accessory_code: null },
        { season: 2, car_code: null, accessory_code: 'RIM-M01' },
      ],
    };
    const next = bf19b.upgrade(shipped);
    expect(next).toEqual(SUBSCRIPTIONS_DEFAULTS);
    expect(bf19b.upgrade(next)).toBeNull();
    const liveOps = {
      ...shipped,
      member_rewards: [
        shipped.member_rewards[0],
        { season: 2, car_code: 'CAR-M01', accessory_code: 'RIM-M01' },
      ],
    };
    expect(bf19b.upgrade(liveOps)).toBeNull();
  });

  it('bf19b up adds the 7 CAR-M02 asset rows (inactive) + one subscriptions version; re-run no-op; down undoes both', async () => {
    const shipped = {
      ...structuredClone(SUBSCRIPTIONS_DEFAULTS),
      member_rewards: [
        { season: 1, car_code: 'CAR-M01', accessory_code: null },
        { season: 2, car_code: null, accessory_code: 'RIM-M01' },
      ],
    };
    const config = coll([
      {
        _id: 'sub2',
        key: 'subscriptions',
        version: 2,
        status: 'active',
        payload: shipped,
      },
    ]);
    const assets = coll(
      ['CAR-M01', ...[1, 2, 3, 4, 5, 6].map((n) => `CAR-M01-K${n}`)].map(
        (code) => {
          const item = CATALOG_BY_CODE.get(code)!;
          return {
            assetType: item.type,
            assetId: item.assetId,
            isActive: false,
            metaData: { itemCode: code },
          };
        },
      ),
    );
    const db = {
      collection: (name: string) => (name === 'assetData' ? assets : config),
    };
    const mig = bf19b as unknown as {
      up(d: unknown): Promise<void>;
      down(d: unknown): Promise<void>;
    };

    await mig.up(db);
    await mig.up(db);
    const m02 = assets.docs.filter((d) =>
      String(get(d, 'metaData.itemCode')).startsWith('CAR-M02'),
    );
    expect(m02).toHaveLength(7);
    expect(m02.every((d) => d.isActive === false)).toBe(true);
    expect(
      m02.find((d) => get(d, 'metaData.itemCode') === 'CAR-M02'),
    ).toMatchObject({
      assetType: 'car_skin',
      assetId: 802,
      metaData: { modelCode: 'MDL-006', neverSold: true, hidden: true },
    });
    const active = config.docs.filter((d) => d.status === 'active');
    expect(active).toHaveLength(1);
    expect(active[0]).toMatchObject({
      version: 3,
      previousVersion: 2,
      migration: 'bf19bMemberCarM02',
      payload: SUBSCRIPTIONS_DEFAULTS,
    });

    await mig.down(db);
    expect(assets.docs).toHaveLength(7);
    expect(config.docs).toHaveLength(1);
    expect(config.docs[0]).toMatchObject({ version: 2, status: 'active' });
  });
});

describe('BF19 follow-up: calendar_windows launch draft (Maulik §75.5, §75.8)', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const bf19c =
    require('../../../migrations/20261126140000-bf19cCalendarWindowsDraft.js') as {
      target(p: unknown): unknown;
      plan(db: unknown): Promise<{ action: string; draftVersion: number }>;
      up(db: unknown): Promise<void>;
      down(db: unknown): Promise<void>;
    };
  const dbOf = (docs: Doc[]) => {
    const config = coll(docs);
    return { config, db: { collection: () => config } };
  };
  /** Dev before §75.8: bf19LaunchCalendar v1 had made the freezes active, Ramadan unset. */
  const devV2 = {
    ramadan: null,
    freeze_windows: CALENDAR_WINDOWS_LAUNCH_2027.freeze_windows,
  };

  it('the draft = the launch calendar: GCC + Ramadan freezes and only the Ramadan dates', () => {
    expect(bf19c.target(CALENDAR_WINDOWS_DEFAULTS)).toEqual(
      CALENDAR_WINDOWS_LAUNCH_2027,
    );
    expect(bf19c.target(devV2)).toEqual(CALENDAR_WINDOWS_LAUNCH_2027);
  });

  it('keeps Live Ops edits: other freeze windows and a Ramadan already set', () => {
    const ramadan = {
      from: '2027-02-06T21:00:00.000Z',
      to: '2027-03-09T21:00:00.000Z',
      geos: ['SA'],
    };
    const cal = bf19c.target({
      ramadan,
      freeze_windows: [
        {
          id: 'eid',
          label: 'Eid',
          from: '2027-03-09T21:00:00.000Z',
          to: '2027-03-13T21:00:00.000Z',
          applies_to: null,
        },
        {
          id: 'gcc_launch_2027',
          label: 'old',
          from: '2026-12-31T21:00:00.000Z',
          to: '2027-01-31T21:00:00.000Z',
          applies_to: 'med_high',
        },
      ],
    }) as { ramadan: unknown; freeze_windows: { id: string; from: string }[] };
    expect(calendarWindowsSchema.parse(cal)).toEqual(cal);
    expect(cal.ramadan).toEqual(ramadan);
    expect(cal.freeze_windows.map((w) => [w.id, w.from])).toEqual([
      ['eid', '2027-03-09T21:00:00.000Z'],
      ['gcc_launch_2027', '2027-01-31T21:00:00.000Z'],
      ['ramadan_2027', '2027-02-07T21:00:00.000Z'],
    ]);
  });

  it('new environment: v1 = the empty seed (active) + v2 draft; nothing goes live; re-run no-op; down removes both', async () => {
    const { config, db } = dbOf([]);
    await bf19c.up(db);
    await bf19c.up(db);
    expect(config.docs.map((d) => [d.version, d.status, d.payload])).toEqual([
      [1, 'active', CALENDAR_WINDOWS_DEFAULTS],
      [2, 'draft', CALENDAR_WINDOWS_LAUNCH_2027],
    ]);
    expect(await bf19c.plan(db)).toMatchObject({
      action: 'none: draft v2 waiting',
    });
    await bf19c.down(db);
    expect(config.docs).toEqual([]);
  });

  it('dev (freezes active, Ramadan unset): one draft v3; the active version is untouched', async () => {
    const { config, db } = dbOf([
      {
        _id: 'v1',
        key: 'calendar_windows',
        version: 1,
        status: 'retired',
        payload: CALENDAR_WINDOWS_DEFAULTS,
      },
      {
        _id: 'v2',
        key: 'calendar_windows',
        version: 2,
        status: 'active',
        payload: devV2,
      },
    ]);
    expect(await bf19c.plan(db)).toMatchObject({
      action: 'draft',
      draftVersion: 3,
    });
    await bf19c.up(db);
    expect(config.docs.map((d) => [d.version, d.status])).toEqual([
      [1, 'retired'],
      [2, 'active'],
      [3, 'draft'],
    ]);
    expect(config.docs[2]).toMatchObject({
      payload: CALENDAR_WINDOWS_LAUNCH_2027,
      previousVersion: 2,
      migration: 'bf19cCalendarWindowsDraft',
    });
    // Once an ADMIN has activated v3, the migration adds nothing and down refuses.
    config.docs[1].status = 'retired';
    config.docs[2].status = 'active';
    expect(await bf19c.plan(db)).toMatchObject({
      action: 'none: already active',
    });
    await expect(bf19c.down(db)).rejects.toThrow(/retire it in admin first/);
  });
});
