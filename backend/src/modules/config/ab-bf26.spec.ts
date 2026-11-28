import {
  assignOtherUnit,
  inGlobalHoldout,
  paramOf,
  switchbackArm,
} from './ab.service';
import {
  AB_AWAITING_HOOKS,
  AB_DROP_HOUR_PARAM,
  AB_FTU03_SCHEME_PARAM,
  AB_FTUE_LADDER_PARAM,
  abSchema,
  type AbExperiment,
} from './keys/ab.schema';

/** BF26 wave 1: hook units, params and the EX-011 country × drop switchback. */
const ctx = { softLaunch: false };
const DROPS = ['DROP-02', 'DROP-03', 'DROP-04', 'DROP-05'];

function exp(over: Partial<AbExperiment> = {}): AbExperiment {
  return {
    exp_id: 'EX-099',
    name: 'test',
    layer: 'LY-04',
    unit: 'user',
    state: 'running',
    risk_tier: 'low',
    traffic_bp: 5_000,
    geos: null,
    switchback: null,
    variants: [
      { id: 'A', control: true, weight_bp: 5_000, params: {} },
      { id: 'B', control: false, weight_bp: 5_000, params: {} },
    ],
    ...over,
  } as AbExperiment;
}

const ex011 = (over: Partial<AbExperiment> = {}) =>
  exp({
    exp_id: 'EX-011',
    name: 'Drop go-live hour',
    layer: 'LY-03',
    unit: 'country_drop',
    traffic_bp: 10_000,
    switchback: { countries: ['EG', 'MA'], drops: DROPS, first: 'A' },
    variants: [
      { id: 'A', control: true, weight_bp: 5_000, params: {} },
      {
        id: 'B',
        control: false,
        weight_bp: 5_000,
        params: { [AB_DROP_HOUR_PARAM]: 21 },
      },
    ],
    ...over,
  });

const issues = (...experiments: AbExperiment[]) => {
  const r = abSchema.safeParse({ experiments });
  return r.success ? [] : r.error.issues.map((i) => i.message);
};

describe('BF26 hooks in the ab registry', () => {
  it('all five wave 1 tests left AB_AWAITING_HOOKS (EX-011 by storeCountry)', () => {
    for (const id of ['EX-001', 'EX-002', 'EX-017', 'EX-005', 'EX-011']) {
      expect(AB_AWAITING_HOOKS.has(id)).toBe(false);
    }
    expect(issues(ex011())).toEqual([]);
    expect(issues(ex011({ state: 'approved' }))).toEqual([]);
  });

  it('EX-002: B preselects the Steering wheel; A (control) keeps Tap buttons', () => {
    const two = (b: unknown) =>
      exp({
        exp_id: 'EX-002',
        variants: [
          { id: 'A', control: true, weight_bp: 5_000, params: {} },
          {
            id: 'B',
            control: false,
            weight_bp: 5_000,
            params: { [AB_FTU03_SCHEME_PARAM]: b },
          },
        ],
      });
    expect(issues(two('steering_wheel'))).toEqual([]);
    expect(issues(two('tilt')).join()).toMatch(/tap_buttons, steering_wheel/);
  });

  it('EX-001: a ladder of 4 rising match counts (GDD A 10/15/20/25, B 7/12/18/25)', () => {
    const ladder = (l: unknown) =>
      exp({
        exp_id: 'EX-001',
        variants: [
          { id: 'A', control: true, weight_bp: 5_000, params: {} },
          {
            id: 'B',
            control: false,
            weight_bp: 5_000,
            params: { [AB_FTUE_LADDER_PARAM]: l },
          },
        ],
      });
    expect(issues(ladder([7, 12, 18, 25]))).toEqual([]);
    expect(issues(ladder([7, 12, 12, 25])).join()).toMatch(/4 rising/);
    expect(issues(ladder([7, 12, 18])).join()).toMatch(/4 rising/);
  });

  it('a hook reads only its own params and its own unit', () => {
    const grab = (params: Record<string, unknown>, unit = 'room') =>
      exp({
        exp_id: 'EX-017',
        layer: 'LY-06',
        unit: unit as AbExperiment['unit'],
        variants: [
          { id: 'A', control: true, weight_bp: 5_000, params: {} },
          { id: 'B', control: false, weight_bp: 5_000, params },
        ],
      });
    expect(issues(grab({ 'club_car_grab.grab_slot_frequency': 3 }))).toEqual(
      [],
    );
    expect(
      issues(grab({ 'club_car_grab.grab_slot_frequency': 3 }, 'user')).join(),
    ).toMatch(/EX-017 is randomised by room/);
    expect(
      issues(grab({ 'lobby.modes.drift_duel.mmr_band': 150 })).join(),
    ).toMatch(/hook reads only club_car_grab.grab_slot_frequency/);

    const queue = exp({
      exp_id: 'EX-005',
      layer: 'LY-06',
      unit: 'queue',
      variants: [
        // A = the live Lobby Config (±100, +25 per 30 s, set by LIVE_OPS).
        { id: 'A', control: true, weight_bp: 5_000, params: {} },
        {
          id: 'B',
          control: false,
          weight_bp: 5_000,
          params: {
            'lobby.modes.drift_duel.mmr_band': 150,
            'lobby.modes.drift_duel.mmr_band_widen': 50,
            'lobby.modes.drift_duel.mmr_band_widen_every_s': 30,
          },
        },
      ],
    });
    expect(issues(queue)).toEqual([]);
  });

  it('switchback rules: country_drop ⇔ plan, two arms, known first arm, no geo fence', () => {
    expect(
      issues(ex011({ state: 'approved', switchback: null })).join(),
    ).toMatch(/needs its switchback plan/);
    expect(
      issues(
        exp({
          switchback: { countries: ['EG', 'MA'], drops: DROPS, first: 'A' },
        }),
      ).join(),
    ).toMatch(/needs its switchback plan, and only it/);
    expect(
      issues(
        ex011({
          state: 'approved',
          switchback: { countries: ['EG', 'MA'], drops: DROPS, first: 'C' },
        }),
      ).join(),
    ).toMatch(/no variant "C"/);
    expect(issues(ex011({ state: 'approved', geos: ['EG'] })).join()).toMatch(
      /not a geo fence/,
    );
    expect(
      issues(
        ex011({
          state: 'approved',
          switchback: { countries: ['EG', 'EG'], drops: DROPS, first: 'A' },
        }),
      ).length,
    ).toBeGreaterThan(0);
  });
});

describe('switchbackArm (EX-011, unit = country × drop)', () => {
  const arm = (e: AbExperiment, c: string, d: string) =>
    switchbackArm(e, c, d, ctx)?.variant ?? null;

  it('EG and MA take opposite arms each drop and swap weekly (2 + 2 over 4 drops)', () => {
    const e = ex011();
    const eg = DROPS.map((d) => arm(e, 'EG', d));
    const ma = DROPS.map((d) => arm(e, 'MA', d));
    expect(eg).toEqual(['A', 'B', 'A', 'B']);
    expect(ma).toEqual(['B', 'A', 'B', 'A']);
    for (let k = 0; k < DROPS.length; k++) expect(eg[k]).not.toBe(ma[k]);
    for (const c of [eg, ma]) {
      expect(c.filter((v) => v === 'A')).toHaveLength(2);
      expect(c.filter((v) => v === 'B')).toHaveLength(2);
    }
  });

  it('`first` sets which arm EG opens with', () => {
    const e = ex011({
      switchback: { countries: ['EG', 'MA'], drops: DROPS, first: 'B' },
    });
    expect(DROPS.map((d) => arm(e, 'EG', d))).toEqual(['B', 'A', 'B', 'A']);
  });

  it('the B arm carries its drop hour; the control arm none', () => {
    const e = ex011();
    expect(switchbackArm(e, 'EG', 'DROP-03', ctx)?.params).toEqual({
      [AB_DROP_HOUR_PARAM]: 21,
    });
    expect(switchbackArm(e, 'EG', 'DROP-02', ctx)?.params).toEqual({});
  });

  it('null outside the plan or while not live; paused keeps the arm, serves control', () => {
    const e = ex011();
    expect(switchbackArm(e, 'AE', 'DROP-02', ctx)).toBeNull();
    expect(switchbackArm(e, 'EG', 'DROP-09', ctx)).toBeNull();
    expect(
      switchbackArm(ex011({ state: 'approved' }), 'EG', 'DROP-02', ctx),
    ).toBeNull();
    expect(
      switchbackArm(ex011({ state: 'paused' }), 'EG', 'DROP-03', ctx),
    ).toEqual({
      variant: 'B',
      params: {},
      paused: true,
    });
  });
});

describe('room / queue units', () => {
  const room = exp({
    exp_id: 'EX-017',
    layer: 'LY-06',
    unit: 'room',
    traffic_bp: 10_000,
    variants: [
      // A = the live cadence (every 4th slot).
      { id: 'A', control: true, weight_bp: 5_000, params: {} },
      {
        id: 'B',
        control: false,
        weight_bp: 5_000,
        params: { 'club_car_grab.grab_slot_frequency': 3 },
      },
    ],
  });
  const queue = exp({
    exp_id: 'EX-005',
    layer: 'LY-06',
    unit: 'queue',
    traffic_bp: 10_000,
    variants: [
      { id: 'A', control: true, weight_bp: 5_000, params: {} },
      {
        id: 'B',
        control: false,
        weight_bp: 5_000,
        params: { 'lobby.modes.drift_duel.mmr_band': 150 },
      },
    ],
  });
  const ab = { experiments: [room, queue, exp()] };

  it('a room gets only room tests, sticky per room-day; both arms occur', () => {
    const seen = new Set<unknown>();
    for (let i = 0; i < 200; i++) {
      const got = assignOtherUnit(ab, 'room', `r${i}:2027-01-08`, ctx);
      expect(Object.keys(got)).toEqual(['EX-017']);
      expect(assignOtherUnit(ab, 'room', `r${i}:2027-01-08`, ctx)).toEqual(got);
      seen.add(paramOf(got, 'club_car_grab.grab_slot_frequency'));
    }
    expect(seen).toEqual(new Set([3, undefined]));
  });

  it('a queue unit skips the global holdout; a room cannot', () => {
    const gh = Array.from({ length: 2_000 }, (_, i) => `u${i}`).find(
      inGlobalHoldout,
    )!;
    expect(
      assignOtherUnit(ab, 'queue', `${gh}:1`, { ...ctx, userId: gh }),
    ).toEqual({});
    expect(
      Object.keys(assignOtherUnit(ab, 'queue', 'x:1', { ...ctx, userId: 'x' })),
    ).toEqual(Object.keys(inGlobalHoldout('x') ? {} : { 'EX-005': 1 }));
    expect(Object.keys(assignOtherUnit(ab, 'room', `${gh}:r`, ctx))).toEqual([
      'EX-017',
    ]);
  });

  it('paramOf: the owner’s value, undefined when no arm sets it', () => {
    const a = { 'EX-005': { variant: 'B', params: { p: 1 }, paused: false } };
    expect(paramOf(a, 'p')).toBe(1);
    expect(paramOf(a, 'q')).toBeUndefined();
  });
});
