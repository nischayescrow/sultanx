import { BadRequestException } from '@nestjs/common';
import { ClockService } from '@/modules/clock/clock.service';
import { RemoteConfigService } from './config.service';
import { RemoteConfigController } from './config.controller';
import {
  AB_GLOBAL_HOLDOUT_BUCKETS,
  AbService,
  abBuckets,
  assignUnit,
  assignUser,
  inGlobalHoldout,
} from './ab.service';
import {
  AB_BUCKETS,
  AB_ELIM_POSITION_MULT_PARAM,
  type AbConfig,
  type AbExperiment,
} from './keys/ab.schema';
import {
  fakeRedis,
  InMemoryConfigEntries,
  InMemoryConfigSnapshots,
} from './testing/in-memory-config.repos';

const N = 100_000;
const ids = (n: number, prefix = 'u') =>
  Array.from(
    { length: n },
    (_, i) => `${prefix}${i.toString(16).padStart(24, '0')}`,
  );

function exp(over: Partial<AbExperiment> = {}): AbExperiment {
  return {
    exp_id: 'EX-001',
    name: 'FTUE beat ladder',
    layer: 'LY-04',
    unit: 'user',
    state: 'running',
    traffic_bp: 8_000,
    variants: [
      { id: 'A', control: true, weight_bp: 5_000, params: {} },
      {
        id: 'B',
        control: false,
        weight_bp: 5_000,
        params: { 'client.ftue_ladder': [7, 12, 18, 25] },
      },
    ],
    ...over,
  };
}

const ctx = { softLaunch: false };

async function setup(softLaunch = false) {
  const redis = fakeRedis();
  const config = new RemoteConfigService(
    new InMemoryConfigEntries() as never,
    new InMemoryConfigSnapshots() as never,
    redis.service as never,
    redis.client as never,
    { record: async () => undefined } as never,
    new ClockService(),
  );
  await config.onModuleInit();
  const env = { soft: softLaunch };
  const ab = new AbService(config, {
    get: () => (env.soft ? 'true' : 'false'),
  } as never);
  ab.onModuleInit();
  const publish = async (payload: AbConfig) => {
    const draft = await config.createDraft('ab', payload, { reason: 'test' });
    await config.activate('ab', draft.version, { reason: 'test' });
  };
  return { config, ab, env, publish };
}

const issues = (fn: () => unknown): string[] => {
  try {
    fn();
  } catch (err) {
    const body = (err as BadRequestException).getResponse() as {
      issues?: { path: string; message: string }[];
    };
    return (body.issues ?? []).map((i) => `${i.path}: ${i.message}`);
  }
  return [];
};

describe('A/B bucketing (P1 T37)', () => {
  it('is deterministic per user and experiment', () => {
    const e = exp();
    for (const id of ids(200)) {
      const first = assignUnit(e, id, ctx);
      for (let i = 0; i < 5; i++) expect(assignUnit(e, id, ctx)).toEqual(first);
    }
    // Another experiment in the same layer hashes independently: among users
    // in both 50/50 tests, about half get the same arm.
    const other = exp({ exp_id: 'EX-024' });
    const both = ids(4_000)
      .map((id) => [assignUnit(e, id, ctx), assignUnit(other, id, ctx)])
      .filter(([a, b]) => a && b);
    const same = both.filter(([a, b]) => a!.variant === b!.variant).length;
    expect(same / both.length).toBeGreaterThan(0.45);
    expect(same / both.length).toBeLessThan(0.55);
  });

  it('keeps variant weights within ±1 % over 100k ids', () => {
    const e = exp({
      traffic_bp: 8_000,
      variants: [
        { id: 'A', control: true, weight_bp: 2_000, params: {} },
        {
          id: 'B',
          control: false,
          weight_bp: 3_000,
          params: { 'client.a': 1 },
        },
        {
          id: 'C',
          control: false,
          weight_bp: 5_000,
          params: { 'client.a': 2 },
        },
      ],
    });
    const counts: Record<string, number> = { A: 0, B: 0, C: 0, out: 0 };
    for (const id of ids(N)) {
      const a = assignUnit(e, id, ctx);
      counts[a ? a.variant : 'out']++;
    }
    const inTest = N - counts.out;
    expect(inTest / N).toBeCloseTo(0.8, 1);
    expect(Math.abs(inTest / N - 0.8)).toBeLessThan(0.01);
    expect(Math.abs(counts.A / inTest - 0.2)).toBeLessThan(0.01);
    expect(Math.abs(counts.B / inTest - 0.3)).toBeLessThan(0.01);
    expect(Math.abs(counts.C / inTest - 0.5)).toBeLessThan(0.01);
  });

  it('ramping traffic adds users and never moves an assigned one', () => {
    const at = (traffic_bp: number) => exp({ traffic_bp });
    let kept = 0;
    let added = 0;
    for (const id of ids(20_000)) {
      const before = assignUnit(at(2_000), id, ctx);
      const after = assignUnit(at(5_000), id, ctx);
      if (before) {
        expect(after?.variant).toBe(before.variant);
        kept++;
      } else if (after) added++;
    }
    expect(kept / 20_000).toBeCloseTo(0.2, 1);
    expect(added / 20_000).toBeCloseTo(0.3, 1);
  });

  it('holds out a sticky 5 % of users from every experiment', () => {
    const all = ids(N);
    const held = all.filter(inGlobalHoldout);
    expect(
      Math.abs(held.length / N - AB_GLOBAL_HOLDOUT_BUCKETS / AB_BUCKETS),
    ).toBeLessThan(0.005);
    const everyone = exp({ traffic_bp: 8_000 });
    for (const id of held.slice(0, 500)) {
      expect(assignUser({ experiments: [everyone] }, 3, id, ctx)).toEqual({
        registry_version: 3,
        holdout: true,
        experiments: {},
      });
    }
  });

  it('serves control params while paused, but keeps the assignment', () => {
    const live = exp();
    const paused = exp({ state: 'paused' });
    const id = ids(500).find((u) => assignUnit(live, u, ctx)?.variant === 'B')!;
    expect(assignUnit(paused, id, ctx)).toEqual({
      variant: 'B',
      params: {},
      paused: true,
    });
    expect(assignUnit(exp({ state: 'concluded' }), id, ctx)).toBeNull();
    expect(assignUnit(exp({ state: 'draft' }), id, ctx)).toBeNull();
  });

  it('ignores age: a former "minor" account enters store/pricing tests like anyone (Legal #8, M25 Q6)', () => {
    const store = exp({ layer: 'LY-03', traffic_bp: 5_000 });
    const users = ids(2_000);
    const plain = users.map((u) => assignUnit(store, u, ctx));
    // An old caller that still passes an age flag gets the same answer.
    for (const minor of [true, null, false]) {
      const flagged = users.map((u) =>
        assignUnit(store, u, { ...ctx, minor } as typeof ctx),
      );
      expect(flagged).toEqual(plain);
    }
    // LY-03 traffic is the ramp only (≈ 50 %), nobody filtered out by age.
    const inTest = plain.filter(Boolean).length / users.length;
    expect(inTest).toBeGreaterThan(0.45);
    expect(inTest).toBeLessThan(0.55);
  });

  it('uses two independent buckets from one hash', () => {
    const [a, b] = abBuckets('x');
    expect(a).toBeGreaterThanOrEqual(0);
    expect(b).toBeLessThan(AB_BUCKETS);
    expect(abBuckets('x')).toEqual([a, b]);
  });
});

describe('ab registry key validation (LC-R2, A/B R4)', () => {
  it('accepts a lobby, Car Grab, flag or client override', async () => {
    const { config } = await setup();
    const payload = {
      experiments: [
        exp({
          // Not a BF26 hooked test: any server param it may override.
          exp_id: 'EX-099',
          layer: 'LY-06',
          traffic_bp: 5_000,
          variants: [
            { id: 'A', control: true, weight_bp: 5_000, params: {} },
            {
              id: 'B',
              control: false,
              weight_bp: 5_000,
              params: {
                'lobby.modes.drift_duel.mmr_band': 150,
                'club_car_grab.grab_slot_frequency': 3,
                'flags.new_store_front': true,
              },
            },
          ],
        }),
        exp(),
      ],
    };
    expect(issues(() => config.validate('ab', payload))).toEqual([]);
  });

  it('accepts the EX-026 Souk Catalog switch, and no other store field (M25)', async () => {
    const { config } = await setup();
    const ex026 = (params: Record<string, unknown>) => ({
      experiments: [
        exp({
          exp_id: 'EX-026',
          name: 'Souk Catalog tab',
          layer: 'LY-03',
          traffic_bp: 5_000,
          variants: [
            { id: 'A', control: true, weight_bp: 5_000, params: {} },
            { id: 'B', control: false, weight_bp: 5_000, params },
          ],
        }),
      ],
    });
    expect(
      issues(() =>
        config.validate(
          'ab',
          ex026({ 'store.souk_catalog_enabled': false }),
        ),
      ),
    ).toEqual([]);
    expect(
      issues(() =>
        config.validate('ab', ex026({ 'store.souk_catalog_enabled': 'no' })),
      ).join(),
    ).toMatch(/invalid store override/);
    for (const path of [
      'store.rentals',
      'store.surfacing',
      'store.daily_deal',
    ]) {
      expect(
        issues(() => config.validate('ab', ex026({ [path]: 1 }))).join(),
      ).toMatch(/no field|invalid store override/);
    }
  });

  it.each([
    ['scoring.break_below_speed_dkmh', 300, /cannot be targeted/],
    ['rank.streak_scope', 'session', /cannot be targeted/],
    ['prosperity.rounding', 'floor', /cannot be targeted/],
    ['season_calendar.seasons', [], /cannot be targeted/],
    ['economy.base_pay_rc', 20, /cannot be targeted/],
    ['rewards.daily_bonus', [100, 100, 150], /cannot be targeted/],
    ['lobby.modes.drift_duel.players', 4, /invalid lobby override/],
    ['lobby.club.rc', 40, /invalid lobby override/],
    ['club_car_grab.grab_slot_frequency', 2, /invalid club_car_grab/],
    ['client.hud_score_scale', 2, /touches scoring/],
    ['client.mission_rc_table', [10, 18, 28], /touches scoring/],
    ['client.rental_price_curve', [5, 10, 18], /touches scoring/],
    ['lobby', 1, /<key>\.<field>/],
  ])('rejects %s', async (path, value, msg) => {
    const { config } = await setup();
    const bad = exp({
      variants: [
        { id: 'A', control: true, weight_bp: 5_000, params: {} },
        {
          id: 'B',
          control: false,
          weight_bp: 5_000,
          params: { [path]: value },
        },
      ],
    });
    const found = issues(() => config.validate('ab', { experiments: [bad] }));
    expect(found.join('\n')).toMatch(msg);
  });

  it('rejects bad weights, controls, traffic caps, layer and param clashes', async () => {
    const { config } = await setup();
    const check = (experiments: AbExperiment[]) =>
      issues(() => config.validate('ab', { experiments })).join('\n');

    expect(
      check([
        exp({
          variants: [
            { id: 'A', control: true, weight_bp: 5_000, params: {} },
            { id: 'B', control: false, weight_bp: 4_000, params: {} },
          ],
        }),
      ]),
    ).toMatch(/add up to 10000/);
    expect(
      check([
        exp({
          variants: [
            { id: 'A', control: true, weight_bp: 5_000, params: {} },
            { id: 'B', control: true, weight_bp: 5_000, params: {} },
          ],
        }),
      ]),
    ).toMatch(/exactly one control/);
    expect(
      check([
        exp({
          variants: [
            {
              id: 'A',
              control: true,
              weight_bp: 5_000,
              params: { 'client.x': 1 },
            },
            { id: 'B', control: false, weight_bp: 5_000, params: {} },
          ],
        }),
      ]),
    ).toMatch(/control serves the live config/);
    expect(check([exp({ layer: 'LY-02', traffic_bp: 4_001 })])).toMatch(
      /at most 4000/,
    );
    expect(
      check([
        exp({ exp_id: 'EX-008', layer: 'LY-02', traffic_bp: 2_000 }),
        exp({
          exp_id: 'EX-021',
          layer: 'LY-02',
          traffic_bp: 2_000,
          variants: [
            { id: 'A', control: true, weight_bp: 5_000, params: {} },
            {
              id: 'B',
              control: false,
              weight_bp: 5_000,
              params: { 'client.y': 1 },
            },
          ],
        }),
      ]),
    ).toMatch(/one test at a time \(EX-008 is live\)/);
    expect(
      check([exp({ exp_id: 'EX-012' }), exp({ exp_id: 'EX-015' })]),
    ).toMatch(/already tested by EX-012/);
    // A queued (approved) test in the same layer is fine.
    expect(
      check([
        exp({ exp_id: 'EX-008', layer: 'LY-02', traffic_bp: 2_000 }),
        exp({
          exp_id: 'EX-021',
          layer: 'LY-02',
          traffic_bp: 2_000,
          state: 'approved',
        }),
      ]),
    ).toBe('');
  });
});

describe('Elimination position multipliers (EL-R15, A/B R5)', () => {
  const elim = exp({
    exp_id: 'EX-004',
    layer: 'LY-02',
    traffic_bp: 4_000,
    variants: [
      { id: 'A', control: true, weight_bp: 5_000, params: {} },
      {
        id: 'B',
        control: false,
        weight_bp: 5_000,
        params: { [AB_ELIM_POSITION_MULT_PARAM]: [100, 75, 55, 40, 35] },
      },
    ],
  });

  it('is rejected when SOFT_LAUNCH=false', async () => {
    const { publish } = await setup(false);
    await expect(publish({ experiments: [elim] })).rejects.toMatchObject({
      response: { code: 'AB_SOFT_LAUNCH_ONLY' },
    });
  });

  it('is accepted in soft launch and stops being served at global launch', async () => {
    const { ab, env, publish } = await setup(true);
    await publish({ experiments: [elim] });
    const id = ids(2_000).find(
      (u) => !inGlobalHoldout(u) && assignUnit(elim, u, ctx)?.variant === 'B',
    )!;
    const soft = await ab.assignmentsFor(id);
    expect(soft.experiments['EX-004'].params).toEqual({
      [AB_ELIM_POSITION_MULT_PARAM]: [100, 75, 55, 40, 35],
    });

    env.soft = false;
    const global = await ab.assignmentsFor(id);
    expect(global.experiments['EX-004']).toEqual({
      variant: 'B',
      params: {},
      paused: false,
    });
  });

  it('rejects a malformed multiplier list', async () => {
    const { config } = await setup(true);
    const bad = structuredClone(elim);
    bad.variants[1].params[AB_ELIM_POSITION_MULT_PARAM] = [100, 75, 55, 40];
    expect(
      issues(() => config.validate('ab', { experiments: [bad] })).join('\n'),
    ).toMatch(/5 whole percentages/);
  });
});

describe('AbService + GET /config/experiments', () => {
  it('returns the live registry version and this user’s variants', async () => {
    const { ab, publish } = await setup();
    await publish({ experiments: [exp()] });
    const controller = new RemoteConfigController({} as never, ab);
    const id = ids(500).find(
      (u) => !inGlobalHoldout(u) && assignUnit(exp(), u, ctx),
    )!;

    const res = await controller.getExperiments({ user: id } as never);
    expect(res.data.registry_version).toBe(2);
    expect(res.data.holdout).toBe(false);
    expect(res.data.experiments['EX-001']).toEqual(assignUnit(exp(), id, ctx));
    await expect(controller.getExperiments({} as never)).rejects.toThrow();
  });

  it('paramFor: the variant value for this user, undefined for control / outside / paused (EX-026)', async () => {
    const { ab, publish } = await setup();
    const ex026 = exp({
      exp_id: 'EX-026',
      name: 'Souk Catalog tab',
      layer: 'LY-03',
      traffic_bp: 5_000,
      variants: [
        { id: 'A', control: true, weight_bp: 5_000, params: {} },
        {
          id: 'B',
          control: false,
          weight_bp: 5_000,
          params: { 'store.souk_catalog_enabled': false },
        },
      ],
    });
    await publish({ experiments: [ex026] });
    const pool = ids(2_000).filter((u) => !inGlobalHoldout(u));
    const inB = pool.find((u) => assignUnit(ex026, u, ctx)?.variant === 'B')!;
    const inA = pool.find((u) => assignUnit(ex026, u, ctx)?.variant === 'A')!;
    const out = pool.find((u) => !assignUnit(ex026, u, ctx))!;
    const P = 'store.souk_catalog_enabled';
    expect(await ab.paramFor(inB, P)).toBe(false);
    // Stable: the same Captain gets the same answer every time.
    for (let i = 0; i < 3; i++) expect(await ab.paramFor(inB, P)).toBe(false);
    expect(await ab.paramFor(inA, P)).toBeUndefined();
    expect(await ab.paramFor(out, P)).toBeUndefined();
    await publish({ experiments: [{ ...ex026, state: 'paused' }] });
    expect(await ab.paramFor(inB, P)).toBeUndefined();
  });

  it('assigns room-unit experiments by room id', async () => {
    const { ab, publish } = await setup();
    const room = exp({ exp_id: 'EX-018', unit: 'room' });
    await publish({ experiments: [room] });
    const roomId = ids(100, 'room').find((r) => assignUnit(room, r, ctx))!;
    expect(await ab.assignmentForUnit('EX-018', roomId)).toEqual(
      assignUnit(room, roomId, ctx),
    );
    expect(await ab.assignmentForUnit('EX-999', roomId)).toBeNull();
    // Room tests are not part of a user's assignment list.
    const userView = await ab.assignmentsFor(roomId);
    expect(userView.experiments['EX-018']).toBeUndefined();
  });
});

describe('AB #19 notification suite (EX-031…038 = Notifications EX-02…09, LY-05)', () => {
  const notifExp = (
    exp_id: string,
    params: Record<string, unknown>,
    over: Partial<AbExperiment> = {},
  ) =>
    exp({
      exp_id,
      name: `Notifications ${exp_id}`,
      layer: 'LY-05',
      traffic_bp: 1_000,
      variants: [
        { id: 'A', control: true, weight_bp: 5_000, params: {} },
        { id: 'B', control: false, weight_bp: 5_000, params },
      ],
      ...over,
    });

  it('EX-036 may only tighten the daily cap to 1 or 2; EX-037 sets the 7-day NT-015 timing', async () => {
    const { config } = await setup();
    const ok = (e: AbExperiment) =>
      issues(() => config.validate('ab', { experiments: [e] }));
    expect(
      ok(notifExp('EX-036', { 'notif_guardrails.daily_cap': 1 })),
    ).toEqual([]);
    for (const bad of [0, 3, 'one']) {
      expect(
        ok(notifExp('EX-036', { 'notif_guardrails.daily_cap': bad })).join(),
      ).toMatch(/invalid notif_guardrails override/);
    }
    expect(
      ok(notifExp('EX-036', { 'notif_guardrails.weekly_cap': 1 })).join(),
    ).toMatch(/no field|invalid notif_guardrails override/);
    for (const mode of ['t6h', 'both', 't24h']) {
      expect(
        ok(notifExp('EX-037', { 'store.rental_notice_7d': mode })),
      ).toEqual([]);
    }
    expect(
      ok(notifExp('EX-037', { 'store.rental_notice_7d': 't12h' })).join(),
    ).toMatch(/invalid store override/);
  });

  it('EX-034 / EX-035 run on campaigns since PC-1 BF14 (copy arms, no params)', async () => {
    const { config } = await setup();
    for (const id of ['EX-034', 'EX-035']) {
      for (const state of ['running', 'paused'] as const) {
        expect(
          issues(() =>
            config.validate('ab', {
              experiments: [notifExp(id, {}, { state })],
            }),
          ),
        ).toEqual([]);
      }
    }
  });

  it('BF17: EX-031 / 032 run as user-unit LY-05 tests with arms A (control) and B', async () => {
    const { config } = await setup();
    for (const id of ['EX-031', 'EX-032']) {
      for (const state of ['running', 'paused'] as const) {
        expect(
          issues(() =>
            config.validate('ab', {
              experiments: [notifExp(id, {}, { state })],
            }),
          ),
        ).toEqual([]);
      }
      const threeArms = notifExp(id, {}, { state: 'running' });
      threeArms.variants = [
        { id: 'A', control: true, weight_bp: 3_000, params: {} },
        { id: 'B', control: false, weight_bp: 3_000, params: {} },
        { id: 'C', control: false, weight_bp: 4_000, params: {} },
      ];
      expect(
        issues(() =>
          config.validate('ab', { experiments: [threeArms] }),
        ).join(),
      ).toMatch(/arms A \(control\) and B/);
      const bControl = notifExp(id, {}, { state: 'running' });
      bControl.variants = [
        { id: 'A', control: false, weight_bp: 5_000, params: {} },
        { id: 'B', control: true, weight_bp: 5_000, params: {} },
      ];
      expect(
        issues(() => config.validate('ab', { experiments: [bControl] })).join(),
      ).toMatch(/arms A \(control\) and B/);
    }
  });

  it('EX-033 / EX-038 are listed only: drafted, never run', async () => {
    const { config } = await setup();
    for (const id of ['EX-033', 'EX-038']) {
      for (const state of ['running', 'paused', 'rolled_out'] as const) {
        expect(
          issues(() =>
            config.validate('ab', {
              experiments: [notifExp(id, { 'client.x_copy': 'b' }, { state })],
            }),
          ).join(),
        ).toMatch(/listed only/);
      }
      expect(
        issues(() =>
          config.validate('ab', {
            experiments: [
              notifExp(id, { 'client.x_copy': 'b' }, { state: 'draft' }),
            ],
          }),
        ),
      ).toEqual([]);
    }
  });

  it('experimentFor: the live arm (control too), null outside / paused / unreadable', async () => {
    const { ab, publish, config } = await setup();
    const ex036 = notifExp(
      'EX-036',
      { 'notif_guardrails.daily_cap': 1 },
      { traffic_bp: 5_000 },
    );
    await publish({ experiments: [ex036] });
    const pool = ids(2_000).filter((u) => !inGlobalHoldout(u));
    const inB = pool.find((u) => assignUnit(ex036, u, ctx)?.variant === 'B')!;
    const inA = pool.find((u) => assignUnit(ex036, u, ctx)?.variant === 'A')!;
    const out = pool.find((u) => !assignUnit(ex036, u, ctx))!;
    expect(await ab.experimentFor(inB, 'EX-036')).toMatchObject({
      variant: 'B',
      params: { 'notif_guardrails.daily_cap': 1 },
    });
    expect(await ab.experimentFor(inA, 'EX-036')).toMatchObject({
      variant: 'A',
      params: {},
    });
    expect(await ab.experimentFor(out, 'EX-036')).toBeNull();
    // LY-05 salt: hash(user_id + "ly05_" + exp_id).
    expect(abBuckets(`${inB}ly05_EX-036`)[0]).toBeLessThan(5_000);
    await publish({ experiments: [{ ...ex036, state: 'paused' }] });
    expect(await ab.experimentFor(inB, 'EX-036')).toBeNull();
    // Config-fetch failure → control, no exposure.
    jest.spyOn(config, 'getActive').mockRejectedValueOnce(new Error('down'));
    expect(await ab.experimentFor(inA, 'EX-036')).toBeNull();
  });

  it('holdoutFor: GH users while the test runs (EX-036 exposure as `holdout`)', async () => {
    const { ab, publish, config } = await setup();
    const ex036 = notifExp('EX-036', { 'notif_guardrails.daily_cap': 1 });
    await publish({ experiments: [ex036] });
    const all = ids(2_000);
    const gh = all.find(inGlobalHoldout)!;
    const notGh = all.find((u) => !inGlobalHoldout(u))!;
    expect(await ab.holdoutFor(gh, 'EX-036')).toBe(true);
    expect(await ab.experimentFor(gh, 'EX-036')).toBeNull();
    expect(await ab.holdoutFor(notGh, 'EX-036')).toBe(false);
    expect(await ab.holdoutFor(gh, 'EX-099')).toBe(false);
    await publish({ experiments: [{ ...ex036, state: 'paused' }] });
    expect(await ab.holdoutFor(gh, 'EX-036')).toBe(false);
    await publish({ experiments: [ex036] });
    jest.spyOn(config, 'getActive').mockRejectedValueOnce(new Error('down'));
    expect(await ab.holdoutFor(gh, 'EX-036')).toBe(false);
  });
});
