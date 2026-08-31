/**
 * Match player data settle flow — scoreBoard, lobby players merge, achievements wiring.
 *
 * Run: npm run test:e2e:match-settle
 * Requires backend/.env with MongoDB + Redis.
 */
import request from 'supertest';
import { Types } from 'mongoose';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';
import { RankedMode } from '../src/modules/rank-config/types/rank-xp.types';

function sumScoreBoardXp(sb: Record<string, number>): number {
  return (
    (sb.drift_score_xp ?? 0) +
    (sb.longest_drift_xp ?? 0) +
    (sb.peak_speed_xp ?? 0) +
    (sb.play_time_xp ?? 0) +
    (sb.match_result_xp ?? 0) +
    (sb.win_streak_xp ?? 0) +
    (sb.first_match_of_day_xp ?? 0) +
    (sb.challenges_xp ?? 0)
  );
}

async function resolveModeId(
  h: E2eHarness,
  identity: string,
): Promise<string | undefined> {
  const doc = await h.connection
    .collection('gameModes')
    .findOne({ identity }, { projection: { _id: 1 } });
  return doc?._id ? String(doc._id) : undefined;
}

async function resolveModeIdWithScoreConfig(
  h: E2eHarness,
  identities: string[],
): Promise<string | undefined> {
  for (const identity of identities) {
    const id = await resolveModeId(h, identity);
    if (!id) continue;
    const cfg = await h.connection.collection('scoreConfigs').findOne({
      gameMode: new Types.ObjectId(id),
    });
    if (cfg) return id;
  }
  return undefined;
}
async function createAndSettle(
  h: E2eHarness,
  session: GuestSession,
  gameModeId: string,
  payload: Record<string, unknown>,
) {
  const roomId = h.cleanup.makeRoomId(
    `mps-settle-${Math.random().toString(36).slice(2, 10)}`,
  );
  const create = await request(h.server)
    .post('/match-history/create')
    .set(h.authHeader(session.accessToken))
    .send({
      room_id: roomId,
      game_mode: gameModeId,
      started_at: new Date().toISOString(),
      room_type: 0,
      isPrivateRoom: false,
    });

  expect([200, 201]).toContain(create.status);
  const matchId = create.body?.match_id ? String(create.body.match_id) : undefined;
  expect(matchId).toBeDefined();
  if (matchId) h.cleanup.trackMatch(matchId);

  const settle = await request(h.server)
    .patch('/match-player-data/update')
    .set(h.authHeader(session.accessToken))
    .send({ match_id: matchId, ...payload });

  return { matchId, create, settle };
}

describe('MatchPlayerData settle flow (e2e)', () => {
  let h: E2eHarness;
  let primary: GuestSession;
  let ranked: GuestSession;

  let freeToPlayModeId: string | undefined;
  let eliminateModeId: string | undefined;
  let driftDualModeId: string | undefined;

  beforeAll(async () => {
    h = await createE2eHarness();
    primary = await h.auth('mps-settle-primary');
    ranked = await h.auth('mps-settle-ranked');

    freeToPlayModeId = await resolveModeId(h, 'FreeToPlay');
    eliminateModeId = await resolveModeId(h, 'Eliminate');
    driftDualModeId = await resolveModeId(h, RankedMode.DRIFT_DUEL);
  }, 120000);

  afterAll(async () => {
    await closeHarness(h);
  }, 120000);

  describe('PATCH /match-player-data/update — scoreBoard calculation', () => {
    it('FreeToPlay settle returns valid scoreBoard XP breakdown', async () => {
      if (!freeToPlayModeId) {
        // eslint-disable-next-line no-console
        console.warn('[match-settle e2e] FreeToPlay mode not seeded — skipped');
        return;
      }

      const { settle } = await createAndSettle(h, primary, freeToPlayModeId, {
        position: 1,
        finish_time: 120,
        drift_score: 1856,
        peak_drift_speed: 84,
        longest_drift_time: 5.2,
        dnf_reason: 0,
      });

      expect(settle.status).toBe(200);
      expect(settle.body?.message).toBe('Match settled successfully');

      const sb = settle.body?.scoreBoard;
      expect(sb).toBeDefined();
      expect(sb.drift_score).toBe(1856);
      expect(sb.peak_speed).toBe(84);
      expect(sb.longest_drift_sec).toBe(5.2);
      // FreeToPlay score config has enablePlayTime=false in seed
      expect(sb.play_time_sec).toBeGreaterThanOrEqual(0);
      expect(typeof sb.total_xp).toBe('number');
      expect(typeof sb.coins).toBe('number');
      expect(sb.total_xp).toBeGreaterThanOrEqual(0);
      expect(sumScoreBoardXp(sb)).toBe(sb.total_xp);
      expect(sb.level).toEqual(expect.any(Number));
      expect(sb.current_xp).toEqual(expect.any(Number));
      expect(sb.level_target).toEqual(expect.any(Number));
      expect(sb.labels).toEqual(
        expect.objectContaining({
          drift_score: expect.any(String),
          total_xp: expect.any(String),
          coins: expect.any(String),
        }),
      );
      expect(settle.body).not.toHaveProperty('players');
    });

    it('FreeToPlay ignores lobby players array', async () => {
      if (!freeToPlayModeId) return;

      const { settle } = await createAndSettle(h, primary, freeToPlayModeId, {
        position: 1,
        drift_score: 500,
        peak_drift_speed: 90,
        longest_drift_time: 4,
        players: [
          {
            player_name: 'You',
            drift_score: 500,
            peak_drift_speed: 90,
            longest_drift_time: 4,
          },
        ],
      });

      expect(settle.status).toBe(200);
      expect(settle.body?.scoreBoard).toBeDefined();
      expect(settle.body).not.toHaveProperty('players');
    });
  });

  describe('PATCH /match-player-data/update — merged lobby players', () => {
    it('Eliminate settle returns clamped players + scoreBoard', async () => {
      if (!eliminateModeId) {
        // eslint-disable-next-line no-console
        console.warn('[match-settle e2e] Eliminate mode not seeded — skipped');
        return;
      }

      const lobbyPlayers = [
        {
          player_name: 'RivalOne',
          drift_score: 4588,
          peak_drift_speed: 120,
          longest_drift_time: 9.5,
        },
        {
          player_name: 'You',
          drift_score: 1856,
          peak_drift_speed: 84,
          longest_drift_time: 5.2,
        },
      ];

      const { settle } = await createAndSettle(h, ranked, eliminateModeId, {
        position: 2,
        finish_time: 90,
        drift_score: 1856,
        peak_drift_speed: 84,
        longest_drift_time: 5.2,
        dnf_reason: 0,
        players: lobbyPlayers,
      });

      expect(settle.status).toBe(200);
      expect(settle.body?.message).toBe('Match settled successfully');
      expect(settle.body?.players).toEqual(lobbyPlayers);
      expect(settle.body?.scoreBoard?.total_xp).toEqual(expect.any(Number));
    });

    it('Eliminate settle without players omits players but keeps scoreBoard', async () => {
      if (!eliminateModeId) return;

      const { settle } = await createAndSettle(h, ranked, eliminateModeId, {
        position: 1,
        drift_score: 1000,
        peak_drift_speed: 100,
        longest_drift_time: 6,
        dnf_reason: 0,
      });

      expect(settle.status).toBe(200);
      expect(settle.body?.message).toBe('Match settled successfully');
      expect(settle.body?.scoreBoard).toBeDefined();
      expect(settle.body).not.toHaveProperty('players');
    });

    it('Eliminate clamps lobby values above score config caps', async () => {
      if (!eliminateModeId) return;

      const { settle } = await createAndSettle(h, ranked, eliminateModeId, {
        position: 1,
        drift_score: 999999,
        peak_drift_speed: 999,
        longest_drift_time: 9999,
        players: [
          {
            player_name: 'OverCap',
            drift_score: 999999,
            peak_drift_speed: 999,
            longest_drift_time: 9999,
          },
        ],
      });

      expect(settle.status).toBe(200);
      expect(settle.body?.players?.[0]?.drift_score).toBeLessThan(999999);
      expect(settle.body?.players?.[0]?.peak_drift_speed).toBeLessThan(999);
      expect(settle.body?.players?.[0]?.longest_drift_time).toBeLessThan(9999);
    });
  });

  describe('PATCH /match-player-data/update — idempotency + rank wiring', () => {
    it('second settle returns already settled (no double rewards path)', async () => {
      if (!freeToPlayModeId) return;

      const { matchId, settle: first } = await createAndSettle(
        h,
        primary,
        freeToPlayModeId,
        {
          position: 1,
          drift_score: 300,
          peak_drift_speed: 80,
          longest_drift_time: 3,
        },
      );

      expect(first.status).toBe(200);
      expect(first.body?.message).toBe('Match settled successfully');

      const second = await request(h.server)
        .patch('/match-player-data/update')
        .set(h.authHeader(primary.accessToken))
        .send({ match_id: matchId, position: 1, drift_score: 300 });

      expect(second.status).toBe(200);
      expect(second.body?.message).toBe('Match already settled');
      expect(second.body?.scoreBoard).toBeUndefined();
    });

    it('DriftDual settle succeeds (rank applied server-side; rankProgress not in HTTP response)', async () => {
      if (!driftDualModeId) {
        // eslint-disable-next-line no-console
        console.warn('[match-settle e2e] DriftDual mode not seeded — skipped');
        return;
      }

      const { settle } = await createAndSettle(h, ranked, driftDualModeId, {
        position: 1,
        finish_time: 120,
        drift_score: 4000,
        peak_drift_speed: 160,
        longest_drift_time: 8,
        highest_single_drift_score: 8000,
        dnf_reason: 0,
        players: [
          {
            player_name: 'You',
            drift_score: 4000,
            peak_drift_speed: 160,
            longest_drift_time: 8,
          },
        ],
      });

      expect(settle.status).toBe(200);
      expect(settle.body?.message).toBe('Match settled successfully');
      expect(settle.body?.scoreBoard?.total_xp).toEqual(expect.any(Number));
      expect(settle.body?.players).toHaveLength(1);
      // rankProgress is computed but intentionally not returned in current API
      expect(settle.body).not.toHaveProperty('rankProgress');
    });
  });

  describe('Other match-player-data endpoints', () => {
    it('POST /match-player-data/score-board clamps lobby rows', async () => {
      if (!eliminateModeId) return;

      const roomId = h.cleanup.makeRoomId(
        `mps-board-${Math.random().toString(36).slice(2, 10)}`,
      );
      const create = await request(h.server)
        .post('/match-history/create')
        .set(h.authHeader(ranked.accessToken))
        .send({
          room_id: roomId,
          game_mode: eliminateModeId,
          started_at: new Date().toISOString(),
          room_type: 0,
          isPrivateRoom: false,
        });
      expect([200, 201]).toContain(create.status);
      const matchId = create.body?.match_id
        ? String(create.body.match_id)
        : undefined;
      expect(matchId).toBeDefined();
      if (matchId) h.cleanup.trackMatch(matchId);

      const board = await request(h.server)
        .post('/match-player-data/score-board')
        .set(h.authHeader(ranked.accessToken))
        .send({
          match_id: matchId,
          players: [
            {
              player_name: 'Test',
              drift_score: 100,
              peak_drift_speed: 80,
              longest_drift_time: 5,
            },
          ],
        });

      expect(board.status).toBe(200);
      expect(board.body?.players).toHaveLength(1);
      expect(board.body.players[0]).toMatchObject({
        player_name: 'Test',
        drift_score: 100,
        peak_drift_speed: 80,
        longest_drift_time: 5,
      });
    });

    it('GET /match-player-data/user and user-stats respond after settle', async () => {
      const userRes = await request(h.server)
        .get('/match-player-data/user')
        .query({ room_type: 0, game_mode: 1 })
        .set(h.authHeader(primary.accessToken));

      expect(userRes.status).toBe(200);
      expect(Array.isArray(userRes.body?.data)).toBe(true);

      const statsRes = await request(h.server)
        .get('/match-player-data/user-stats')
        .query({ game_mode: 1, season: 0 })
        .set(h.authHeader(primary.accessToken));

      expect(statsRes.status).toBe(200);
      expect(typeof statsRes.body?.totalMatches).toBe('number');
    });
  });
});
