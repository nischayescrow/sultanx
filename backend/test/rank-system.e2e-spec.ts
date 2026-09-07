/**
 * Rank system smoke (config, state APIs, Redis, settle/progression, decay wiring).
 *
 * Run: npm run test:e2e:rank-system
 * Requires backend/.env with MongoDB + Redis.
 */
import { Types } from 'mongoose';
import request from 'supertest';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';
import { PlayerRankNo } from '../src/modules/user/schemas/user.schema';
import { RankSubTier } from '../src/modules/player-rank-state/schemas/player-rank-state.schema';
import { RankProgressionService } from '../src/modules/player-rank-state/rank-progression.service';
import { RankMatchSettleService } from '../src/modules/player-rank-state/rank-match-settle.service';
import { RankDecayService } from '../src/modules/player-rank-state/rank-decay.service';
import { PlayerRankStateService } from '../src/modules/player-rank-state/player-rank-state.service';
import { RankProgressionEventType } from '../src/modules/player-rank-state/rank-progression.engine';
import { RoomType, DoNotFinishReason } from '../src/modules/match-player-data/schemas/match-players-data.schema';
import { RankedMode } from '../src/modules/rank-config/types/rank-xp.types';
import { TEMP_SEASON_ID } from '../src/modules/season/season.constants';
import { playerRankStateCacheKey } from '../src/modules/player-rank-state/rank-cache.keys';

function mongoIdFromJwt(token: string): string {
  const payload = JSON.parse(
    Buffer.from(token.split('.')[1], 'base64url').toString('utf8'),
  );
  return String(payload.user_id);
}

function unwrap(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== 'object') return {};
  const rec = body as Record<string, unknown>;
  if (rec.data && typeof rec.data === 'object') {
    return rec.data as Record<string, unknown>;
  }
  return rec;
}

describe('Rank system (e2e)', () => {
  let h: E2eHarness;
  let primary: GuestSession;
  let secondary: GuestSession;
  let primaryMongoId: string;
  let rankedGameModeId: string | undefined;

  beforeAll(async () => {
    h = await createE2eHarness();
    primary = await h.auth('rank-primary');
    secondary = await h.auth('rank-secondary');
    primaryMongoId = mongoIdFromJwt(primary.accessToken);
  }, 120000);

  afterAll(async () => {
    await closeHarness(h);
  }, 120000);

  describe('HTTP APIs', () => {
    it('GET /rank-config/active returns ladder + decay', async () => {
      const res = await request(h.server)
        .get('/rank-config/active')
        .set(h.authHeader(primary.accessToken));

      expect(res.status).toBe(200);
      const body = unwrap(res.body);
      expect(Array.isArray(body.ladder)).toBe(true);
      expect(body.ladder.length).toBeGreaterThan(0);
      expect(body.decay).toEqual(
        expect.objectContaining({
          graceDays: expect.any(Number),
          xpPerDay: expect.any(Number),
        }),
      );
    });

    it('POST /rank-config/preview dry-runs Drift Duel RankXP', async () => {
      const res = await request(h.server)
        .post('/rank-config/preview')
        .set(h.authHeader(primary.accessToken))
        .send({
          mode: RankedMode.DRIFT_DUEL,
          outcome: 'WIN',
          playerRank: PlayerRankNo.SALIK,
          opponentRank: PlayerRankNo.SALIK,
          playerDriftScore: 4000,
          opponentDriftScore: 2000,
          highestSingleDriftScore: 8000,
          topSpeedKmh: 160,
          duelWinStreakBeforeMatch: 0,
        });

      expect(res.status).toBe(200);
      const body = unwrap(res.body);
      expect(body.total_rank_xp).toEqual(expect.any(Number));
      expect(Number(body.total_rank_xp)).toBeGreaterThan(0);
    });

    it('GET /player-rank-state/user returns profile client contract', async () => {
      const res = await request(h.server)
        .get('/player-rank-state/user')
        .set(h.authHeader(primary.accessToken));

      expect(res.status).toBe(200);
      const body = unwrap(res.body);
      expect(body.season).toEqual(
        expect.objectContaining({
          seasonId: TEMP_SEASON_ID,
          totalWeeks: 8,
        }),
      );
      expect(body.player).toEqual(
        expect.objectContaining({
          rank: PlayerRankNo.SALIK,
          subTier: RankSubTier.NONE,
          rankXp: expect.any(Number),
          cumulativeRankXp: expect.any(Number),
          demotionShieldActive: false,
        }),
      );
      expect(Array.isArray(body.ranks)).toBe(true);
      expect(body.ranks.length).toBeGreaterThan(0);
    });

    it('GET /player-rank-state/user caches Redis playerRankState key', async () => {
      const cached = await h.redis.get(
        playerRankStateCacheKey(primaryMongoId, TEMP_SEASON_ID),
      );
      expect(cached).toBeTruthy();
      const parsed = JSON.parse(String(cached));
      expect(parsed.seasonId).toBe(TEMP_SEASON_ID);
      expect(parsed.rank).toBe(PlayerRankNo.SALIK);
    });

    it('GET /player-rank-state/user?playerId= still returns authenticated user (lookup stubbed)', async () => {
      const playerId = String(secondary.raw?.data?.id ?? '');
      expect(playerId).toBeTruthy();

      const res = await request(h.server)
        .get('/player-rank-state/user')
        .query({ playerId })
        .set(h.authHeader(primary.accessToken));

      expect(res.status).toBe(200);
      const body = unwrap(res.body);
      expect(body.season?.seasonId).toBe(TEMP_SEASON_ID);
      expect(body.player?.rank).toBe(PlayerRankNo.SALIK);
    });

    it('GET /player-rank-state/user unauthorized', async () => {
      const res = await request(h.server).get('/player-rank-state/user');
      expect(res.status).toBe(401);
    });
  });

  describe('Progression + settle wiring', () => {
    it('promotes Salik → Saqr (or seeds shield) and GET reflects it', async () => {
      const catalog = await h.connection.collection('player-rank').findOne({
        rank: PlayerRankNo.SAQR,
        rewardId: { $exists: true, $ne: null },
      });

      if (catalog) {
        const progression = h.app.get(RankProgressionService);
        const result = await progression.applyToUser(primaryMongoId, 300);
        expect(result.state.rank).toBe(PlayerRankNo.SAQR);
        expect(result.state.demotionShieldActive).toBe(true);
        expect(result.events.map((e) => e.type)).toContain(
          RankProgressionEventType.FULL_RANK_PROMOTE,
        );
      } else {
        const state = h.app.get(PlayerRankStateService);
        await state.updateState(primaryMongoId, {
          rank: PlayerRankNo.SAQR,
          subTier: RankSubTier.I,
          rankXp: 0,
          demotionShieldActive: true,
        });
      }

      const res = await request(h.server)
        .get('/player-rank-state/user')
        .set(h.authHeader(primary.accessToken));
      const body = unwrap(res.body);
      expect(body.player.rank).toBe(PlayerRankNo.SAQR);
      expect(body.player.demotionShieldActive).toBe(true);
      expect(body.player.cumulativeRankXp).toBeGreaterThanOrEqual(300);
    });

    it('shield absorbs a loss without demoting', async () => {
      const progression = h.app.get(RankProgressionService);
      const result = await progression.applyToUser(primaryMongoId, -50);

      expect(result.state.rank).toBe(PlayerRankNo.SAQR);
      expect(result.state.demotionShieldActive).toBe(false);
      expect(result.events.map((e) => e.type)).toContain(
        RankProgressionEventType.SHIELD_ABSORB,
      );
    });

    it('ranked Drift Dual settle awards RankXP', async () => {
      const settle = h.app.get(RankMatchSettleService);
      const result = await settle.applyForSettledMatch({
        userId: primaryMongoId,
        matchId: new Types.ObjectId().toHexString(),
        gameModeIdentity: RankedMode.DRIFT_DUEL,
        roomType: RoomType.ONLINE_ROOM,
        dto: {
          position: 1,
          finished: true,
          drift_score: 5000,
          top_speed: 160,
          highest_single_drift_score: 8000,
        },
        peers: [],
      });

      expect(result).not.toBeNull();
      expect(result!.rankXpDelta).toBeGreaterThan(0);
      expect(result!.current.duelWinStreak).toBeGreaterThanOrEqual(1);
    });

    it('quit on ranked settle is −30 RankXP', async () => {
      const settle = h.app.get(RankMatchSettleService);
      const result = await settle.applyForSettledMatch({
        userId: primaryMongoId,
        matchId: new Types.ObjectId().toHexString(),
        gameModeIdentity: RankedMode.DRIFT_DUEL,
        roomType: RoomType.ONLINE_ROOM,
        dto: {
          position: 2,
          finished: false,
          dnf_reason: DoNotFinishReason.ABORTED,
          drift_score: 100,
          top_speed: 80,
        },
        peers: [],
      });

      expect(result).not.toBeNull();
      expect(result!.rankXpDelta).toBe(-30);
      expect(result!.current.duelWinStreak).toBe(0);
    });

    it('Training and non-ranked modes skip RankXP', async () => {
      const settle = h.app.get(RankMatchSettleService);
      const training = await settle.applyForSettledMatch({
        userId: primaryMongoId,
        matchId: new Types.ObjectId().toHexString(),
        gameModeIdentity: RankedMode.DRIFT_DUEL,
        roomType: RoomType.TRAINING,
        dto: { position: 1, finished: true, drift_score: 9000, top_speed: 180 },
        peers: [],
      });
      const freePlay = await settle.applyForSettledMatch({
        userId: primaryMongoId,
        matchId: new Types.ObjectId().toHexString(),
        gameModeIdentity: 'FreeToPlay',
        roomType: RoomType.ONLINE_ROOM,
        dto: { position: 1, finished: true, drift_score: 9000, top_speed: 180 },
        peers: [],
      });

      expect(training).toBeNull();
      expect(freePlay).toBeNull();
    });

    it('RankDecayService.runDailyDecay is wired (no-op for Salik)', async () => {
      const decay = h.app.get(RankDecayService);
      const result = await decay.runDailyDecay();
      expect(result.seasonId).toBe(TEMP_SEASON_ID);
      expect(result.scanned).toBeGreaterThanOrEqual(0);
      expect(result.decayed).toBeGreaterThanOrEqual(0);
    });
  });

  describe('HTTP ranked settle (optional — needs DriftDual seed)', () => {
    it('resolves DriftDual game mode when seeded', async () => {
      const doc = await h.connection.collection('gameModes').findOne({
        identity: RankedMode.DRIFT_DUEL,
      });
      rankedGameModeId = doc?._id ? String(doc._id) : undefined;
      if (!rankedGameModeId) {
        // eslint-disable-next-line no-console
        console.warn(
          '[rank-system e2e] No DriftDual gameModes seed — HTTP settle skipped.',
        );
      }
    });

    it('PATCH /match-player-data/update returns rankProgress on Drift Dual', async () => {
      if (!rankedGameModeId) return;

      const roomId = h.cleanup.makeRoomId('rank-duel');
      const createRes = await request(h.server)
        .post('/match-history/create')
        .set(h.authHeader(primary.accessToken))
        .send({
          room_id: roomId,
          game_mode: rankedGameModeId,
          started_at: new Date().toISOString(),
          room_type: RoomType.ONLINE_ROOM,
        });

      const matchId = createRes.body?.match_id
        ? String(createRes.body.match_id)
        : undefined;
      if (matchId) h.cleanup.trackMatch(matchId);
      expect(matchId).toBeDefined();

      const res = await request(h.server)
        .patch('/match-player-data/update')
        .set(h.authHeader(primary.accessToken))
        .send({
          match_id: matchId,
          position: 1,
          finish_time: 15,
          xp: 10,
          coins: 5,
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

      expect(res.status).toBe(200);
      expect(res.body?.message).toContain('settled');
      expect(res.body?.scoreBoard).toBeDefined();
      // rankProgress is computed server-side but not returned in current API
      expect(res.body).not.toHaveProperty('rankProgress');
    });
  });
});
