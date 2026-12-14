import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { ClockService } from '@/modules/clock/clock.service';
import { RemoteConfigService } from '@/modules/config/config.service';
import {
  fakeRedis,
  InMemoryConfigEntries,
  InMemoryConfigSnapshots,
} from '@/modules/config/testing/in-memory-config.repos';
import { UserRole } from '@/modules/user/schemas/user.schema';
import { MATCH_MODES } from '@/modules/match/types/match.types';
import {
  evaluateRankedBar,
  RANKED_MODES,
  type RankedModeStats,
} from './ranked-activation.logic';
import { RankedActivationService } from './ranked-activation.service';

const NOW = new Date('2027-05-01T09:00:00Z');
const GO_LIVE = new Date('2027-04-01T09:00:00Z'); // 30 days live
const stats = (over: Partial<RankedModeStats> = {}): RankedModeStats => ({
  goLiveAt: GO_LIVE,
  matches: 10_000,
  exploitMatches: 40, // 0.4 %
  meanS: 300,
  stdevS: 60, // 20 %
  ...over,
});

describe('BF34b NEW-2 ranked-activation bar (GMS #23, Ashish #1)', () => {
  it('met: 4 weeks live, exploit < 0.5 %, variation < 25 %', () => {
    const bar = evaluateRankedBar('royal_chase', stats(), NOW);
    expect(bar).toMatchObject({
      days_live: 30,
      weeks_live: 4.3,
      exploit_pct: 0.4,
      variation_pct: 20,
      checks: { live_or_volume: true, exploit: true, variation: true },
      met: true,
    });
  });

  it('50,000 matches meet the volume part before 4 weeks (whichever first)', () => {
    const early = { goLiveAt: new Date('2027-04-20T09:00:00Z') };
    expect(
      evaluateRankedBar(
        'dhc_mini',
        stats({ ...early, matches: 49_999, exploitMatches: 0 }),
        NOW,
      ).checks.live_or_volume,
    ).toBe(false);
    expect(
      evaluateRankedBar(
        'dhc_mini',
        stats({ ...early, matches: 50_000, exploitMatches: 0 }),
        NOW,
      ).checks.live_or_volume,
    ).toBe(true);
  });

  it('the limits are strict: exactly 0.5 % or 25 % is not met', () => {
    const bar = evaluateRankedBar(
      'royal_chase',
      stats({ matches: 1000, exploitMatches: 5, meanS: 200, stdevS: 50 }),
      NOW,
    );
    expect(bar.checks).toEqual({
      live_or_volume: true,
      exploit: false,
      variation: false,
    });
    expect(bar.met).toBe(false);
  });

  it('Maulik §103 #3: the ranked modes stay out of MATCH_MODES', () => {
    for (const mode of RANKED_MODES)
      expect(MATCH_MODES as readonly string[]).not.toContain(mode);
  });

  it('not live / no matches: nothing to measure, not met', () => {
    const bar = evaluateRankedBar(
      'royal_chase',
      {
        goLiveAt: null,
        matches: 0,
        exploitMatches: 0,
        meanS: null,
        stdevS: null,
      },
      NOW,
    );
    expect(bar).toMatchObject({
      go_live_at: null,
      exploit_pct: null,
      variation_pct: null,
      met: false,
    });
  });
});

/** Minimal Mongoose model fakes for the service. */
function fakeEvents() {
  const rows: Record<string, unknown>[] = [];
  const matches = (r: Record<string, unknown>, q: Record<string, unknown>) =>
    Object.entries(q).every(([k, v]) => r[k] === v);
  return {
    rows,
    exists: jest.fn(async (q: Record<string, unknown>) =>
      rows.some((r) => matches(r, q)) ? { _id: 1 } : null,
    ),
    create: jest.fn(async (doc: Record<string, unknown>) => {
      if (
        doc.kind === 'alert' &&
        rows.some((r) => r.kind === 'alert' && r.mode === doc.mode)
      )
        throw Object.assign(new Error('dup'), { code: 11000 });
      rows.push({ ...doc });
      return doc;
    }),
    updateOne: jest.fn(
      async (
        q: Record<string, unknown>,
        u: { $set: Record<string, unknown> },
      ) => {
        const row = rows.find((r) => matches(r, q));
        if (row) Object.assign(row, u.$set);
      },
    ),
    findOne: (q: Record<string, unknown>) => {
      const list = rows.filter((r) => matches(r, q));
      const chain = {
        sort: () => chain,
        lean: async () => list.at(-1) ?? null,
      };
      return chain;
    },
  };
}

async function setup(
  modeStats: {
    matches: number;
    exploit: number;
    mean: number;
    stdev: number;
  } | null,
) {
  const clock = new ClockService();
  jest.spyOn(clock, 'now').mockReturnValue(NOW);
  const redis = fakeRedis();
  const audits: unknown[] = [];
  const audit = { record: jest.fn(async (c: unknown) => audits.push(c)) };
  const config = new RemoteConfigService(
    new InMemoryConfigEntries() as never,
    new InMemoryConfigSnapshots() as never,
    redis.service as never,
    redis.client as never,
    audit as never,
    clock,
  );
  await config.onModuleInit();
  const matchModel = {
    aggregate: jest.fn(async () => (modeStats ? [modeStats] : [])),
  };
  const entryModel = {
    findOne: () => ({
      sort: () => ({ lean: async () => ({ activatedAt: GO_LIVE }) }),
    }),
  };
  const events = fakeEvents();
  const mailer = { send: jest.fn(async () => ({ result: 'logged' })) };
  const service = new RankedActivationService(
    config,
    clock,
    matchModel as never,
    entryModel as never,
    events as never,
    audit as never,
    mailer as never,
  );
  return { service, config, events, mailer, audits, matchModel };
}

const GOOD = { matches: 10_000, exploit: 10, mean: 300, stdev: 30 };
const LEAD = {
  actorId: '64b000000000000000000001',
  role: UserRole.LEAD,
  reason: 'Bar met',
};

describe('BF34b NEW-2 RankedActivationService', () => {
  it('overview: bar per mode, LEAD approves, no alert or approval yet', async () => {
    const { service } = await setup(GOOD);
    const view = await service.overview();
    expect(view.approver_role).toBe('LEAD');
    expect(view.modes.map((m) => m.mode)).toEqual(['royal_chase', 'dhc_mini']);
    expect(view.modes[0]).toMatchObject({
      ranked_enabled: false,
      live: false,
      bar: { matches: 10_000, exploit_pct: 0.1, variation_pct: 10, met: true },
      alert: null,
      last_approval: null,
    });
  });

  it('only LEAD activates: ADMIN is refused (BF61, Lobby Config #11)', async () => {
    const { service, config } = await setup(GOOD);
    const err = await service
      .activate('royal_chase', { ...LEAD, role: UserRole.ADMIN })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ForbiddenException);
    expect((err as ForbiddenException).getResponse()).toMatchObject({
      code: 'RANKED_NOT_APPROVER',
    });
    const lobby = await config.getActive('lobby', { fresh: true });
    expect(lobby.payload.modes.royal_chase.ranked_enabled).toBe(false);
  });

  it('activate refuses until the bar is met', async () => {
    const { service } = await setup({ ...GOOD, exploit: 100 });
    const err = await service
      .activate('royal_chase', LEAD)
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BadRequestException);
    expect((err as BadRequestException).getResponse()).toMatchObject({
      code: 'RANKED_BAR_NOT_MET',
    });
  });

  it('activate switches ranked on through Lobby Config and keeps the approval record', async () => {
    const { service, config, events, audits } = await setup(GOOD);
    const view = await service.activate('royal_chase', LEAD);
    const lobby = await config.getActive('lobby', { fresh: true });
    expect(lobby.payload.modes.royal_chase.ranked_enabled).toBe(true);
    expect(lobby.payload.modes.dhc_mini.ranked_enabled).toBe(false);
    const entry = await config.entry('lobby', lobby.version);
    expect(entry.approvedAt).toBeTruthy();

    expect(events.rows).toEqual([
      expect.objectContaining({
        mode: 'royal_chase',
        kind: 'approval',
        actorRole: 'LEAD',
        reason: 'Bar met',
        lobbyVersion: lobby.version,
        snapshot: expect.objectContaining({ met: true, matches: 10_000 }),
      }),
    ]);
    expect(view.last_approval).toMatchObject({
      approver_role: 'LEAD',
      lobby_version: lobby.version,
    });
    // The first change of the call carries the snapshot (it is the call's row).
    const targets = audits.map((a) => (a as { target: string }).target);
    const ranked = targets.indexOf('ranked_activation:royal_chase');
    expect(ranked).toBeLessThan(
      targets.findIndex((t) => t.startsWith('config:lobby@v')),
    );
    expect(audits[ranked]).toMatchObject({
      target: 'ranked_activation:royal_chase',
      after: {
        ranked_enabled: true,
        snapshot: expect.objectContaining({ met: true }),
      },
    });

    await expect(service.activate('royal_chase', LEAD)).rejects.toMatchObject({
      response: { code: 'RANKED_ALREADY_ON' },
    });
  });

  it('alert goes out once per mode when the bar is met (email to the LEAD)', async () => {
    const { service, mailer, events } = await setup(GOOD);
    await expect(service.alertWhenMet()).resolves.toEqual([
      'royal_chase',
      'dhc_mini',
    ]);
    expect(mailer.send).toHaveBeenCalledWith(
      expect.objectContaining({
        template: 'ranked_activation_ready',
        role: 'lead',
        vars: expect.objectContaining({
          mode_name: 'Royal Chase',
          matches: 10_000,
        }),
      }),
    );
    expect(events.rows.filter((r) => r.kind === 'alert')).toHaveLength(2);
    expect(events.rows[0].mailResult).toBe('logged');

    await expect(service.alertWhenMet()).resolves.toEqual([]);
    expect(mailer.send).toHaveBeenCalledTimes(2);
    expect((await service.overview()).modes[0].alert).toMatchObject({
      mail_result: 'logged',
    });
  });

  it('no alert while the bar is not met', async () => {
    const { service, mailer } = await setup(null);
    await expect(service.alertWhenMet()).resolves.toEqual([]);
    expect(mailer.send).not.toHaveBeenCalled();
  });
});
