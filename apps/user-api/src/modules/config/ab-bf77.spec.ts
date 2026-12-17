import { BadRequestException } from '@nestjs/common';
import { ClockService } from '@/modules/clock/clock.service';
import { AbService } from './ab.service';
import { RemoteConfigService } from './config.service';
import {
  AB_DROPPED_EXPS,
  AB_FTUE_LADDER_PARAM,
  AB_HOOKS,
  type AbConfig,
  type AbExperiment,
} from './keys/ab.schema';
import {
  fakeRedis,
  InMemoryConfigEntries,
  InMemoryConfigSnapshots,
} from './testing/in-memory-config.repos';

/**
 * BF77 (Maulik §142): EX-002 is dropped. A new one is refused; one already
 * stored must never break reading the `ab` registry (an invalid payload is
 * served as the empty default, so every other test would stop too).
 */
const SCHEME_PARAM = 'client.ftu03_default_scheme';

const exp = (
  exp_id: string,
  params: Record<string, unknown>,
  over: Partial<AbExperiment> = {},
): AbExperiment =>
  ({
    exp_id,
    name: exp_id,
    layer: 'LY-01',
    unit: 'user',
    state: 'draft',
    risk_tier: 'low',
    traffic_bp: 5_000,
    geos: null,
    switchback: null,
    queue_switchback: null,
    variants: [
      { id: 'A', control: true, weight_bp: 5_000, params: {} },
      { id: 'B', control: false, weight_bp: 5_000, params },
    ],
    ...over,
  }) as AbExperiment;

const ex002 = (over: Partial<AbExperiment> = {}) =>
  exp('EX-002', { [SCHEME_PARAM]: 'steering_wheel' }, over);
const ex001 = (over: Partial<AbExperiment> = {}) =>
  exp(
    'EX-001',
    { [AB_FTUE_LADDER_PARAM]: [7, 12, 18, 25] },
    { risk_tier: 'medium', ...over },
  );
/** A test in another layer, live next to the stored EX-002. */
const ex026 = exp(
  'EX-026',
  { 'store.souk_catalog_enabled': false },
  { layer: 'LY-03', state: 'running' },
);

/** A registry whose live `ab` version was stored before BF77 (no guards yet). */
async function setup(stored: AbConfig) {
  const redis = fakeRedis();
  const entries = new InMemoryConfigEntries();
  const config = new RemoteConfigService(
    entries as never,
    new InMemoryConfigSnapshots() as never,
    redis.service as never,
    redis.client as never,
    { record: jest.fn().mockResolvedValue(undefined) } as never,
    new ClockService(),
  );
  await config.onModuleInit();
  const row = await entries.insertDraft({
    key: 'ab',
    payload: stored,
    reason: 'pre-BF77 row',
  });
  await config.activate('ab', row.version, { reason: 'test' });
  const ab = new AbService(config, { get: () => 'false' } as never);
  ab.onModuleInit();
  const save = (...experiments: AbExperiment[]) =>
    config.createDraft('ab', { experiments }, { reason: 'test' });
  return { ab, config, save, version: row.version };
}

const refusal = async (p: Promise<unknown>) => {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(BadRequestException);
  return (err as BadRequestException).getResponse() as {
    code: string;
    message: string;
  };
};

describe('BF77 · EX-002 is dropped', () => {
  it('has no hook any more; EX-001 keeps its own', () => {
    expect(AB_DROPPED_EXPS.has('EX-002')).toBe(true);
    expect(AB_HOOKS['EX-002']).toBeUndefined();
    expect(Object.values(AB_HOOKS).flatMap((h) => h.params)).not.toContain(
      SCHEME_PARAM,
    );
    expect(AB_HOOKS['EX-001'].params).toEqual([AB_FTUE_LADDER_PARAM]);
  });

  it('a new EX-002 is refused in any state (draft save and validate)', async () => {
    const { config, save } = await setup({ experiments: [] });
    for (const state of ['draft', 'review', 'approved', 'running'] as const) {
      expect(await refusal(save(ex002({ state })))).toMatchObject({
        code: 'AB_TEST_DROPPED',
        message: expect.stringMatching(/EX-002 is dropped/) as string,
      });
      expect(
        (await refusal(config.check('ab', { experiments: [ex002({ state })] })))
          .code,
      ).toBe('AB_TEST_DROPPED');
    }
    await expect(save(ex001())).resolves.toBeDefined();
  });

  it('a stored draft version with EX-002 cannot go live', async () => {
    const { config } = await setup({ experiments: [] });
    const entries = (config as unknown as { entries: InMemoryConfigEntries })
      .entries;
    const row = await entries.insertDraft({
      key: 'ab',
      payload: { experiments: [ex002()] },
      reason: 'pre-BF77 draft',
    });
    expect(
      (await config.getVersion('ab', row.version)).payload.experiments,
    ).toHaveLength(1);
    expect((await refusal(config.activate('ab', row.version, {}))).code).toBe(
      'AB_TEST_DROPPED',
    );
  });

  it.each([
    'draft',
    'review',
    'approved',
    'running',
    'paused',
    'concluded',
    'rolled_out',
  ] as const)(
    'a stored %s EX-002 still reads, with the other tests next to it',
    async (state) => {
      const { ab, config, version } = await setup({
        experiments: [ex002({ state }), ex026],
      });
      const live = await config.getActive('ab', { fresh: true });
      // Not version 0 = the empty default of an invalid payload.
      expect(live.version).toBe(version);
      expect(live.payload.experiments.map((e) => [e.exp_id, e.state])).toEqual([
        ['EX-002', state],
        ['EX-026', 'running'],
      ]);
      expect(live.payload.experiments[0].variants[1].params).toEqual({
        [SCHEME_PARAM]: 'steering_wheel',
      });
      const arms = new Set<string>();
      for (let i = 0; i < 200; i++) {
        const a = await ab.experimentFor(`u${i}`, 'EX-026');
        if (a) arms.add(a.variant);
      }
      expect([...arms].sort()).toEqual(['A', 'B']);
    },
  );

  it('a stored EX-002 does not block saving other tests, and can be stopped or removed', async () => {
    const { save } = await setup({
      experiments: [ex002({ state: 'running' })],
    });
    const run = ex002({ state: 'running' });
    await expect(save(run, ex001())).resolves.toBeDefined();
    await expect(save(ex002({ state: 'paused' }))).resolves.toBeDefined();
    await expect(save(ex002({ state: 'concluded' }))).resolves.toBeDefined();
    await expect(save()).resolves.toBeDefined();
    expect((await refusal(save({ ...run, traffic_bp: 6_000 }))).code).toBe(
      'AB_TEST_DROPPED',
    );
  });

  it('a stored EX-002 cannot move on to review, approved, running or rolled_out', async () => {
    for (const [from, to] of [
      ['draft', 'review'],
      ['review', 'approved'],
      ['approved', 'running'],
      ['paused', 'running'],
      ['running', 'rolled_out'],
    ] as const) {
      const { save } = await setup({ experiments: [ex002({ state: from })] });
      expect((await refusal(save(ex002({ state: to })))).code).toBe(
        'AB_TEST_DROPPED',
      );
    }
  });

  it('EX-001 is accepted with the GDD arms: A = control (10/15/20/25), B 7/12/18/25', async () => {
    const { save } = await setup({ experiments: [] });
    await expect(save(ex001())).resolves.toMatchObject({
      payload: { experiments: [{ exp_id: 'EX-001', risk_tier: 'medium' }] },
    });
  });
});
