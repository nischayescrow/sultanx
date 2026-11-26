import { Types } from 'mongoose';
import { AnalyticsExposureService } from '@/modules/analytics/analytics-exposure.service';
import {
  type AbAssignment,
  abBuckets,
  assignUnit,
} from '@/modules/config/ab.service';
import {
  AB_BUCKETS,
  AB_HOLDOUT_VARIANT,
  type AbConfig,
  type AbExperiment,
} from '@/modules/config/keys/ab.schema';
import { campaignBody } from './dto/notif-admin.schemas';
import {
  CAMPAIGN_EXPERIMENTS,
  campaignArmOf,
  campaignExperimentError,
  controlVariantOf,
} from './notif-experiments';
import { abArm } from './notif-policy';
import { NotifSchedulerService, copyOf } from './notif-scheduler.service';
import type { SendRequest, SendResult } from './notif-send.service';
import {
  type CampaignCopy,
  CampaignStatus,
} from './schemas/notif-campaign.schema';
import { SendOutcome, SuppressReason } from './types/notif.types';

const exp = (over: Partial<AbExperiment> = {}): AbExperiment => ({
  exp_id: 'EX-034',
  name: 'Drop push copy',
  layer: 'LY-05',
  unit: 'user',
  state: 'running',
  risk_tier: 'low',
  traffic_bp: AB_BUCKETS,
  variants: [
    { id: 'A', control: true, weight_bp: 5_000, params: {} },
    { id: 'B', control: false, weight_bp: 5_000, params: {} },
  ],
  ...over,
});
const registry = (...e: AbExperiment[]): AbConfig => ({ experiments: e });

describe('BF14 campaign tests (AB #19: EX-034 NT-010, EX-035 NT-023)', () => {
  it('only EX-034 / EX-035 ride a campaign, each on its own NT', () => {
    expect(CAMPAIGN_EXPERIMENTS).toEqual({
      'EX-034': 'NT-010',
      'EX-035': 'NT-023',
    });
    const ab = registry(exp(), exp({ exp_id: 'EX-035' }));
    expect(campaignExperimentError(ab, 'EX-034', 'NT-010', ['A', 'B'])).toBe(
      null,
    );
    expect(campaignExperimentError(ab, 'EX-035', 'NT-023', ['B', 'A'])).toBe(
      null,
    );
    expect(
      campaignExperimentError(ab, 'EX-031', 'NT-001', ['A', 'B']),
    ).toMatch(/not a campaign test/);
    expect(
      campaignExperimentError(ab, 'EX-036', 'NT-010', ['A', 'B']),
    ).toMatch(/not a campaign test/);
    expect(
      campaignExperimentError(ab, 'EX-034', 'NT-023', ['A', 'B']),
    ).toMatch(/tests NT-010, not NT-023/);
  });

  it('the test must be in the registry, user-unit LY-05, with the copy variants', () => {
    expect(
      campaignExperimentError(registry(), 'EX-034', 'NT-010', ['A', 'B']),
    ).toMatch(/not in the experiment registry/);
    expect(
      campaignExperimentError(
        registry(exp({ layer: 'LY-04' })),
        'EX-034',
        'NT-010',
        ['A', 'B'],
      ),
    ).toMatch(/LY-05/);
    expect(
      campaignExperimentError(
        registry(
          exp({
            variants: [
              { id: 'A', control: true, weight_bp: 5_000, params: {} },
              { id: 'C', control: false, weight_bp: 5_000, params: {} },
            ],
          }),
        ),
        'EX-034',
        'NT-010',
        ['A', 'B'],
      ),
    ).toMatch(/must match the campaign copy variants/);
  });

  it('arm per Captain: in the test → arm; GH → holdout; else the control copy', () => {
    const a: AbAssignment = { variant: 'B', params: {}, paused: false };
    expect(campaignArmOf(a, false, 'A')).toEqual({ kind: 'arm', variant: 'B' });
    expect(campaignArmOf(null, true, 'A')).toEqual({
      kind: 'holdout',
      variant: AB_HOLDOUT_VARIANT,
    });
    expect(campaignArmOf(null, false, 'A')).toEqual({
      kind: 'control',
      variant: 'A',
    });
    expect(controlVariantOf(exp())).toBe('A');
    expect(controlVariantOf(undefined)).toBe(null);
  });

  it('the LY-05 arm is hash(user_id + "ly05_" + exp_id), sticky, and a ramp-up keeps it', () => {
    const user = '64b0000000000000000000c1';
    const [, pick] = abBuckets(`${user}ly05_EX-034`);
    const want = pick < 5_000 ? 'B' : 'A';
    const flipped = exp({
      variants: [
        { id: 'B', control: false, weight_bp: 5_000, params: {} },
        { id: 'A', control: true, weight_bp: 5_000, params: {} },
      ],
    });
    const ctx = { softLaunch: false };
    expect(assignUnit(flipped, user, ctx)?.variant).toBe(want);
    // Same answer every call (no state), and at a lower ramp when in it.
    expect(assignUnit(flipped, user, ctx)?.variant).toBe(want);
    const [inTest] = abBuckets(`${user}ly05_EX-034`);
    const ramp = assignUnit(
      { ...flipped, traffic_bp: inTest + 1 },
      user,
      ctx,
    );
    expect(ramp?.variant).toBe(want);
    // The campaign's own split hash is a different, campaign-keyed one.
    expect(typeof abArm(user, 'c1', 50)).toBe('string');
  });

  it('copyOf: the arm copy, else the first copy', () => {
    const copies = [copy('A'), copy('B')];
    expect(copyOf(copies, 'B').variant).toBe('B');
    expect(copyOf(copies, 'C').variant).toBe('A');
  });
});

describe('BF14 campaign body: exp_id', () => {
  const base = {
    name: 'Drop',
    nt: 'NT-010',
    variants: ['A', 'B'],
    segment_id: 'SG-01',
    schedule: { mode: 'once', local_time: false, at: '2026-12-03T16:00:00Z' },
  };

  it('exp_id replaces split_percent and needs the two variants of a push', () => {
    expect(campaignBody.safeParse({ ...base, exp_id: 'EX-034' }).success).toBe(
      true,
    );
    expect(
      campaignBody.safeParse({ ...base, exp_id: 'EX-034', split_percent: 50 })
        .success,
    ).toBe(false);
    expect(
      campaignBody.safeParse({ ...base, exp_id: 'EX-034', variants: ['A'] })
        .success,
    ).toBe(false);
    expect(
      campaignBody.safeParse({
        ...base,
        exp_id: 'EX-034',
        channel: 'inbox',
        notice: { en: 'x' },
      }).success,
    ).toBe(false);
    expect(campaignBody.safeParse({ ...base, exp_id: 'X-1' }).success).toBe(
      false,
    );
  });

  it('without exp_id the split rule is unchanged', () => {
    const plain = campaignBody.safeParse({ ...base, split_percent: 30 });
    expect(plain.success && plain.data.exp_id).toBe(null);
    expect(campaignBody.safeParse(base).success).toBe(false);
    expect(
      campaignBody.safeParse({ ...base, variants: ['A'] }).success,
    ).toBe(true);
  });
});

function copy(variant: string): CampaignCopy {
  return {
    variant,
    template_en: null,
    template_ar: null,
    title_en: `{drop_name} ${variant}`,
    body_en: `body ${variant}`,
    cta_en: 'See',
    title_ar: null,
    body_ar: null,
    cta_ar: null,
    image_url: null,
  };
}

const U = {
  armA: '64b0000000000000000000a1',
  armB: '64b0000000000000000000b1',
  armBcapped: '64b0000000000000000000b2',
  gh: '64b0000000000000000000d1',
  ghOptedOut: '64b0000000000000000000d2',
  outside: '64b0000000000000000000e1',
};

describe('BF14 campaign run with exp_id (scheduler)', () => {
  const now = new Date('2026-12-03T17:00:00Z');

  function setup(opts: {
    expId?: string | null;
    splitPercent?: number | null;
    ab?: AbConfig | 'throw';
    noAb?: boolean;
    /** Kanak's service with an unreadable registry: null / false for all. */
    abDown?: boolean;
    exposures?: { exposeOnce: jest.Mock };
  }) {
    const row = {
      _id: new Types.ObjectId('64b0000000000000000000aa'),
      name: 'Drop',
      nt: 'NT-010',
      channel: 'push',
      copies: [copy('A'), copy('B')],
      splitPercent: opts.splitPercent ?? null,
      expId: opts.expId ?? null,
      holdoutPercent: 5,
      vars: { drop_name: 'Falcon Night', rc_item_count: '3' },
      notice: null,
      deeplink: null,
      segmentId: 'SG-01',
      schedule: {
        mode: 'once',
        local_time: false,
        at: '2026-12-03T16:59:00Z',
        day: null,
        slot: null,
        repeat: null,
        weekday: null,
        until: null,
      },
      status: CampaignStatus.SCHEDULED,
      nextRunAt: new Date('2026-12-03T16:59:00Z'),
      approvals: [],
      approvalsNeeded: 1,
      counters: {},
    };
    const running = { ...row, status: CampaignStatus.RUNNING };
    const users = Object.values(U);
    const campaigns = {
      due: jest.fn().mockResolvedValue([row]),
      update: jest.fn().mockResolvedValue(running),
      findById: jest.fn().mockResolvedValue(running),
      incCounters: jest.fn(),
    };
    const marks = {
      claim: jest.fn().mockResolvedValue(true),
      release: jest.fn(),
    };
    const sources = {
      newPlayers: jest
        .fn()
        .mockResolvedValueOnce(users)
        .mockResolvedValue([]),
    };
    const tokens = {
      findByUsers: jest.fn((ids: string[]) =>
        Promise.resolve(ids.map((u) => ({ userId: u, token: `t-${u}` }))),
      ),
    };
    const profiles = {
      findByUsers: jest.fn().mockResolvedValue([
        {
          userId: U.ghOptedOut,
          pushEnabled: true,
          categories: { liveops: false },
        },
        { userId: U.gh, pushEnabled: true, categories: { liveops: true } },
      ]),
    };
    const send = {
      sendMany: jest.fn((reqs: SendRequest[]) =>
        Promise.resolve(
          reqs.map((r): SendResult => {
            if (r.holdoutPercent === 100)
              return {
                userId: r.userId,
                sendId: null,
                outcome: SendOutcome.SUPPRESSED,
                reason: SuppressReason.HOLDOUT,
              };
            if (r.userId === U.armBcapped)
              return {
                userId: r.userId,
                sendId: null,
                outcome: SendOutcome.SUPPRESSED,
                reason: SuppressReason.CAP,
              };
            return {
              userId: r.userId,
              sendId: `s-${r.userId}`,
              outcome: SendOutcome.SENT,
              reason: null,
            };
          }),
        ),
      ),
    };
    const abCfg = opts.ab ?? registry(exp());
    const config = {
      get: jest.fn((k: string) =>
        k === 'ab'
          ? abCfg === 'throw'
            ? Promise.reject(new Error('down'))
            : Promise.resolve(abCfg)
          : Promise.resolve({}),
      ),
      onChange: jest.fn(),
    };
    const arms: Record<string, string> = {
      [U.armA]: 'A',
      [U.armB]: 'B',
      [U.armBcapped]: 'B',
    };
    const ab = {
      experimentFor: jest.fn((u: string) =>
        Promise.resolve(
          !opts.abDown && arms[u]
            ? { variant: arms[u], params: {}, paused: false }
            : null,
        ),
      ),
      holdoutFor: jest.fn((u: string) =>
        Promise.resolve(!opts.abDown && (u === U.gh || u === U.ghOptedOut)),
      ),
    };
    const exposures = opts.exposures ?? {
      exposeOnce: jest.fn().mockResolvedValue(true),
    };
    const service = new NotifSchedulerService(
      {} as never,
      send as never,
      {} as never,
      campaigns as never,
      marks as never,
      sources as never,
      profiles as never,
      tokens as never,
      config as never,
      { now: () => now } as never,
      {} as never,
      (opts.noAb ? undefined : ab) as never,
      exposures as never,
    );
    const sent = () =>
      new Map(
        (send.sendMany.mock.calls.flatMap((c) => c[0]) as SendRequest[]).map(
          (r) => [r.userId, r],
        ),
      );
    return { service, send, ab, exposures, sent, campaigns };
  }

  it('each Captain gets the copy of their LY-05 arm; send_log.variant = the arm', async () => {
    const { service, sent } = setup({ expId: 'EX-034' });
    await service.runCampaigns();
    const req = sent();
    expect(req.get(U.armA)?.variant).toBe('A');
    expect(req.get(U.armA)?.copy?.en.body).toBe('body A');
    expect(req.get(U.armB)?.variant).toBe('B');
    expect(req.get(U.armB)?.copy?.en.body).toBe('body B');
    expect(req.get(U.armB)?.holdoutPercent).toBe(5);
    // Outside the test (ramp): the control copy, no holdout override.
    expect(req.get(U.outside)?.variant).toBe('A');
    expect(req.get(U.outside)?.holdoutPercent).toBe(5);
  });

  it('holdout (GH): nothing sent, exposed as `holdout` at the same point; opted out → not exposed', async () => {
    const { service, sent, exposures } = setup({ expId: 'EX-034' });
    await service.runCampaigns();
    const gh = sent().get(U.gh)!;
    expect(gh.variant).toBe(AB_HOLDOUT_VARIANT);
    expect(gh.holdoutPercent).toBe(100); // the send path suppresses it
    expect(exposures.exposeOnce).toHaveBeenCalledWith(
      U.gh,
      'EX-034',
      AB_HOLDOUT_VARIANT,
    );
    expect(exposures.exposeOnce).not.toHaveBeenCalledWith(
      U.ghOptedOut,
      expect.anything(),
      expect.anything(),
    );
  });

  it('exposure = the first send in the test campaign: arms on SENT only, never control', async () => {
    const { service, exposures } = setup({ expId: 'EX-034' });
    await service.runCampaigns();
    const calls = exposures.exposeOnce.mock.calls;
    expect(calls).toEqual(
      expect.arrayContaining([
        [U.armA, 'EX-034', 'A'],
        [U.armB, 'EX-034', 'B'],
      ]),
    );
    const who = calls.map((c: unknown[]) => c[0]);
    expect(who).not.toContain(U.armBcapped); // suppressed by the cap: no send
    expect(who).not.toContain(U.outside); // not in the test
    expect(calls).toHaveLength(3); // A, B, holdout
  });

  it('one exposure per Captain per test across runs (Kanak exposure service)', async () => {
    const seen = new Set<string>();
    const repo = {
      addExposure: jest.fn((u: string, e: { expId: string }) => {
        const k = `${u}:${e.expId}`;
        if (seen.has(k)) return Promise.resolve(false);
        seen.add(k);
        return Promise.resolve(true);
      }),
    };
    const analytics = { emit: jest.fn() };
    const real = new AnalyticsExposureService(
      repo as never,
      { forget: jest.fn() } as never,
      analytics as never,
      { now: () => now } as never,
    );
    const exposures = {
      exposeOnce: jest.fn((u: string, x: string, v: string) =>
        real.exposeOnce(u, x, v),
      ),
    };
    const first = setup({ expId: 'EX-034', exposures });
    await first.service.runCampaigns();
    const second = setup({ expId: 'EX-034', exposures });
    await second.service.runCampaigns();
    expect(exposures.exposeOnce).toHaveBeenCalledTimes(6);
    expect(analytics.emit).toHaveBeenCalledTimes(3);
    expect(analytics.emit).toHaveBeenCalledWith({
      name: 'experiment_exposure',
      userId: U.armB,
      params: { exp_id: 'EX-034', variant: 'B', exposure_n: 1 },
    });
  });

  it('no exp_id: today\'s campaign split, no A/B lookup, no exposure', async () => {
    const { service, sent, ab, exposures } = setup({ splitPercent: 50 });
    await service.runCampaigns();
    const req = sent();
    for (const u of Object.values(U)) {
      const arm = abArm(u, '64b0000000000000000000aa', 50);
      expect(req.get(u)?.variant).toBe(arm);
      expect(req.get(u)?.holdoutPercent).toBe(5);
    }
    expect(ab.experimentFor).not.toHaveBeenCalled();
    expect(exposures.exposeOnce).not.toHaveBeenCalled();
  });

  it('no A/B service or unreadable registry: control copy for all, no exposure', async () => {
    for (const opts of [
      { expId: 'EX-034', noAb: true },
      { expId: 'EX-034', abDown: true, ab: 'throw' as const },
    ]) {
      const { service, sent, exposures } = setup(opts);
      await service.runCampaigns();
      for (const r of sent().values()) {
        expect(r.variant).toBe('A');
        expect(r.holdoutPercent).toBe(5);
      }
      expect(exposures.exposeOnce).not.toHaveBeenCalled();
    }
  });

  it('the control copy follows the registry control id (B control → B copy outside the test)', async () => {
    const { service, sent } = setup({
      expId: 'EX-034',
      ab: registry(
        exp({
          variants: [
            { id: 'A', control: false, weight_bp: 5_000, params: {} },
            { id: 'B', control: true, weight_bp: 5_000, params: {} },
          ],
        }),
      ),
    });
    await service.runCampaigns();
    expect(sent().get(U.outside)?.variant).toBe('B');
  });
});
