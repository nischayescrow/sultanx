import { BadRequestException } from '@nestjs/common';
import { ClockService } from '@/modules/clock/clock.service';
import { RemoteConfigService } from './config.service';
import { AbService, assignUnit, inGlobalHoldout } from './ab.service';
import {
  abParamError,
  abSchema,
  type AbConfig,
  type AbExperiment,
} from './keys/ab.schema';
import {
  abNextTermStart,
  abTermStart,
  applyRcShape,
  countryCodeOf,
  falconProductIds,
  installDayAt,
  liveRcShape,
  variantFalconProduct,
  variantMissionDaily,
  variantRcShape,
  withMissionDaily,
} from './ab-hooks';
import { DAILY_REWARD_DEFAULTS } from './keys/daily-reward.schema';
import { ECONOMY_DEFAULTS } from './keys/economy.schema';
import {
  SUBSCRIPTIONS_DEFAULTS,
  subscriptionProductById,
  subscriptionsSchema,
  type SubscriptionsConfig,
} from './keys/subscriptions.schema';
import {
  fakeRedis,
  InMemoryConfigEntries,
  InMemoryConfigSnapshots,
} from './testing/in-memory-config.repos';

/** BF16 (Maulik §70 item 4, §79 item 2.2): EX-006 / EX-007 / EX-013 server arms. */

const ALT = 'falcon_vault_399';
const withAlt = (enabled = true): SubscriptionsConfig =>
  subscriptionsSchema.parse({
    ...SUBSCRIPTIONS_DEFAULTS,
    alt_products: [{ kind: 'falcon', product_id: ALT, usd: 3.99, enabled }],
  });

function ex006(over: Partial<AbExperiment> = {}): AbExperiment {
  return {
    exp_id: 'EX-006',
    name: 'Daily Bonus shape',
    layer: 'LY-02',
    unit: 'user',
    state: 'running',
    risk_tier: 'medium',
    traffic_bp: 4_000,
    geos: null,
    variants: [
      { id: 'A', control: true, weight_bp: 5_000, params: {} },
      {
        id: 'B',
        control: false,
        weight_bp: 5_000,
        params: { 'daily_reward.bonus_rc_shape': { day1: 175, day4: 175 } },
      },
    ],
    ...over,
  };
}

function ex013(over: Partial<AbExperiment> = {}): AbExperiment {
  return {
    exp_id: 'EX-013',
    name: 'Falcon Vault price',
    layer: 'LY-03',
    unit: 'user',
    state: 'running',
    risk_tier: 'high',
    traffic_bp: 4_000,
    geos: ['EG', 'MA'],
    variants: [
      { id: 'A', control: true, weight_bp: 5_000, params: {} },
      {
        id: 'B',
        control: false,
        weight_bp: 5_000,
        params: { 'subscriptions.falcon_product': ALT },
      },
    ],
    ...over,
  };
}

const schemaIssues = (e: AbExperiment) => {
  const r = abSchema.safeParse({ experiments: [e] });
  return r.success ? '' : r.error.issues.map((i) => i.message).join(' | ');
};

const ids = (n: number) =>
  Array.from({ length: n }, (_, i) => `u${i.toString(16).padStart(24, '0')}`);

const tick = () => new Promise((r) => setTimeout(r, 5));

async function setup() {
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
  const ab = new AbService(config, { get: () => 'false' } as never);
  ab.onModuleInit();
  const put = async (key: string, payload: unknown) => {
    const draft = await config.createDraft(key as never, payload as never, {
      reason: 'test',
    });
    await config.activate(key as never, draft.version, { reason: 'test' });
  };
  const publish = (payload: AbConfig) => put('ab', payload);
  return { config, ab, put, publish };
}

const errorCode = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (err) {
    return (err as BadRequestException).getResponse() as {
      code?: string;
      message?: string;
    };
  }
  return null;
};

describe('BF16 · pure arms (ab-hooks.ts)', () => {
  it('EX-006: a shape moves RC between Day 1 and Day 4, never changes the 350 total', () => {
    const live = liveRcShape(DAILY_REWARD_DEFAULTS)!;
    expect(live).toEqual({ day1: 150, day4: 200 });
    expect(variantRcShape({ day1: 175, day4: 175 }, live)).toEqual({
      day1: 175,
      day4: 175,
    });
    expect(variantRcShape({ day1: 200, day4: 200 }, live)).toBeNull();
    expect(variantRcShape({ day1: 0, day4: 350 }, live)).toBeNull();
    expect(variantRcShape({ day1: 174.5, day4: 175.5 }, live)).toBeNull();
    expect(variantRcShape('175/175', live)).toBeNull();
    expect(variantRcShape({ day1: 175, day4: 175 }, null)).toBeNull();

    const b = applyRcShape(DAILY_REWARD_DEFAULTS, { day1: 175, day4: 175 });
    expect(b.days.day1.rc).toBe(175);
    expect(b.days.day4.rc).toBe(175);
    // Other days and the live config stay as they are.
    expect(b.days.day2).toEqual(DAILY_REWARD_DEFAULTS.days.day2);
    expect(DAILY_REWARD_DEFAULTS.days.day1.rc).toBe(150);
  });

  it('EX-006: no arm while Day 1 or Day 4 is not an RC day', () => {
    const cfg = {
      ...DAILY_REWARD_DEFAULTS,
      days: {
        ...DAILY_REWARD_DEFAULTS.days,
        day4: { ...DAILY_REWARD_DEFAULTS.days.day4, rc: 0 },
      },
    };
    expect(liveRcShape(cfg)).toBeNull();
  });

  it('EX-007: only the daily row changes (15/25/35); weekly stays', () => {
    const daily = variantMissionDaily({ easy: 15, medium: 25, hard: 35 })!;
    const t = withMissionDaily(ECONOMY_DEFAULTS.mission_rc_table, daily);
    expect(t.daily).toEqual({ easy: 15, medium: 25, hard: 35 });
    expect(t.weekly).toEqual(ECONOMY_DEFAULTS.mission_rc_table.weekly);
    expect(ECONOMY_DEFAULTS.mission_rc_table.daily.medium).toBe(20);
    expect(variantMissionDaily({ easy: 15, medium: 25 })).toBeNull();
    expect(variantMissionDaily({ easy: 15, medium: -1, hard: 35 })).toBeNull();
    expect(variantMissionDaily(null)).toBeNull();
  });

  it('EX-013: the Falcon Vault is sold as the main product or an enabled alt product', () => {
    expect(falconProductIds(SUBSCRIPTIONS_DEFAULTS)).toEqual(['falcon_vault']);
    expect(falconProductIds(withAlt())).toEqual(['falcon_vault', ALT]);
    expect(falconProductIds(withAlt(false))).toEqual(['falcon_vault']);
    expect(variantFalconProduct(ALT, withAlt())).toBe(ALT);
    expect(variantFalconProduct(ALT, SUBSCRIPTIONS_DEFAULTS)).toBeNull();
    expect(variantFalconProduct('royal_vault', withAlt())).toBeNull();
    const off = subscriptionsSchema.parse({
      ...withAlt(),
      products: withAlt().products.map((p) =>
        p.kind === 'falcon' ? { ...p, enabled: false } : p,
      ),
    });
    expect(falconProductIds(off)).toEqual([]);
  });

  it('install day and country code', () => {
    const dayKey = (d: Date) => new ClockService().dayKey(d);
    // Riyadh days: installed Sun 23:30 → Monday is D1, Wednesday D3.
    const installed = new Date('2027-01-03T20:30:00Z');
    expect(
      installDayAt(installed, new Date('2027-01-03T21:00:00Z'), dayKey),
    ).toBe(1);
    expect(
      installDayAt(installed, new Date('2027-01-05T21:00:00Z'), dayKey),
    ).toBe(3);
    expect(countryCodeOf(' eg ')).toBe('EG');
    expect(countryCodeOf('EGY')).toBeNull();
    expect(countryCodeOf(12)).toBeNull();
    expect(countryCodeOf(undefined)).toBeNull();
  });
});

describe('BF16 · subscriptions.alt_products (EX-013 second Play product)', () => {
  it('maps the alt product to the Falcon Vault with its own id and price', () => {
    const cfg = withAlt();
    const p = subscriptionProductById(cfg, ALT)!;
    expect(p.kind).toBe('falcon');
    expect(p.product_id).toBe(ALT);
    expect(p.usd).toBe(3.99);
    const main = cfg.products.find((x) => x.kind === 'falcon')!;
    expect(p.daily_rg).toBe(main.daily_rg);
    expect(p.instant_rg).toBe(main.instant_rg);
    expect(p.claims).toBe(main.claims);
    expect(subscriptionProductById(cfg, 'falcon_vault')).toEqual(main);
    expect(subscriptionProductById(cfg, 'nope')).toBeNull();
    // A disabled alt still records a purchase (the Captain paid).
    expect(subscriptionProductById(withAlt(false), ALT)?.kind).toBe('falcon');
  });

  it('defaults to none; ids are unique and need a main product of the kind', () => {
    expect(
      subscriptionsSchema.parse(SUBSCRIPTIONS_DEFAULTS).alt_products,
    ).toEqual([]);
    const dup = subscriptionsSchema.safeParse({
      ...SUBSCRIPTIONS_DEFAULTS,
      alt_products: [
        { kind: 'falcon', product_id: 'royal_vault', usd: 3.99, enabled: true },
      ],
    });
    expect(dup.success).toBe(false);
    const bad = subscriptionsSchema.safeParse({
      ...SUBSCRIPTIONS_DEFAULTS,
      alt_products: [
        { kind: 'royal', product_id: 'r2', usd: 9.99, enabled: true },
      ],
    });
    expect(bad.success).toBe(false);
  });
});

describe('BF16 · ab schema', () => {
  it('EX-006, EX-007 and EX-013 run once their hook param is set', () => {
    expect(schemaIssues(ex006())).toBe('');
    expect(schemaIssues(ex013())).toBe('');
    const ex007 = ex006({
      exp_id: 'EX-007',
      name: 'Daily mission RC premium',
      variants: [
        { id: 'A', control: true, weight_bp: 5_000, params: {} },
        {
          id: 'B',
          control: false,
          weight_bp: 5_000,
          params: {
            'economy.mission_rc_table.daily': {
              easy: 15,
              medium: 25,
              hard: 35,
            },
          },
        },
      ],
    });
    expect(schemaIssues({ ...ex007, state: 'approved' })).toBe('');
    // Maulik §83 #2: the mission claim pays RC from the table, so it runs.
    expect(schemaIssues(ex007)).toBe('');
  });

  it('a hooked test is a user-unit test in its layer and sets only its hook param', () => {
    expect(schemaIssues(ex006({ layer: 'LY-03' }))).toMatch(
      /EX-006 is a user-unit LY-02 test/,
    );
    expect(schemaIssues(ex006({ unit: 'room' }))).toMatch(/user-unit/);
    const extra = ex006();
    extra.variants[1].params['client.ftue_ladder'] = [7, 12, 18, 25];
    expect(schemaIssues(extra)).toMatch(
      /sets daily_reward.bonus_rc_shape only/,
    );
    // A draft may lack the value; review needs it.
    const empty = ex013({ state: 'draft' });
    empty.variants[1].params = {};
    expect(schemaIssues(empty)).toBe('');
    expect(schemaIssues({ ...empty, state: 'review' })).toMatch(
      /sets subscriptions.falcon_product only/,
    );
  });

  it('a hook param belongs to its test only', () => {
    const other: AbExperiment = {
      ...ex006(),
      exp_id: 'EX-019',
      name: 'other',
      layer: 'LY-04',
    };
    expect(schemaIssues(other)).toMatch(
      /daily_reward.bonus_rc_shape is read for EX-006 only/,
    );
  });

  it('param paths: only the hook param in daily_reward / economy / subscriptions', () => {
    expect(
      abParamError('daily_reward.bonus_rc_shape', { day1: 175, day4: 175 }),
    ).toBeNull();
    expect(
      abParamError('economy.mission_rc_table.daily', {
        easy: 15,
        medium: 25,
        hard: 35,
      }),
    ).toBeNull();
    expect(abParamError('subscriptions.falcon_product', ALT)).toBeNull();
    expect(abParamError('subscriptions.falcon_product', 'Bad Id!')).toMatch(
      /invalid subscriptions override/,
    );
    expect(abParamError('economy.base_pay_rc', 20)).toMatch(
      /cannot be targeted/,
    );
    expect(abParamError('subscriptions.products', [])).toMatch(
      /only subscriptions.falcon_product/,
    );
    expect(abParamError('daily_reward.days', {})).toMatch(/cannot be targeted/);
  });
});

describe('BF16 · AbService', () => {
  it('EX-013 assigns only Captains whose store country is in the fence', () => {
    const e = ex013();
    const ctx = { softLaunch: false };
    const pool = ids(3_000).filter((u) => !inGlobalHoldout(u));
    const u = pool.find((x) => assignUnit(e, x, { ...ctx, country: 'EG' }))!;
    expect(u).toBeDefined();
    expect(assignUnit(e, u, { ...ctx, country: 'MA' })).toEqual(
      assignUnit(e, u, { ...ctx, country: 'EG' }),
    );
    expect(assignUnit(e, u, { ...ctx, country: 'AE' })).toBeNull();
    expect(assignUnit(e, u, { ...ctx, country: null })).toBeNull();
    expect(assignUnit(e, u, ctx)).toBeNull();
  });

  it('a running EX-006 needs shapes that keep the live Day 1 + Day 4 total', async () => {
    const { publish } = await setup();
    await expect(publish({ experiments: [ex006()] })).resolves.toBeUndefined();
    const bad = ex006();
    bad.variants[1].params['daily_reward.bonus_rc_shape'] = {
      day1: 200,
      day4: 200,
    };
    expect(await errorCode(publish({ experiments: [bad] }))).toMatchObject({
      code: 'AB_HOOK_VALUE',
    });
    // Drafts are not checked against the live config.
    await expect(
      publish({ experiments: [{ ...bad, state: 'approved' }] }),
    ).resolves.toBeUndefined();
  });

  it('a running EX-013 needs its product in subscriptions.alt_products (enabled)', async () => {
    const { publish, put } = await setup();
    expect(await errorCode(publish({ experiments: [ex013()] }))).toMatchObject({
      code: 'AB_HOOK_VALUE',
    });
    await put('subscriptions', withAlt());
    await expect(publish({ experiments: [ex013()] })).resolves.toBeUndefined();
  });

  it('assignmentAt reads the registry live at the term start: no change mid-term', async () => {
    const { ab, publish } = await setup();
    const beforeAny = new Date(Date.now() - 60_000);
    await tick();
    await publish({ experiments: [ex006()] });
    await tick();
    const weekStart = new Date();
    await tick();
    await publish({ experiments: [ex006({ state: 'paused' })] });
    await tick();
    const now = new Date();

    const u = ids(3_000).find(
      (x) =>
        !inGlobalHoldout(x) &&
        assignUnit(ex006(), x, { softLaunch: false })?.variant === 'B',
    )!;
    // The week that started while the test ran keeps its arm after the pause.
    const a = await ab.assignmentAt(u, 'EX-006', weekStart, now);
    expect(a?.variant).toBe('B');
    expect(a?.params['daily_reward.bonus_rc_shape']).toEqual({
      day1: 175,
      day4: 175,
    });
    // A term starting now sees the pause: control, no exposure.
    expect(await ab.assignmentAt(u, 'EX-006', now, now)).toBeNull();
    // A term that started before the test existed never joins it.
    expect(await ab.assignmentAt(u, 'EX-006', beforeAny, now)).toBeNull();
    // Stable on repeat (cached past answer).
    expect(await ab.assignmentAt(u, 'EX-006', weekStart, now)).toEqual(a);
  });

  it('assignmentAt: holdout and room tests never get an arm', async () => {
    const { ab, publish } = await setup();
    await publish({ experiments: [ex006()] });
    const gh = ids(3_000).find((x) => inGlobalHoldout(x))!;
    const now = new Date();
    expect(await ab.assignmentAt(gh, 'EX-006', now, now)).toBeNull();
    expect(await ab.assignmentAt(gh, 'EX-999', now, now)).toBeNull();
  });
});

describe('BF16 · term boundaries (Maulik §83 #3)', () => {
  it('EX-006 = the Riyadh Mon–Sun week, EX-007 = the Riyadh day, others none', () => {
    // Wed 2027-01-06 01:30 Riyadh.
    const at = new Date('2027-01-05T22:30:00Z');
    expect(abTermStart('EX-006', at)).toEqual(new Date('2027-01-03T21:00:00Z'));
    expect(abNextTermStart('EX-006', at)).toEqual(
      new Date('2027-01-10T21:00:00Z'),
    );
    expect(abTermStart('EX-007', at)).toEqual(new Date('2027-01-05T21:00:00Z'));
    expect(abNextTermStart('EX-007', at)).toEqual(
      new Date('2027-01-06T21:00:00Z'),
    );
    // Sunday 23:59 Riyadh is still the same week; Monday 00:00 starts the next.
    expect(abTermStart('EX-006', new Date('2027-01-10T20:59:00Z'))).toEqual(
      new Date('2027-01-03T21:00:00Z'),
    );
    expect(abTermStart('EX-006', new Date('2027-01-10T21:00:00Z'))).toEqual(
      new Date('2027-01-10T21:00:00Z'),
    );
    expect(abTermStart('EX-013', at)).toBeNull();
    expect(abNextTermStart('EX-013', at)).toBeNull();
  });
});
