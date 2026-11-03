/**
 * MF10 · progression + account rule fixes (GDD 2026-11-03) against the
 * development Mongo + Redis (full app, guest accounts, real HTTP).
 * - SR1 Play Time (Mission Machine #1): seconds summed across matches; two
 *   1:30 matches = 3:00 on the mission board (count and target in seconds).
 * - ACH-002 Win in a row (Achievements #7): server settlement keeps the run
 *   on a draw, resets it on a loss and on a quit (a Duel quitter is settled
 *   as a loss, never a draw), and the value persists.
 * - Link / unlink limit (Authentication #15): 5 actions an hour per account,
 *   one shared limit, failed attempts count; the 6th → 429 LINK_RATE_LIMITED.
 * Guests, their mission progress and Redis keys are removed afterwards.
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=mf10-progression --testPathIgnorePatterns=prod-live-api
 */
// The harness (AppModule) loads first so module files load in app order.
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';
import request from 'supertest';
import { Types } from 'mongoose';
import { ThrottlerBehindProxyGuard } from '../src/common/guards/throttler-behind-proxy.guard';
import { MissionEvaluatorService } from '../src/modules/mission/mission-evaluator.service';
import { MissionService } from '../src/modules/mission/mission.service';
import { SeasonService } from '../src/modules/season/season.service';
import {
  MissionMode,
  MissionTaskType,
} from '../src/modules/mission/types/mission.type';
import { AchievementProgressService } from '../src/modules/achievement-progress/achievement-progress.service';
import { AchievementTaskKey } from '../src/modules/achievement/types/achievement.type';
import { planMatch } from '../src/modules/match-settle/settle-plan';
import { GameModeCode } from '../src/modules/gamemode/types/game-mode-code';
import { ParticipantExit } from '../src/modules/match/types/match.types';
import type { MatchRow } from '../src/modules/match/repositories/match.repository';
import type { ScoreResult } from '../src/modules/scoring/scoring.types';
import { AuthType } from '../src/modules/user-auth-provider/schemas/user-auth-provider.schema';
import { AuthLinkCode } from '../src/modules/auth/auth-link-codes';

/** Settle-call identity for a mission mode (Training is roomType 3). */
const SETTLE_AS: Record<
  MissionMode,
  { gameModeIdentity: string; roomType: number }
> = {
  [MissionMode.DRIFT_DUEL]: { gameModeIdentity: 'DriftDual', roomType: 0 },
  [MissionMode.ELIMINATION]: { gameModeIdentity: 'Eliminate', roomType: 0 },
  [MissionMode.DRIFT_CLUB]: { gameModeIdentity: 'FreeToPlay', roomType: 0 },
  [MissionMode.TRAINING]: { gameModeIdentity: 'DriftDual', roomType: 3 },
};

/** A two-human Drift Duel; `quitSlot` leaves at 1:00. */
function duelPlan(quitSlot: number | null, points: [number, number]) {
  const T0 = new Date('2026-11-03T10:00:00.000Z');
  const at = new Date(T0.getTime() + 60_000);
  const end = new Date(T0.getTime() + 120_000);
  const match = {
    mode: GameModeCode.DRIFT_DUEL,
    startedAt: T0,
    endsAt: end,
    durationS: 120,
    windows: [],
    participants: [0, 1].map((slot) => ({
      ticketId: `t${slot}`,
      slot,
      exit: slot === quitSlot ? ParticipantExit.QUIT : null,
      exitAt: slot === quitSlot ? at : null,
      lastSeenAt: slot === quitSlot ? at : end,
    })),
  } as unknown as MatchRow;
  const slots = points.map((p, slot) => ({
    slot,
    ticketId: `t${slot}`,
    voided: false,
    score: {
      stats: {
        drift_points: p,
        longest_drift_ms: 0,
        peak_drift_speed_dkmh: 0,
        best_single_drift: 0,
        drift_count: 0,
        drift_ms: 0,
        active_ms: 120_000,
      },
      drifts: [],
      windows: [],
    } as unknown as ScoreResult,
  }));
  return planMatch(match, slots, 50).participants.find((p) => p.slot === 0)!;
}

describe('MF10 progression + account rules (e2e)', () => {
  let h: E2eHarness;
  const guests: GuestSession[] = [];

  beforeAll(async () => {
    jest
      .spyOn(ThrottlerBehindProxyGuard.prototype, 'canActivate')
      .mockResolvedValue(true);
    h = await createE2eHarness();
  }, 120_000);

  afterAll(async () => {
    if (h) {
      const ids = guests.map((g) => new Types.ObjectId(g.mongoId));
      await h.connection
        .collection('mission-progress')
        .deleteMany({ userId: { $in: ids } })
        .catch(() => undefined);
      for (const g of guests) {
        await h.redis.del(`auth:link-rl:${g.mongoId}`).catch(() => undefined);
        await h.redis
          .delPattern(`missionProgress:*${g.mongoId}*`)
          .catch(() => undefined);
        await h.redis
          .del(`achievement-progress:userId:${g.mongoId}`)
          .catch(() => undefined);
      }
      await closeHarness(h);
    }
    jest.restoreAllMocks();
  }, 120_000);

  const guest = async (label: string) => {
    const g = await h.auth(label);
    guests.push(g);
    return g;
  };

  it('SR1: two 1:30 matches = 3:00 (count and target in seconds on the board)', async () => {
    const g = await guest('mf10-sr1');
    const season = await h.app.get(SeasonService).requireActiveSeason();

    const board = await request(h.server)
      .get('/missions/board')
      .set(h.authHeader(g.accessToken));
    expect(board.status).toBe(200);
    const rows = [
      ...(board.body?.data?.daily ?? []),
      ...(board.body?.data?.weekly ?? []),
    ] as { missionId: number; taskType: string; target: number }[];
    const sr1 = rows.find((r) => r.taskType === MissionTaskType.SR1);
    if (!sr1) {
      console.warn(
        '[mf10] no SR1 mission in the current window on this DB; SR1 e2e skipped',
      );
      return;
    }
    // Catalog targets are whole minutes; the board serves seconds.
    expect(sr1.target % 60).toBe(0);
    expect(sr1.target).toBeGreaterThan(180);

    const { data: catalog } = await h.app
      .get(MissionService)
      .findBySeasonId(season.seasonId);
    const def = catalog.find((m) => m.missionId === sr1.missionId)!;
    // The board target is the catalog minutes × 60.
    expect(sr1.target).toBe(def.target * 60);
    const settle = () =>
      h.app.get(MissionEvaluatorService).applyForSettledMatch({
        userId: g.mongoId,
        ...SETTLE_AS[def.mode],
        position: 2,
        dnfReason: 0,
        finishTimeSec: 90,
        driftScore: 0,
        topSpeed: 0,
        highestSingleDriftScore: 0,
        serverSettle: true,
        isDraw: false,
        isTop2: true,
        playSeconds: 90,
      });

    const first = await settle();
    const second = await settle();
    const change = (r: Awaited<ReturnType<typeof settle>>) =>
      r.changes.find((c) => c.mission_id === sr1.missionId);
    expect(change(first)).toMatchObject({ before: 0, after: 90 });
    expect(change(second)).toMatchObject({
      before: 90,
      after: 180,
      target: sr1.target,
      completed: false,
    });

    const after = await request(h.server)
      .get('/missions/board')
      .set(h.authHeader(g.accessToken));
    const row = [
      ...(after.body?.data?.daily ?? []),
      ...(after.body?.data?.weekly ?? []),
    ].find((r: { missionId: number }) => r.missionId === sr1.missionId);
    expect(row).toMatchObject({ taskType: 'SR1', count: 180 });
  }, 120_000);

  it('ACH-002: win +1, draw keeps, loss resets, quit resets; persisted', async () => {
    const g = await guest('mf10-ach002');
    const ach = h.app.get(AchievementProgressService);
    const duel = (p: ReturnType<typeof duelPlan>) =>
      ach.recordServerMatchDetailed(g.mongoId, {
        mode: 'drift_duel',
        won: p.outcome === 'win',
        draw: p.draw,
        position: p.rewardExit === 'completed' ? p.position : null,
      });
    const stored = async () =>
      (await ach.findByUserId(g.mongoId)).data?.tasks?.[
        AchievementTaskKey.WIN_IN_ROW
      ]?.value ?? 0;

    const win = duelPlan(null, [2_000, 100]);
    const draw = duelPlan(null, [1_000, 1_000]);
    const loss = duelPlan(null, [100, 2_000]);
    const quit = duelPlan(0, [9_000, 100]);
    expect([win.outcome, draw.outcome, loss.outcome, quit.outcome]).toEqual([
      'win',
      'draw',
      'loss',
      'loss',
    ]);
    expect(quit).toMatchObject({ draw: false, rewardExit: 'quit' });

    await duel(win);
    await duel(win);
    expect(await stored()).toBe(2);
    await duel(draw);
    expect(await stored()).toBe(2);
    await duel(loss);
    expect(await stored()).toBe(0);
    await duel(win);
    expect(await stored()).toBe(1);
    await duel(quit);
    expect(await stored()).toBe(0);
  }, 120_000);

  it('link / unlink: 5 an hour, shared, failures count; the 6th → 429 LINK_RATE_LIMITED', async () => {
    const g = await guest('mf10-link');
    const auth = h.authHeader(g.accessToken);
    // Failed attempts that never reach a provider (no outside calls).
    for (let i = 0; i < 3; i++) {
      const res = await request(h.server)
        .post('/auth/unlink/provider')
        .set(auth)
        .send({ authType: AuthType.GOOGLE });
      expect(res.body?.code).toBe(AuthLinkCode.PROVIDER_NOT_LINKED);
    }
    // Apple without its token: refused by the service after it counted.
    for (let i = 0; i < 2; i++) {
      const res = await request(h.server)
        .post('/auth/link/provider')
        .set(auth)
        .send({ authType: AuthType.APPLE });
      expect(res.status).toBe(400);
    }
    const sixth = await request(h.server)
      .post('/auth/link/provider')
      .set(auth)
      .send({ authType: AuthType.GOOGLE, auth_code: 'x' });
    expect(sixth.status).toBe(429);
    expect(sixth.body).toMatchObject({
      code: AuthLinkCode.LINK_RATE_LIMITED,
      message: 'Too many link or unlink actions. Try again later.',
    });
    expect(sixth.body.retry_after_s).toBeGreaterThan(0);
    // Unlink shares the limit.
    const unlink = await request(h.server)
      .post('/auth/unlink/provider')
      .set(auth)
      .send({ authType: AuthType.GOOGLE });
    expect(unlink.status).toBe(429);
    // Another account is not affected.
    const other = await guest('mf10-link-other');
    const ok = await request(h.server)
      .post('/auth/unlink/provider')
      .set(h.authHeader(other.accessToken))
      .send({ authType: AuthType.GOOGLE });
    expect(ok.body?.code).toBe(AuthLinkCode.PROVIDER_NOT_LINKED);
  }, 120_000);

  it('no email in the login response (Authentication #16)', () => {
    const g = guests[0];
    expect(JSON.stringify(g.raw).toLowerCase()).not.toContain('email');
  });
});
