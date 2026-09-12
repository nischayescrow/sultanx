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

function mongoIdFromToken(accessToken: string): string {
  const payload = JSON.parse(
    Buffer.from(accessToken.split('.')[1], 'base64url').toString('utf8'),
  );
  return String(payload.user_id);
}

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
  options?: { isPrivateRoom?: boolean; room_type?: number },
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
      room_type: options?.room_type ?? 0,
      isPrivateRoom: options?.isPrivateRoom ?? false,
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

    it('stores rankXP on ranked settle and returns it from GET /user', async () => {
      if (!driftDualModeId || !freeToPlayModeId) {
        // eslint-disable-next-line no-console
        console.warn(
          '[match-settle e2e] DriftDual/FreeToPlay not seeded — skipped rankXP check',
        );
        return;
      }

      const { matchId: rankedMatchId, settle: rankedSettle } =
        await createAndSettle(h, ranked, driftDualModeId, {
          position: 1,
          finish_time: 120,
          drift_score: 4500,
          peak_drift_speed: 170,
          longest_drift_time: 9,
          highest_single_drift_score: 9000,
          dnf_reason: 0,
          players: [
            {
              player_name: 'You',
              drift_score: 4500,
              peak_drift_speed: 170,
              longest_drift_time: 9,
            },
          ],
        });

      expect(rankedSettle.status).toBe(200);
      expect(rankedSettle.body?.message).toBe('Match settled successfully');

      const rankedRow = await h.connection
        .collection('match-player-data')
        .findOne({
          matchId: new Types.ObjectId(rankedMatchId),
          userId: new Types.ObjectId(mongoIdFromToken(ranked.accessToken)),
        });

      expect(rankedRow).toBeTruthy();
      expect(typeof rankedRow?.rankXP).toBe('number');
      expect(rankedRow?.rankXP).not.toBe(0);

      const rankedUserRes = await request(h.server)
        .get('/match-player-data/user')
        .query({ room_type: 0, game_mode: 1 })
        .set(h.authHeader(ranked.accessToken));

      expect(rankedUserRes.status).toBe(200);
      const rankedList = rankedUserRes.body?.data ?? [];
      expect(Array.isArray(rankedList)).toBe(true);
      const rankedApiRow = rankedList.find(
        (row: { id?: string }) => String(row.id) === String(rankedRow?._id),
      );
      expect(rankedApiRow).toBeDefined();
      expect(rankedApiRow.xp).toBe(rankedRow?.rankXP);
      expect(rankedApiRow).not.toHaveProperty('rankXP');

      const { matchId: ftpMatchId, settle: ftpSettle } = await createAndSettle(
        h,
        primary,
        freeToPlayModeId,
        {
          position: 1,
          finish_time: 100,
          drift_score: 500,
          peak_drift_speed: 90,
          longest_drift_time: 4,
          dnf_reason: 0,
        },
      );

      expect(ftpSettle.status).toBe(200);

      const ftpRow = await h.connection.collection('match-player-data').findOne({
        matchId: new Types.ObjectId(ftpMatchId),
        userId: new Types.ObjectId(mongoIdFromToken(primary.accessToken)),
      });

      expect(ftpRow).toBeTruthy();
      expect(ftpRow?.rankXP ?? 0).toBe(0);

      const ftpUserRes = await request(h.server)
        .get('/match-player-data/user')
        .query({ room_type: 0, game_mode: 2 })
        .set(h.authHeader(primary.accessToken));

      expect(ftpUserRes.status).toBe(200);
      const ftpList = ftpUserRes.body?.data ?? [];
      const ftpApiRow = ftpList.find(
        (row: { id?: string }) => String(row.id) === String(ftpRow?._id),
      );
      expect(ftpApiRow).toBeDefined();
      expect(ftpApiRow.xp).toBe(0);
      expect(ftpApiRow).not.toHaveProperty('rankXP');
    });
  });

  describe('PATCH /match-player-data/update — private room skips RankXP', () => {
    const privateSettlePayload = {
      position: 1,
      finish_time: 120,
      drift_score: 5000,
      peak_drift_speed: 180,
      longest_drift_time: 12,
      highest_single_drift_score: 9000,
      dnf_reason: 0,
      players: [
        {
          player_name: 'You',
          drift_score: 5000,
          peak_drift_speed: 180,
          longest_drift_time: 12,
        },
      ],
    };

    it.each([
      { label: 'DriftDual', modeKey: 'driftDual' as const },
      { label: 'Eliminate', modeKey: 'eliminate' as const },
      { label: 'FreeToPlay', modeKey: 'freeToPlay' as const },
    ])(
      'private $label settle keeps match rankXP=0 and ladder unchanged',
      async ({ modeKey }) => {
        const modeId =
          modeKey === 'driftDual'
            ? driftDualModeId
            : modeKey === 'eliminate'
              ? eliminateModeId
              : freeToPlayModeId;

        if (!modeId) {
          // eslint-disable-next-line no-console
          console.warn(
            `[match-settle e2e] ${modeKey} mode not seeded — skipped private RankXP check`,
          );
          return;
        }

        const session = await h.auth(`mps-private-${modeKey}`);
        const userId = mongoIdFromToken(session.accessToken);

        await h.connection.collection('player-rank-state').updateOne(
          { userId: new Types.ObjectId(userId) },
          {
            $setOnInsert: {
              userId: new Types.ObjectId(userId),
              seasonId: 1,
              rank: 6,
              subTier: 0,
              rankXp: 123,
              demotionShieldActive: false,
              duelWinStreak: 2,
              peakRankThisSeason: 6,
            },
          },
          { upsert: true },
        );

        const beforeState = await h.connection
          .collection('player-rank-state')
          .findOne({ userId: new Types.ObjectId(userId) });
        const beforeBoard = await h.connection.collection('leaderboard').findOne({
          userId: new Types.ObjectId(userId),
          gameMode: new Types.ObjectId(modeId),
        });

        const { matchId, settle } = await createAndSettle(
          h,
          session,
          modeId,
          privateSettlePayload,
          { isPrivateRoom: true, room_type: 1 },
        );

        expect(settle.status).toBe(200);
        expect(settle.body?.message).toBe('Match settled successfully');
        expect(settle.body?.rankPopUp).toBeUndefined();

        const matchRow = await h.connection
          .collection('match-player-data')
          .findOne({
            matchId: new Types.ObjectId(matchId),
            userId: new Types.ObjectId(userId),
          });

        expect(matchRow).toBeTruthy();
        expect(matchRow?.isPrivateRoom).toBe(true);
        expect(matchRow?.rankXP ?? 0).toBe(0);

        const afterState = await h.connection
          .collection('player-rank-state')
          .findOne({ userId: new Types.ObjectId(userId) });

        expect(afterState?.rank).toBe(beforeState?.rank);
        expect(afterState?.subTier).toBe(beforeState?.subTier);
        expect(afterState?.rankXp).toBe(beforeState?.rankXp);
        expect(afterState?.duelWinStreak).toBe(beforeState?.duelWinStreak);
        expect(afterState?.peakRankThisSeason).toBe(
          beforeState?.peakRankThisSeason,
        );

        const afterBoard = await h.connection.collection('leaderboard').findOne({
          userId: new Types.ObjectId(userId),
          gameMode: new Types.ObjectId(modeId),
        });

        expect(afterBoard?.dailyRankXp ?? 0).toBe(beforeBoard?.dailyRankXp ?? 0);
        expect(afterBoard?.weeklyRankXp ?? 0).toBe(
          beforeBoard?.weeklyRankXp ?? 0,
        );
        expect(afterBoard?.seasonRankXp ?? 0).toBe(
          beforeBoard?.seasonRankXp ?? 0,
        );
      },
    );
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
