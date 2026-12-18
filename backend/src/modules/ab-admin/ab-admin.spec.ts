import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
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
  approvalProgress,
  collisions,
  nextShipPct,
  soakEndsAt,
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
const DESIGN: AbStaff = {
  actorId: '64b000000000000000000003',
  role: UserRole.DESIGN,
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
      /Medium needs the Design approval too/,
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

  it('BF34a #15 GDD Governance: Low 1 (Lead or Design), Medium Lead + Design, High Design review then LEAD; ADMIN fills the Design slot only (BF68 item 16)', () => {
    const t = (min: number) => new Date(Date.UTC(2027, 0, 1, 9, min));
    const v = (by: string, role: string, at?: Date, decision = 'approve') => ({
      by,
      role,
      decision: decision as 'approve' | 'reject',
      at,
    });
    const gap = (
      tier: 'low' | 'medium' | 'high',
      ...a: ReturnType<typeof v>[]
    ) => approvalGap(exp({ risk_tier: tier }), spec({ approvals: a }));
    // Low: one approval from LEAD, DESIGN or ADMIN; other roles do not count.
    expect(gap('low', v('a', 'DESIGN'))).toBeNull();
    expect(gap('low', v('a', 'LEAD'))).toBeNull();
    expect(gap('low', v('a', 'ADMIN'))).toBeNull();
    expect(gap('low', v('a', 'LIVE_OPS'))).toMatch(/Low needs 1 approval/);
    // Medium: a Lead and a Design approval from two people.
    expect(gap('medium', v('a', 'DESIGN'))).toMatch(/Lead approval too/);
    expect(gap('medium', v('a', 'DESIGN'), v('b', 'DESIGN'))).toMatch(
      /Lead approval too/,
    );
    expect(gap('medium', v('a', 'LEAD'), v('b', 'DESIGN'))).toBeNull();
    // BF68 item 16: ADMIN is a Design-slot reviewer, never the LEAD approval.
    expect(gap('medium', v('a', 'ADMIN'), v('b', 'DESIGN'))).toMatch(
      /Lead approval too/,
    );
    expect(gap('medium', v('a', 'ADMIN'), v('b', 'LEAD'))).toBeNull();
    expect(gap('medium', v('a', 'ADMIN'))).toMatch(/Lead approval too/);
    // High: Design reviews first, then LEAD (Bilkesh) approves.
    expect(gap('high', v('a', 'LEAD', t(0)))).toMatch(/Design review first/);
    expect(
      gap('high', v('a', 'DESIGN', t(0)), v('b', 'LEAD', t(5))),
    ).toBeNull();
    expect(gap('high', v('b', 'LEAD', t(0)), v('a', 'DESIGN', t(5)))).toMatch(
      /LEAD approval came first/,
    );
    expect(gap('high', v('a', 'ADMIN', t(0)), v('b', 'LEAD', t(5)))).toBeNull();
    // two ADMINs are Design twice: the LEAD approval is still missing
    expect(gap('high', v('a', 'ADMIN', t(0)), v('b', 'ADMIN', t(5)))).toMatch(
      /LEAD\) approval after the Design review/,
    );
    expect(gap('high', v('a', 'DESIGN', t(0)), v('b', 'ADMIN', t(5)))).toMatch(
      /LEAD\) approval after the Design review/,
    );
    // Low stays possible with one ADMIN approval
    expect(gap('low', v('a', 'ADMIN'))).toBeNull();
    // Rows without a time (stored before BF34a) are not ordered.
    expect(gap('high', v('b', 'LEAD'), v('a', 'DESIGN'))).toBeNull();
    // "N of M" on the queue card.
    expect(
      approvalProgress(
        exp({ risk_tier: 'high' }),
        spec({ approvals: [v('a', 'DESIGN', t(0)), v('c', 'LIVE_OPS')] }),
      ),
    ).toEqual({ count: 1, needed: 2 });
    expect(approvalProgress(exp({ risk_tier: null }), spec())).toEqual({
      count: 0,
      needed: null,
    });
  });

  it('BF34a #15 ship ramp: High 1, 10, 50, 100; Medium 10, 50, 100; Low 100; 24 h soak', () => {
    const walk = (tier: 'low' | 'medium' | 'high') => {
      const out: number[] = [];
      let pct: number | null = null;
      while (pct !== 100) {
        pct = nextShipPct(tier, pct);
        out.push(pct);
      }
      return out;
    };
    expect(walk('high')).toEqual([1, 10, 50, 100]);
    expect(walk('medium')).toEqual([10, 50, 100]);
    expect(walk('low')).toEqual([100]);
    const at = new Date('2027-03-01T10:00:00.000Z');
    expect(soakEndsAt('high', at)?.toISOString()).toBe(
      '2027-03-02T10:00:00.000Z',
    );
    expect(soakEndsAt('medium', at)?.toISOString()).toBe(
      '2027-03-02T10:00:00.000Z',
    );
    expect(soakEndsAt('low', at)).toBeNull();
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
      by: unknown,
      clear: boolean,
    ) => {
      const row = {
        ...(specs.get(id) ?? blank(id)),
        ...fields,
        updatedBy: by,
      };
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
    markSubmitted: (
      id: string,
      by: Types.ObjectId | null,
      at: Date,
      version: number,
    ) => {
      const row = specs.get(id);
      if (row && row.submittedOpen !== true) {
        Object.assign(row, {
          submittedBy: by,
          submittedAt: at,
          submittedVersion: version,
          submittedOpen: true,
        });
      }
      return Promise.resolve();
    },
    closeSubmission: (id: string) => {
      const row = specs.get(id);
      if (row?.submittedOpen === true) row.submittedOpen = false;
      return Promise.resolve();
    },
    saveRollout: (
      id: string,
      expected: { stepPct: number; status: string } | null,
      rollout: Record<string, unknown>,
    ) => {
      const row = specs.get(id);
      const cur = (row?.rollout ?? null) as {
        stepPct: number;
        status: string;
      } | null;
      const same = expected
        ? cur?.stepPct === expected.stepPct && cur?.status === expected.status
        : !cur;
      if (!row || !same) return Promise.resolve(null);
      row.rollout = rollout;
      return Promise.resolve(row);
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
  const write = async (payload: AbConfig, by?: AbStaff) => {
    const actor = { actorId: by?.actorId ?? undefined, reason: 'test' };
    const d = await config.createDraft('ab', payload, actor);
    await config.activate('ab', d.version, actor);
    // The `ab` change listener (submitter) runs after the activation.
    for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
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

    // BF61 (Lobby Config #11): the login that wrote the spec can't approve it.
    const own = await reject(
      service.review('EX-003', { decision: 'approve', comment: '' }, LEAD),
    );
    expect(own.getResponse().code).toBe('AB_SELF_APPROVAL');
    await service.saveSpec('EX-003', body(), OPS);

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

  it('a test that is only in a draft of ab: list and detail still return its spec, gaps and variant names', async () => {
    const { service, write } = await setup();
    // EX-003 is live; EX-009 exists only as a spec + variant names (its `ab` draft is not live).
    await write(ab(exp()));
    await service.saveSpec(
      'EX-009',
      body({
        decision_rule: '',
        variants: [
          { id: 'A', name: 'Control copy', notes: 'today' },
          { id: 'B', name: 'Short copy', notes: '' },
        ],
      }),
      DESIGN,
    );

    const list = await service.list();
    expect(list.experiments.map((e) => e.exp_id)).toEqual(['EX-003']);
    expect(list.unregistered_specs).toHaveLength(1);
    expect(list.unregistered_specs[0]).toMatchObject({
      exp_id: 'EX-009',
      registered: false,
      spec: { system: 'Lobby', primary_metric_id: 'MT-01' },
      variants: [
        { id: 'A', name: 'Control copy', notes: 'today' },
        { id: 'B', name: 'Short copy', notes: '' },
      ],
    });
    expect(list.unregistered_specs[0].spec_gaps).toEqual(['decision rule']);

    const one = await service.detail('EX-009');
    expect(one).toMatchObject({
      exp_id: 'EX-009',
      registered: false,
      collisions: [],
      variants: [{ id: 'A', name: 'Control copy' }, { id: 'B' }],
    });
    expect(
      (one as { spec: { hypothesis: { if: string } } }).spec.hypothesis.if,
    ).toBe('If x');
    // Once the test is in the registry it moves to `experiments`.
    await write(ab(exp(), exp({ exp_id: 'EX-009', name: 'Short copy test' })));
    const after = await service.list();
    expect(after.unregistered_specs).toEqual([]);
    expect(after.experiments.map((e) => e.exp_id)).toContain('EX-009');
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

  it('roles come from ab_roles (BF34a #15: drafts by LIVE_OPS + DESIGN); verdicts only in review', async () => {
    const { service, write } = await setup();
    const denied = await reject(service.saveSpec('EX-003', body(), LEAD));
    expect(denied).toBeInstanceOf(ForbiddenException);
    expect(denied.getResponse().code).toBe('AB_ROLE_DENIED');
    expect(denied.getResponse().message).toMatch(/LEAD cannot create/);
    await service.saveSpec('EX-003', body(), OPS);
    await service.saveSpec('EX-004', body(), DESIGN);
    await write(ab(exp()));
    await service.saveSpec('EX-003', body(), LEAD);
    expect(
      (
        await reject(
          service.review('EX-003', { decision: 'approve', comment: '' }, OPS),
        )
      ).getResponse().code,
    ).toBe('AB_ROLE_DENIED');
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
        ADMIN,
      ),
    ).resolves.toMatchObject({ rule_id: 'srm', action: 'Auto-pause' });
  });

  it('NEW-12: only ADMIN edits the auto-stop limits, each edit audited', async () => {
    const audit = { record: jest.fn(async () => undefined) };
    const service = new AbAdminService(
      { registerGuard: jest.fn(), onChange: jest.fn() } as never,
      fakeRepo(),
      undefined,
      audit as never,
    );
    const edit = { threshold: '< 99.0%', action: 'Auto-stop' };
    for (const who of [
      LEAD,
      { ...LEAD, role: UserRole.LIVE_OPS },
      { ...LEAD, role: UserRole.DESIGN },
    ]) {
      expect(
        (
          await reject(service.updateAutostopRule('crash_free', edit, who))
        ).getResponse(),
      ).toMatchObject({ code: 'AB_AUTOSTOP_ADMIN_ONLY' });
    }
    expect(audit.record).not.toHaveBeenCalled();
    await expect(
      service.updateAutostopRule('crash_free', edit, ADMIN, 'Wave 1 limit'),
    ).resolves.toMatchObject({ rule_id: 'crash_free', threshold: '< 99.0%' });
    expect(audit.record).toHaveBeenCalledWith(
      {
        target: 'ab_autostop_rule:crash_free',
        before: {
          threshold: '< 99.3% or −0.3 pt vs control',
          action: 'Auto-stop',
        },
        after: edit,
        reason: 'Wave 1 limit',
      },
      { actorId: ADMIN.actorId },
    );
    await expect(
      service.updateAutostopRule('nope', edit, ADMIN),
    ).rejects.toBeInstanceOf(NotFoundException);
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

describe('AbAdminService · BF34a #15 submitter, approvals N of M, Rollout Control', () => {
  const ok = { decision: 'approve' as const, comment: 'ok' };
  const ship = {
    decision: 'ship' as const,
    results_summary: 'B wins',
    guardrails_ok: true,
    rationale: 'test',
    learnings: '',
    follow_up_exp_id: null,
  };
  const ONLY_DATE = {
    doNotFake: [
      'hrtime',
      'nextTick',
      'performance',
      'queueMicrotask',
      'requestAnimationFrame',
      'cancelAnimationFrame',
      'requestIdleCallback',
      'cancelIdleCallback',
      'setImmediate',
      'clearImmediate',
      'setInterval',
      'clearInterval',
      'setTimeout',
      'clearTimeout',
    ] as const,
  };
  afterEach(() => jest.useRealTimers());

  /** Draft → review → approved (per tier) → running → concluded with a "ship" decision. */
  async function concluded(
    s: Awaited<ReturnType<typeof setup>>,
    e: AbExperiment,
  ) {
    const at = (state: AbExperiment['state']) => ab({ ...e, state });
    await s.write(at('draft'));
    await s.service.saveSpec(e.exp_id, body(), OPS);
    await s.write(at('review'), OPS);
    await s.service.review(e.exp_id, ok, DESIGN);
    if (e.risk_tier !== 'low') await s.service.review(e.exp_id, ok, LEAD);
    await s.write(at('approved'));
    await s.write(at('running'));
    await s.service.decide(e.exp_id, ship, LEAD);
    await s.write(at('concluded'));
  }

  it('review records the submitter and time; the queue shows N of M; back to draft opens a new round', async () => {
    const s = await setup();
    await s.write(ab(exp()));
    await s.service.saveSpec('EX-003', body(), OPS);
    await s.write(ab(exp({ state: 'review' })), OPS);
    let d = await s.service.detail('EX-003');
    expect(d.spec).toMatchObject({
      submitted_by: OPS.actorId,
      submitted_at: '2026-12-25T09:00:00.000Z',
      rollout: null,
    });
    expect(d).toMatchObject({ approvals_count: 0, approvals_needed: 2 });
    await s.service.review('EX-003', ok, DESIGN);
    d = await s.service.detail('EX-003');
    expect(d).toMatchObject({ approvals_count: 1, approvals_needed: 2 });
    expect(d).toMatchObject({
      approval_gap: expect.stringMatching(/Lead approval too/),
    });
    // Another `ab` change while still in review keeps the round.
    await s.write(
      ab(exp({ state: 'review' }), exp({ exp_id: 'EX-004', layer: 'LY-04' })),
      ADMIN,
    );
    expect((await s.service.detail('EX-003')).spec?.submitted_by).toBe(
      OPS.actorId,
    );
    // Back to draft, then a new submission by DESIGN.
    await s.write(ab(exp()), OPS);
    await s.service.saveSpec('EX-003', body(), DESIGN);
    await s.write(ab(exp({ state: 'review' })), DESIGN);
    expect((await s.service.detail('EX-003')).spec?.submitted_by).toBe(
      DESIGN.actorId,
    );
    const list = await s.service.list();
    expect(list.experiments[0]).toMatchObject({
      exp_id: 'EX-003',
      approvals_count: 0,
      approvals_needed: 2,
      spec: { submitted_by: DESIGN.actorId },
    });
  });

  it('EX-017 High: 1, 10, 50, 100 % with a 24 h soak, halt / resume, then a club_car_grab draft', async () => {
    jest.useFakeTimers(ONLY_DATE);
    jest.setSystemTime(new Date('2027-03-01T10:00:00.000Z'));
    const s = await setup();
    const e = exp({
      exp_id: 'EX-017',
      name: 'Car Grab cadence',
      layer: 'LY-06',
      unit: 'room',
      risk_tier: 'high',
      variants: [
        { id: 'A', control: true, weight_bp: 5_000, params: {} },
        {
          id: 'B',
          control: false,
          weight_bp: 5_000,
          params: { 'club_car_grab.grab_slot_frequency': 3 },
        },
      ],
    });
    await concluded(s, e);
    const step = (
      action: 'promote' | 'halt' | 'resume',
      winner?: string,
      who: AbStaff = LEAD,
    ) =>
      s.service.rollout(
        'EX-017',
        { action, winner_variant_id: winner, comment: action },
        who,
      );
    const code = async (p: Promise<unknown>) =>
      (await reject(p)).getResponse().code;

    expect(await code(step('promote', 'B', OPS))).toBe('AB_ROLE_DENIED');
    expect(await code(step('promote'))).toBe('AB_WINNER_INVALID');
    expect(await code(step('promote', 'A'))).toBe('AB_WINNER_INVALID');
    expect(await code(step('halt'))).toBe('AB_ROLLOUT_NOT_RAMPING');

    let d = await step('promote', 'B');
    expect(d.spec?.rollout).toMatchObject({
      status: 'ramping',
      winner_variant_id: 'B',
      step_pct: 1,
      graduation: null,
    });
    expect(await code(step('promote'))).toBe('AB_ROLLOUT_SOAK');
    await step('halt');
    expect(await code(step('promote'))).toBe('AB_ROLLOUT_HALTED');
    jest.setSystemTime(new Date('2027-03-02T09:00:00.000Z'));
    d = await step('resume');
    expect(d.spec?.rollout).toMatchObject({ status: 'ramping', step_pct: 1 });
    // The soak restarts at the resume.
    jest.setSystemTime(new Date('2027-03-02T12:00:00.000Z'));
    expect(await code(step('promote'))).toBe('AB_ROLLOUT_SOAK');
    jest.setSystemTime(new Date('2027-03-03T09:00:00.000Z'));
    expect((await step('promote')).spec?.rollout?.step_pct).toBe(10);
    jest.setSystemTime(new Date('2027-03-04T09:00:00.000Z'));
    expect(
      (await step('promote', undefined, ADMIN)).spec?.rollout?.step_pct,
    ).toBe(50);
    jest.setSystemTime(new Date('2027-03-05T09:00:00.000Z'));
    d = await step('promote');
    const r = d.spec!.rollout!;
    expect(r).toMatchObject({
      status: 'graduated',
      step_pct: 100,
      graduation: {
        key: 'club_car_grab',
        param: 'club_car_grab.grab_slot_frequency',
        value: 3,
      },
    });
    expect(r.history.map((h) => `${h.action}:${h.pct}:${h.role}`)).toEqual([
      'promote:1:LEAD',
      'halt:1:LEAD',
      'resume:1:LEAD',
      'promote:10:LEAD',
      'promote:50:ADMIN',
      'promote:100:LEAD',
    ]);
    // Graduation is a config draft; the live value changes only through the
    // config flow (approval, audit).
    const draft = await s.config.entry('club_car_grab', r.graduation!.version);
    expect(draft.status).toBe('draft');
    expect(draft.payload).toMatchObject({ grab_slot_frequency: 3 });
    expect((await s.config.get('club_car_grab')).grab_slot_frequency).toBe(4);
    expect(await code(step('promote'))).toBe('AB_ROLLOUT_DONE');
  });

  it('Low ships straight to 100 % with no graduation target; needs concluded + a "ship" decision', async () => {
    const s = await setup();
    const e = exp({ risk_tier: 'low' });
    await s.write(ab(e));
    const early = await reject(
      s.service.rollout(
        'EX-003',
        { action: 'promote', winner_variant_id: 'B', comment: '' },
        LEAD,
      ),
    );
    expect(early.getResponse().code).toBe('AB_NOT_CONCLUDED');
    await concluded(s, e);
    const d = await s.service.rollout(
      'EX-003',
      { action: 'promote', winner_variant_id: 'B', comment: 'ship' },
      LEAD,
    );
    expect(d.spec?.rollout).toMatchObject({
      status: 'graduated',
      step_pct: 100,
      graduation: null,
    });
  });
});
