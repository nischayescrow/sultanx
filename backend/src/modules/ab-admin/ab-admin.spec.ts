import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { ClockService } from '../clock/clock.service';
import { RemoteConfigService } from '../config/config.service';
import type { AbConfig, AbExperiment } from '../config/keys/ab.schema';
import { CALENDAR_WINDOWS_LAUNCH_2027 } from '../config/keys/calendar-windows.schema';
import { SEASON_CALENDAR_DEFAULTS } from '../config/keys/season-calendar.schema';
import {
  fakeRedis,
  InMemoryConfigEntries,
  InMemoryConfigSnapshots,
} from '../config/testing/in-memory-config.repos';
import { UserRole } from '../user/schemas/user.schema';
import { AB_AUTOSTOP_DEFAULTS } from './ab-admin.defaults';
import type { AbAdminRepository } from './ab-admin.repository';
import {
  approvalGap,
  collisions,
  specGaps,
  type AbSpecLike,
} from './ab-admin.rules';
import { AbAdminService, type AbStaff } from './ab-admin.service';
import type { SpecBody } from './dto/ab-admin.dto';

/** M26 (Maulik §65 M2): A/B governance collections and `ab` state rules. */
const LEAD: AbStaff = {
  actorId: '64b000000000000000000006',
  role: UserRole.LEAD,
};
const ADMIN: AbStaff = {
  actorId: '64b000000000000000000001',
  role: UserRole.ADMIN,
};
const OPS: AbStaff = {
  actorId: '64b000000000000000000002',
  role: UserRole.LIVE_OPS,
};

const exp = (over: Partial<AbExperiment> = {}): AbExperiment => ({
  exp_id: 'EX-003',
  name: 'Lobby banner copy',
  layer: 'LY-01',
  unit: 'user',
  state: 'draft',
  risk_tier: 'medium',
  traffic_bp: 1_000,
  geos: null,
  variants: [
    { id: 'A', control: true, weight_bp: 5_000, params: {} },
    { id: 'B', control: false, weight_bp: 5_000, params: {} },
  ],
  ...over,
});
const ab = (...experiments: AbExperiment[]): AbConfig => ({ experiments });

const spec = (over: Partial<AbSpecLike> = {}): AbSpecLike => ({
  hypothesis: { if: 'If x', then: 'then y', because: 'because z' },
  primaryMetricId: 'MT-01',
  decisionRule: 'Ship if lift > 0 with CI above 0',
  plannedStart: new Date('2027-01-01T00:00:00.000Z'),
  plannedEnd: new Date('2027-01-10T00:00:00.000Z'),
  approvals: [],
  ...over,
});

describe('ab-admin rules', () => {
  it('spec gaps: hypothesis, primary metric, decision rule, planned dates', () => {
    expect(specGaps(spec())).toEqual([]);
    expect(specGaps(null)).toHaveLength(1);
    expect(
      specGaps(
        spec({
          hypothesis: { if: 'x', then: '', because: 'z' },
          primaryMetricId: null,
          decisionRule: ' ',
          plannedEnd: null,
        }),
      ),
    ).toEqual([
      'hypothesis (if / then / because)',
      'primary metric',
      'decision rule',
      'planned start and end',
    ]);
  });

  it('approvers per tier: Low 1, Medium 2 people, High a LEAD; a rejection blocks', () => {
    const ok = (by: string, role = 'LEAD') => ({
      by,
      role,
      decision: 'approve' as const,
    });
    expect(approvalGap(exp({ risk_tier: 'low' }), spec())).toMatch(/Low/);
    expect(
      approvalGap(exp({ risk_tier: 'low' }), spec({ approvals: [ok('a')] })),
    ).toBeNull();
    expect(approvalGap(exp(), spec({ approvals: [ok('a')] }))).toMatch(
      /Medium needs 2/,
    );
    // The same reviewer twice counts once.
    expect(approvalGap(exp(), spec({ approvals: [ok('a'), ok('a')] }))).toMatch(
      /Medium/,
    );
    expect(
      approvalGap(exp(), spec({ approvals: [ok('a'), ok('b', 'ADMIN')] })),
    ).toBeNull();
    expect(
      approvalGap(
        exp({ risk_tier: 'high' }),
        spec({ approvals: [ok('a', 'DESIGN')] }),
      ),
    ).toMatch(/LEAD/);
    expect(
      approvalGap(
        exp({ risk_tier: 'low' }),
        spec({
          approvals: [ok('a'), { by: 'b', role: 'LEAD', decision: 'reject' }],
        }),
      ),
    ).toMatch(/rejected/);
    expect(approvalGap(exp({ risk_tier: null }), spec())).toMatch(/risk tier/);
  });

  it('collisions: layer, drop calendar, season reset (warn); freeze (block)', () => {
    const seasons = SEASON_CALENDAR_DEFAULTS.seasons;
    const cal = CALENDAR_WINDOWS_LAUNCH_2027;
    const plans = new Map([
      [
        'EX-004',
        {
          start: new Date('2027-01-05T00:00:00.000Z'),
          end: new Date('2027-01-15T00:00:00.000Z'),
        },
      ],
      [
        'EX-011',
        {
          start: new Date('2027-01-04T00:00:00.000Z'),
          end: new Date('2027-02-28T00:00:00.000Z'),
        },
      ],
    ]);
    const reg = ab(
      exp(),
      exp({ exp_id: 'EX-004' }),
      exp({ exp_id: 'EX-011', layer: 'LY-03', unit: 'room' }),
    );
    const kinds = (e: AbExperiment, s: AbSpecLike | null) =>
      collisions(e, s, reg, plans, cal, seasons).map(
        (c) => `${c.kind}:${c.severity}`,
      );
    expect(kinds(exp(), spec())).toEqual(['layer:warn']);
    expect(
      kinds(
        exp({ exp_id: 'EX-012', layer: 'LY-03' }),
        spec({ plannedEnd: new Date('2027-02-05T00:00:00.000Z') }),
      ),
    ).toEqual(['drop_calendar:warn', 'season:warn']); // §75.3: started before the GCC month
    expect(
      kinds(
        exp({ exp_id: 'EX-012', layer: 'LY-03' }),
        spec({
          plannedStart: new Date('2027-02-02T00:00:00.000Z'),
          plannedEnd: new Date('2027-02-06T00:00:00.000Z'),
        }),
      ),
    ).toEqual(['drop_calendar:warn', 'freeze:block']); // a Medium start inside the GCC month
    expect(kinds(exp(), spec({ plannedStart: null }))).toEqual([
      'freeze:block',
    ]);
  });
});

/** In-memory stand-in for the four collections. */
function fakeRepo() {
  const specs = new Map<string, Record<string, unknown>>();
  const decisions = new Map<string, Record<string, unknown>>();
  const notes = new Map<
    string,
    Array<{ id: string; name: string; notes: string }>
  >();
  const rules = AB_AUTOSTOP_DEFAULTS.map((r, order) => ({ ...r, order }));
  const blank = (expId: string) => ({
    expId,
    hypothesis: { if: '', then: '', because: '' },
    system: '',
    primaryMetricId: null,
    guardrailIds: [],
    decisionRule: '',
    exposureEvent: null,
    owner: null,
    plannedStart: null,
    plannedEnd: null,
    sampleSize: null,
    approvals: [] as unknown[],
    autostopArmed: true,
  });
  const repo = {
    spec: (id: string) => Promise.resolve(specs.get(id) ?? null),
    allSpecs: () => Promise.resolve([...specs.values()]),
    saveSpec: (
      id: string,
      fields: Record<string, unknown>,
      _by: unknown,
      clear: boolean,
    ) => {
      const row = { ...(specs.get(id) ?? blank(id)), ...fields };
      if (clear) row.approvals = [];
      specs.set(id, row);
      return Promise.resolve(row);
    },
    addApproval: (id: string, a: { by: Types.ObjectId }) => {
      const row = specs.get(id)!;
      row.approvals = [
        ...(row.approvals as Array<{ by: Types.ObjectId }>).filter(
          (x) => !x.by.equals(a.by),
        ),
        a,
      ];
      return Promise.resolve(row);
    },
    variantNotes: (id?: string) =>
      Promise.resolve(
        [...notes.entries()]
          .filter(([k]) => !id || k === id)
          .flatMap(([k, list]) =>
            list.map((n) => ({ expId: k, variantId: n.id, ...n })),
          ),
      ),
    saveVariantNotes: (
      id: string,
      list: Array<{ id: string; name: string; notes: string }>,
    ) => {
      notes.set(id, list);
      return Promise.resolve();
    },
    decision: (id: string) => Promise.resolve(decisions.get(id) ?? null),
    allDecisions: () => Promise.resolve([...decisions.values()]),
    insertDecision: (row: { expId: string }) => {
      decisions.set(row.expId, row);
      return Promise.resolve(row);
    },
    autostopRules: () => Promise.resolve(rules),
    updateAutostopRule: (
      ruleId: string,
      fields: { threshold: string; action: string },
    ) => {
      const r = rules.find((x) => x.ruleId === ruleId);
      if (r) Object.assign(r, fields);
      return Promise.resolve(r ?? null);
    },
  };
  return repo as unknown as AbAdminRepository;
}

async function setup(now = new Date('2026-12-25T09:00:00.000Z')) {
  const clock = new ClockService();
  jest.spyOn(clock, 'now').mockImplementation(() => now);
  const redis = fakeRedis();
  const config = new RemoteConfigService(
    new InMemoryConfigEntries() as never,
    new InMemoryConfigSnapshots() as never,
    redis.service as never,
    redis.client as never,
    { record: jest.fn().mockResolvedValue(undefined) } as never,
    clock,
  );
  await config.onModuleInit();
  const service = new AbAdminService(config, fakeRepo());
  service.onModuleInit();
  /** Writes `ab` the way the T35 API does (draft → activate). */
  const write = async (payload: AbConfig) => {
    const d = await config.createDraft('ab', payload, { reason: 'test' });
    await config.activate('ab', d.version, { reason: 'test' });
  };
  return { service, config, write };
}

const body = (over: Partial<SpecBody> = {}): SpecBody => ({
  hypothesis: { if: 'If x', then: 'then y', because: 'because z' },
  system: 'Lobby',
  primary_metric_id: 'MT-01',
  guardrail_ids: ['MT-17'],
  decision_rule: 'Ship if lift > 0',
  exposure_event: 'EV-039',
  owner: 'Product',
  planned_start: '2027-01-01T00:00:00.000Z',
  planned_end: '2027-01-10T00:00:00.000Z',
  sample_size: 20_000,
  variants: [
    { id: 'A', name: 'Current banner', notes: '' },
    { id: 'B', name: 'New copy', notes: '' },
  ],
  ...over,
});

const reject = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e as Error & { getResponse(): { code?: string; message?: string } };
  }
  throw new Error('expected a rejection');
};

describe('AbAdminService (M26 §65 M2)', () => {
  it('review → approved → running → concluded follows spec, approvers and the decision log', async () => {
    const { service, config, write } = await setup();
    await write(ab(exp()));

    // → review needs the spec.
    const noSpec = await reject(write(ab(exp({ state: 'review' }))));
    expect(noSpec).toBeInstanceOf(BadRequestException);
    expect(noSpec.getResponse().code).toBe('AB_SPEC_INCOMPLETE');

    const saved = await service.saveSpec('EX-003', body(), LEAD);
    expect(saved).toMatchObject({
      spec_gaps: [],
      variants: [{ id: 'A', name: 'Current banner' }, { id: 'B' }],
    });
    await write(ab(exp({ state: 'review' })));

    // Medium: 2 approvers before → approved.
    await service.review(
      'EX-003',
      { decision: 'approve', comment: 'ok' },
      LEAD,
    );
    const early = await reject(write(ab(exp({ state: 'approved' }))));
    expect(early.getResponse().code).toBe('AB_APPROVALS_MISSING');
    await service.review('EX-003', { decision: 'approve', comment: '' }, ADMIN);
    await write(ab(exp({ state: 'approved' })));

    // The spec is fixed after approval.
    expect(
      (await reject(service.saveSpec('EX-003', body(), LEAD))).getResponse()
        .code,
    ).toBe('AB_SPEC_LOCKED');

    await write(ab(exp({ state: 'running' })));
    const noLog = await reject(write(ab(exp({ state: 'concluded' }))));
    expect(noLog.getResponse().code).toBe('AB_DECISION_REQUIRED');
    await service.decide(
      'EX-003',
      {
        decision: 'ship',
        results_summary: 'exposures only; metrics need BigQuery',
        guardrails_ok: true,
        rationale: 'test',
        learnings: '',
        follow_up_exp_id: null,
      },
      LEAD,
    );
    await write(ab(exp({ state: 'concluded' })));
    expect((await config.get('ab')).experiments[0].state).toBe('concluded');
    expect(
      (
        await reject(
          service.decide(
            'EX-003',
            {
              decision: 'kill',
              results_summary: 'x',
              guardrails_ok: true,
              rationale: 'x',
              learnings: '',
              follow_up_exp_id: null,
            },
            LEAD,
          ),
        )
      ).getResponse().code,
    ).toBe('AB_DECISION_EXISTS');
  });

  it('running needs approved first', async () => {
    const { write } = await setup();
    await write(ab(exp()));
    expect(
      (await reject(write(ab(exp({ state: 'running' }))))).getResponse().code,
    ).toBe('AB_NOT_APPROVED');
  });

  it('review is refused when the planned run hits a freeze window', async () => {
    const { service, config, write } = await setup();
    // The launch calendar, activated in admin (BF19 §75.8: seeded as a draft).
    const cal = await config.createDraft(
      'calendar_windows',
      CALENDAR_WINDOWS_LAUNCH_2027,
      { reason: 'test' },
    );
    await config.activate('calendar_windows', cal.version, { reason: 'test' });
    await write(ab(exp()));
    await service.saveSpec(
      'EX-003',
      body({
        planned_start: '2027-02-05T00:00:00.000Z',
        planned_end: '2027-02-20T00:00:00.000Z',
      }),
      LEAD,
    );
    const e = await reject(write(ab(exp({ state: 'review' }))));
    expect(e.getResponse()).toMatchObject({ code: 'AB_COLLISION' });
    expect(e.getResponse().message).toMatch(/GCC launch month/);
  });

  it('roles come from ab_roles; verdicts only in review', async () => {
    const { service, write } = await setup();
    const denied = await reject(service.saveSpec('EX-003', body(), OPS));
    expect(denied).toBeInstanceOf(ForbiddenException);
    expect(denied.getResponse().code).toBe('AB_ROLE_DENIED');
    await write(ab(exp()));
    await service.saveSpec('EX-003', body(), LEAD);
    expect(
      await reject(
        service.review('EX-003', { decision: 'approve', comment: '' }, LEAD),
      ),
    ).toBeInstanceOf(ConflictException);
  });

  it('auto-stop: High is always armed; Low can be disarmed; thresholds edit', async () => {
    const { service, write } = await setup();
    await write(
      ab(
        exp({ risk_tier: 'high' }),
        exp({ exp_id: 'EX-004', risk_tier: 'low', layer: 'LY-04' }),
      ),
    );
    expect(
      (await reject(service.arm('EX-003', false, LEAD))).getResponse().code,
    ).toBe('AB_AUTOSTOP_ALWAYS_ARMED');
    await expect(service.arm('EX-004', false, LEAD)).resolves.toMatchObject({
      autostop_armed: false,
    });
    const rules = await service.autostopRules();
    expect(rules).toHaveLength(10);
    await expect(
      service.updateAutostopRule(
        'srm',
        { threshold: 'chi-sq p < 0.001', action: 'Auto-pause' },
        LEAD,
      ),
    ).resolves.toMatchObject({ rule_id: 'srm', action: 'Auto-pause' });
  });
});

describe('AbAdminService · takes_effect_at (BF16, Maulik §83 #3)', () => {
  const NOW = new Date('2027-01-05T22:30:00Z'); // Wed 01:30 Riyadh
  const exp = (exp_id: string, state: string) =>
    ({ exp_id, state }) as unknown as AbExperiment;
  function make(thenState: string | null, fail = false) {
    const ab = {
      registryAt: jest.fn(async () => {
        if (fail) throw new Error('down');
        return {
          experiments: thenState
            ? [exp('EX-006', thenState), exp('EX-007', thenState)]
            : [],
        };
      }),
    };
    const svc = new AbAdminService(
      { registerGuard: jest.fn() } as never,
      fakeRepo(),
      ab as never,
    );
    const at = (e: AbExperiment) =>
      (
        svc as unknown as {
          takesEffectAt(e: AbExperiment): Promise<string | null>;
        }
      ).takesEffectAt(e);
    return { ab, at };
  }
  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    jest.setSystemTime(NOW);
  });
  afterEach(() => jest.useRealTimers());

  it('paused or stopped mid-term: Captains in an arm get control at the next term start', async () => {
    const { ab, at } = make('running');
    expect(await at(exp('EX-007', 'paused'))).toBe('2027-01-06T21:00:00.000Z');
    expect(await at(exp('EX-006', 'concluded'))).toBe(
      '2027-01-10T21:00:00.000Z',
    );
    // The registry read is the one active at the current term start.
    expect(ab.registryAt).toHaveBeenCalledWith(
      new Date('2027-01-05T21:00:00Z'),
      NOW,
    );
  });

  it('null when still running, already paused at the term start, not a term test, or the read fails', async () => {
    expect(await make('running').at(exp('EX-007', 'running'))).toBeNull();
    expect(await make('paused').at(exp('EX-007', 'paused'))).toBeNull();
    expect(await make('running').at(exp('EX-013', 'paused'))).toBeNull();
    expect(await make('running', true).at(exp('EX-007', 'paused'))).toBeNull();
  });
});
