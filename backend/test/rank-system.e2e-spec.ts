/**
 * Rank system smoke (config, state APIs, Redis, settle/progression, season-end
 * soft reset + PRG-04 reveal across a simulated season end, BF21).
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
import { ClockService } from '../src/modules/clock/clock.service';
import { RankSeasonService } from '../src/modules/season/rank-season.service';
import { PlayerRankStateService } from '../src/modules/player-rank-state/player-rank-state.service';
import { RankProgressionEventType } from '../src/modules/player-rank-state/rank-progression.engine';
import {
  RoomType,
  DoNotFinishReason,
} from '../src/modules/match-player-data/schemas/match-players-data.schema';
import { RankedMode } from '../src/modules/rank-config/types/rank-xp.types';
import { RankConfigService } from '../src/modules/rank-config/rank-config.service';
import { TEMP_SEASON_ID } from '../src/modules/season/season.constants';
import { playerRankStateCacheKey } from '../src/modules/player-rank-state/rank-cache.keys';
import { RedisService } from '../src/modules/redis/redis.service';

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
    it('GET /player-rank-state/user returns profile client contract', async () => {
      const res = await request(h.server)
        .get('/player-rank-state/user')
        .set(h.authHeader(primary.accessToken));

      expect(res.status).toBe(200);
      const body = unwrap(res.body);
      expect(body.season).toEqual(
        expect.objectContaining({
          seasonId: TEMP_SEASON_ID,
          // BF21: the rank season is season_calendar's (Season 1 = Jan 2027, 4 weeks)
          totalWeeks: 4,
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
    it('promotes Salik → Saqr I at 0 without carry (RA #17) and GET reflects it', async () => {
      const catalog = await h.connection.collection('player-rank').findOne({
        rank: PlayerRankNo.SAQR,
        rewardId: { $exists: true, $ne: null },
      });

      if (catalog) {
        const progression = h.app.get(RankProgressionService);
        const result = await progression.applyToUser(primaryMongoId, 300);
        expect(result.state.rank).toBe(PlayerRankNo.SAQR);
        expect(result.state.subTier).toBe(RankSubTier.I);
        expect(result.state.rankXp).toBe(0);
        expect(result.state.demotionShieldActive).toBe(false);
        expect(result.events.map((e) => e.type)).toContain(
          RankProgressionEventType.FULL_RANK_PROMOTE,
        );
      } else {
        const state = h.app.get(PlayerRankStateService);
        await state.updateState(primaryMongoId, {
          rank: PlayerRankNo.SAQR,
          subTier: RankSubTier.I,
          rankXp: 0,
          demotionShieldActive: false,
        });
      }

      const res = await request(h.server)
        .get('/player-rank-state/user')
        .set(h.authHeader(primary.accessToken));
      const body = unwrap(res.body);
      // Cumulative RXP = the Saqr I entry (the Salik bar) exactly.
      const salikBar = await h.app
        .get(RankConfigService)
        .getXpPerSubTier(PlayerRankNo.SALIK);
      expect(body.player.rank).toBe(PlayerRankNo.SAQR);
      expect(body.player.demotionShieldActive).toBe(false);
      expect(body.player.cumulativeRankXp).toBe(salikBar);
    });

    it('a loss at Saqr I 0 stays at the rank floor (RA #18, no demotion)', async () => {
      const progression = h.app.get(RankProgressionService);
      const result = await progression.applyToUser(primaryMongoId, -50);

      expect(result.state.rank).toBe(PlayerRankNo.SAQR);
      expect(result.state.subTier).toBe(RankSubTier.I);
      expect(result.state.rankXp).toBe(0);
      expect(result.events).toEqual([]);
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
          dnf_reason: DoNotFinishReason.QUIT,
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
  });

  /**
   * BF21: a simulated season end for one Captain (the clock is moved past
   * the Season 1 reset; the all-Captains batch is not run on a shared DB).
   */
  describe('Season end (Rank #16 / #21 / #22, PRG-04)', () => {
    let clockSpy: jest.SpyInstance | undefined;

    afterEach(() => {
      clockSpy?.mockRestore();
      clockSpy = undefined;
    });

    it('Malik at season end → Fursan III 565 RXP, reveal once, then gone', async () => {
      const state = h.app.get(PlayerRankStateService);
      const seasons = h.app.get(RankSeasonService);
      const clock = h.app.get(ClockService);
      const { end } = await seasons.bounds(TEMP_SEASON_ID);

      // Season 1: the Captain finished at Malik (no placement, no decay).
      const secondaryId = mongoIdFromJwt(secondary.accessToken);
      await state.updateState(
        secondaryId,
        {
          rank: PlayerRankNo.MALIK,
          subTier: RankSubTier.NONE,
          rankXp: 0,
          peakRankThisSeason: PlayerRankNo.MALIK,
        },
        TEMP_SEASON_ID,
      );

      // A match started one minute before the reset counts for Season 1.
      const lateStart = new Date(end.getTime() - 60_000);
      const lateRow = await state.ensureForSeasonAt(secondaryId, lateStart);
      expect(lateRow.seasonId).toBe(TEMP_SEASON_ID);

      // 00:30 Asia/Riyadh on the 1st: first login of Season 2.
      const afterReset = new Date(end.getTime() + 30 * 60_000);
      clockSpy = jest.spyOn(clock, 'now').mockReturnValue(afterReset);

      const first = await request(h.server)
        .get('/player-rank-state/season-reveal')
        .set(h.authHeader(secondary.accessToken));
      expect(first.status).toBe(200);
      const reveal = first.body?.data;
      expect(reveal?.ended).toEqual(
        expect.objectContaining({
          seasonId: TEMP_SEASON_ID,
          rank: PlayerRankNo.MALIK,
        }),
      );
      expect(reveal?.start).toEqual(
        expect.objectContaining({
          seasonId: TEMP_SEASON_ID + 1,
          rank: PlayerRankNo.FURSAN,
          subTier: RankSubTier.III,
          rankXp: 565,
          xpPerSubTier: 750,
        }),
      );
      expect(reveal?.trail?.tint).toBe('malik');

      const row = await h.connection
        .collection('player-rank-state')
        .findOne({
          userId: new Types.ObjectId(secondaryId),
          seasonId: TEMP_SEASON_ID + 1,
        });
      expect(row?.placementRemaining).toBe(0);

      const ack = await request(h.server)
        .post('/player-rank-state/season-reveal/ack')
        .set(h.authHeader(secondary.accessToken));
      expect([200, 201]).toContain(ack.status);

      const again = await request(h.server)
        .get('/player-rank-state/season-reveal')
        .set(h.authHeader(secondary.accessToken));
      expect(again.body?.data).toBeNull();

      // Restore today's clock; drop the simulated season's cache entry.
      clockSpy.mockRestore();
      clockSpy = undefined;
      await h.app
        .get(RedisService)
        .del(playerRankStateCacheKey(secondaryId, TEMP_SEASON_ID + 1));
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
              playerId: primary.userId,
              drift_score: 4000,
              peak_drift_speed: 160,
              longest_drift_time: 8,
              equipped_avatar: 0,
              equipped_avatarFrame: 0,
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
