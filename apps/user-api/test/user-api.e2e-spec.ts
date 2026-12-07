/**
 * Drift Game — full user backend E2E suite.
 *
 * Coverage: every mounted HTTP module under AppModule.
 * Cleanup: only documents/users created during this run (auth_id / roomId prefixes + tracked ids).
 *
 * Run: npm run test:e2e:user-api
 * (Requires valid backend/.env with MongoDB + Redis.)
 */
import request from 'supertest';
import { Types } from 'mongoose';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';
import { AssetType } from '../src/modules/assetData/schemas/assetData.schema';
import { AuthType } from '../src/modules/user-auth-provider/schemas/user-auth-provider.schema';

type ModuleResult = {
  module: string;
  passed: number;
  failed: number;
  skipped: number;
  notes: string[];
};

const summary: ModuleResult[] = [];

function trackModule(name: string): ModuleResult {
  const row: ModuleResult = {
    module: name,
    passed: 0,
    failed: 0,
    skipped: 0,
    notes: [],
  };
  summary.push(row);
  return row;
}

function okStatus(status: number, allowed: number[]): boolean {
  return allowed.includes(status);
}

function printFinalSummary(): void {
  // eslint-disable-next-line no-console
  console.log('\n========== DRIFT USER API E2E SUMMARY ==========');
  for (const row of summary) {
    // eslint-disable-next-line no-console
    console.log(
      `${row.module.padEnd(28)} pass=${row.passed} fail=${row.failed} skip=${row.skipped}` +
        (row.notes.length ? ` | ${row.notes.join('; ')}` : ''),
    );
  }
  const totals = summary.reduce(
    (a, r) => ({
      p: a.p + r.passed,
      f: a.f + r.failed,
      s: a.s + r.skipped,
    }),
    { p: 0, f: 0, s: 0 },
  );
  // eslint-disable-next-line no-console
  console.log(
    `TOTAL                         pass=${totals.p} fail=${totals.f} skip=${totals.s}`,
  );
  // eslint-disable-next-line no-console
  console.log('================================================\n');
}

describe('DriftGame User Backend APIs (e2e)', () => {
  let h: E2eHarness;
  let primary: GuestSession;
  let secondary: GuestSession;

  beforeAll(async () => {
    h = await createE2eHarness();
    primary = await h.auth('primary');
    secondary = await h.auth('secondary');
  }, 120000);

  afterAll(async () => {
    await closeHarness(h);
    printFinalSummary();
  }, 120000);

  // ───────────────────────────── App ─────────────────────────────
  describe('App', () => {
    const m = trackModule('app');

    it('GET /health', async () => {
      const res = await request(h.server).get('/health');
      if (res.status === 200) m.passed++;
      else m.failed++;
      expect(res.status).toBe(200);
    });

    it('GET /greet', async () => {
      const res = await request(h.server).get('/greet').query({ lang: 'en' });
      if (okStatus(res.status, [200])) m.passed++;
      else m.failed++;
      expect(res.status).toBe(200);
    });
  });

  // ───────────────────────────── Auth ─────────────────────────────
  describe('Auth', () => {
    const m = trackModule('auth');

    it('POST /auth/login/guest rejects invalid body', async () => {
      const res = await request(h.server)
        .post('/auth/login/guest')
        .send({ auth_id: '', claim_secret: 'yes' });
      if (okStatus(res.status, [400])) m.passed++;
      else m.failed++;
      expect(res.status).toBe(400);
    });

    it('POST /auth/login/guest with empty body issues guest_id + guest_secret', async () => {
      const res = await request(h.server).post('/auth/login/guest').send({});
      const link = await h.connection
        .collection('userAuthProviders')
        .findOne({ authType: AuthType.GUEST, authId: res.body?.guest_id });
      if (link?.userId) h.cleanup.trackUser(String(link.userId));
      if (okStatus(res.status, [200])) m.passed++;
      else m.failed++;
      expect(res.status).toBe(200);
      expect(typeof res.body.guest_id).toBe('string');
      expect(typeof res.body.guest_secret).toBe('string');
      expect(res.body.access_token).toBeDefined();
    });

    it('POST /auth/login/guest creates session tokens', async () => {
      expect(primary.accessToken).toBeDefined();
      expect(primary.refreshToken).toBeDefined();
      expect(primary.playerId).toBeDefined();
      expect(Types.ObjectId.isValid(primary.mongoId)).toBe(true);
      m.passed++;
    });

    it('GET /auth/refresh with refresh token', async () => {
      const res = await request(h.server)
        .get('/auth/refresh')
        .set(h.authHeader(primary.refreshToken));
      if (okStatus(res.status, [200])) {
        m.passed++;
        if (res.body?.access_token) {
          primary.accessToken = res.body.access_token;
        }
        if (res.body?.refresh_token) {
          primary.refreshToken = res.body.refresh_token;
        }
      } else m.failed++;
      expect(okStatus(res.status, [200])).toBe(true);
    });

    it('POST /auth/link/provider rejects invalid body', async () => {
      const res = await request(h.server)
        .post('/auth/link/provider')
        .set(h.authHeader(primary.accessToken))
        .send({ authType: 99 });
      if (okStatus(res.status, [400])) m.passed++;
      else m.failed++;
      expect(res.status).toBe(400);
    });

    it('social login endpoints reject missing credentials', async () => {
      const google = await request(h.server)
        .post('/auth/login/google')
        .send({});
      const apple = await request(h.server).post('/auth/login/apple').send({});
      const allBad = google.status === 400 && apple.status === 400;
      if (allBad) m.passed++;
      else m.failed++;
      expect(allBad).toBe(true);
    });

    it('POST /auth/login/facebook is removed (404)', async () => {
      const res = await request(h.server)
        .post('/auth/login/facebook')
        .send({ access_token: 'x' });
      expect(res.status).toBe(404);
    });

    it('GET /auth/logout ends session then 401 on protected route', async () => {
      const guest = await h.auth('logout-case');
      const logout = await request(h.server)
        .get('/auth/logout')
        .set(h.authHeader(guest.accessToken));
      const me = await request(h.server)
        .get('/user/find')
        .set(h.authHeader(guest.accessToken));
      if (okStatus(logout.status, [200, 201]) && me.status === 401) m.passed++;
      else m.failed++;
      expect(okStatus(logout.status, [200, 201])).toBe(true);
      expect(me.status).toBe(401);
    });
  });

  // ───────────────────────────── User ─────────────────────────────
  describe('User', () => {
    const m = trackModule('user');

    it('GET /user/find', async () => {
      const res = await request(h.server)
        .get('/user/find')
        .set(h.authHeader(primary.accessToken));
      if (okStatus(res.status, [200])) m.passed++;
      else m.failed++;
      expect(res.status).toBe(200);
      expect(String(res.body?.data?.id)).toBe(primary.playerId);
    });

    it('GET /user/find unknown query param → 400', async () => {
      const res = await request(h.server)
        .get('/user/find')
        .query({ id: 'not-an-id' })
        .set(h.authHeader(primary.accessToken));
      if (okStatus(res.status, [400])) m.passed++;
      else m.failed++;
      expect(res.status).toBe(400);
    });

    it('GET /user/search', async () => {
      const res = await request(h.server)
        .get('/user/search')
        .query({ text: 'a', limit: 5, page: 1 })
        .set(h.authHeader(primary.accessToken));
      if (okStatus(res.status, [200])) m.passed++;
      else m.failed++;
      expect(res.status).toBe(200);
    });

    it('PATCH /user/update', async () => {
      const res = await request(h.server)
        .patch('/user/update')
        .set(h.authHeader(primary.accessToken))
        // the Username changes only with a Rename Card (M09, POST /profile/rename)
        .send({ tutorialProgress: 1 });
      if (okStatus(res.status, [200])) m.passed++;
      else m.failed++;
      expect(res.status).toBe(200);
    });

    it('PATCH /user/update refuses a new Username without a Rename Card', async () => {
      const res = await request(h.server)
        .patch('/user/update')
        .set(h.authHeader(primary.accessToken))
        .send({ firstName: `E2E-${h.cleanup.runId.slice(-6)}` });
      if (okStatus(res.status, [409])) m.passed++;
      else m.failed++;
      expect(res.status).toBe(409);
    });

    it('PATCH /user/update rejects socket-owned liveStatus', async () => {
      const res = await request(h.server)
        .patch('/user/update')
        .set(h.authHeader(primary.accessToken))
        .send({ liveStatus: 99 });
      if (okStatus(res.status, [400])) m.passed++;
      else m.failed++;
      expect(res.status).toBe(400);
    });

    it('DELETE /user/delete/me creates deletion request (data still cleaned later)', async () => {
      const guest = await h.auth('delete-me');
      const res = await request(h.server)
        .delete('/user/delete/me')
        .set(h.authHeader(guest.accessToken));
      if (okStatus(res.status, [200])) m.passed++;
      else m.failed++;
      expect(res.status).toBe(200);
    });
  });

  // ───────────────────────────── Game open ─────────────────────────────
  describe('GameOpen', () => {
    const m = trackModule('game-open');

    it('POST /game-open/create', async () => {
      const res = await request(h.server)
        .post('/game-open/create')
        .set(h.authHeader(primary.accessToken))
        .send({});
      if (okStatus(res.status, [200, 201])) m.passed++;
      else m.failed++;
      expect(okStatus(res.status, [200, 201])).toBe(true);
    });
  });

  // ───────────────────────────── Game setting ─────────────────────────────
  describe('GameSetting', () => {
    const m = trackModule('game-setting');
    let settingId: string | undefined;

    it('GET /game-setting/user', async () => {
      const res = await request(h.server)
        .get('/game-setting/user')
        .set(h.authHeader(primary.accessToken));
      if (okStatus(res.status, [200])) {
        m.passed++;
        settingId =
          h.extractId(res.body) ??
          (res.body?.data?._id ? String(res.body.data._id) : undefined) ??
          (res.body?.data?.id ? String(res.body.data.id) : undefined);
      } else m.failed++;
      expect(res.status).toBe(200);
    });

    it('PATCH /game-setting/update/:id', async () => {
      if (!settingId) {
        m.skipped++;
        return;
      }
      const res = await request(h.server)
        .patch(`/game-setting/update/${settingId}`)
        .set(h.authHeader(primary.accessToken))
        .send({
          gameplay: { language: 'en' },
          controls: { sensitivity: 55 },
        });
      if (okStatus(res.status, [200])) m.passed++;
      else m.failed++;
      expect(res.status).toBe(200);
    });
  });

  // ───────────────────────────── Feedback ─────────────────────────────
  describe('Feedback', () => {
    const m = trackModule('feedback');

    it('POST /feedback/create', async () => {
      const res = await request(h.server)
        .post('/feedback/create')
        .set(h.authHeader(primary.accessToken))
        .send({ rating: 5, description: `e2e-${h.cleanup.runId}` });
      if (okStatus(res.status, [200, 201])) m.passed++;
      else m.failed++;
      expect(okStatus(res.status, [200, 201])).toBe(true);
    });

    it('POST /feedback/create rejects bad rating', async () => {
      const res = await request(h.server)
        .post('/feedback/create')
        .set(h.authHeader(primary.accessToken))
        .send({ rating: 9 });
      if (okStatus(res.status, [400])) m.passed++;
      else m.failed++;
      expect(res.status).toBe(400);
    });
  });

  // ───────────────────────────── Feedback question ─────────────────────────────
  describe('FeedbackQuestion', () => {
    const m = trackModule('feedback-question');

    it('GET /feedback-question/findall', async () => {
      const res = await request(h.server)
        .get('/feedback-question/findall')
        .set(h.authHeader(primary.accessToken));
      if (okStatus(res.status, [200])) m.passed++;
      else m.failed++;
      expect(res.status).toBe(200);
    });
  });

  // ───────────────────────────── Gamemode ─────────────────────────────
  describe('Gamemode', () => {
    const m = trackModule('gamemode');

    it('GET /gamemode/findall', async () => {
      const res = await request(h.server)
        .get('/gamemode/findall')
        .query({ limit: 10, page: 1 })
        .set(h.authHeader(primary.accessToken));
      if (okStatus(res.status, [200])) m.passed++;
      else m.failed++;
      expect(res.status).toBe(200);
    });
  });

  // ───────────────────────────── Match history + player data ─────────────────────────────
  describe('MatchHistory + MatchPlayerData', () => {
    const mHist = trackModule('match-history');
    const mPlayer = trackModule('match-player-data');
    let gameModeId: string | undefined;
    let matchId: string | undefined;

    it('resolves a game mode id for match create', async () => {
      const res = await request(h.server)
        .get('/gamemode/findall')
        .query({ limit: 5, page: 1 })
        .set(h.authHeader(primary.accessToken));
      const list = res.body?.data ?? res.body ?? [];
      const ids: string[] = (Array.isArray(list) ? list : [])
        .map((g: { _id?: unknown; id?: unknown }) =>
          String(g?._id ?? g?.id ?? ''),
        )
        .filter((id: string) => Types.ObjectId.isValid(id));
      // Settle needs an active score config for the mode (else 404).
      for (const id of ids) {
        const cfg = await h.connection
          .collection('scoreConfigs')
          .findOne(
            { gameMode: new Types.ObjectId(id) },
            { projection: { _id: 1 } },
          );
        if (cfg) {
          gameModeId = id;
          break;
        }
      }
      gameModeId = gameModeId ?? ids[0];
      if (gameModeId) mHist.passed++;
      else {
        mHist.skipped++;
        mHist.notes.push('no gamemode seed data');
      }
    });

    it('POST /match-history/create', async () => {
      if (!gameModeId) {
        mHist.skipped++;
        return;
      }
      const roomId = h.cleanup.makeRoomId('m1');
      const res = await request(h.server)
        .post('/match-history/create')
        .set(h.authHeader(primary.accessToken))
        .send({
          room_id: roomId,
          game_mode: gameModeId,
          started_at: new Date().toISOString(),
          room_type: 0,
          isPrivateRoom: false,
        });
      matchId = res.body?.match_id ? String(res.body.match_id) : undefined;
      if (matchId) h.cleanup.trackMatch(matchId);
      if (okStatus(res.status, [200, 201]) && matchId) mHist.passed++;
      else mHist.failed++;
      expect(okStatus(res.status, [200, 201])).toBe(true);
      expect(matchId).toBeDefined();
    });

    it('GET /match-history/find/:id', async () => {
      if (!matchId) {
        mHist.skipped++;
        return;
      }
      const res = await request(h.server)
        .get(`/match-history/find/${matchId}`)
        .set(h.authHeader(primary.accessToken));
      if (okStatus(res.status, [200])) mHist.passed++;
      else mHist.failed++;
      expect(res.status).toBe(200);
    });

    it('PATCH /match-history/update/:id', async () => {
      if (!matchId) {
        mHist.skipped++;
        return;
      }
      const res = await request(h.server)
        .patch(`/match-history/update/${matchId}`)
        .set(h.authHeader(primary.accessToken))
        .send({ status: 1, ended_at: new Date().toISOString() });
      if (okStatus(res.status, [200])) mHist.passed++;
      else mHist.failed++;
      expect(res.status).toBe(200);
    });

    it('PATCH /match-player-data/update (settle)', async () => {
      if (!matchId) {
        mPlayer.skipped++;
        return;
      }
      const res = await request(h.server)
        .patch('/match-player-data/update')
        .set(h.authHeader(primary.accessToken))
        .send({
          match_id: matchId,
          // Required for DriftDual / Eliminate; ignored by other modes.
          players: [
            {
              player_name: 'E2E Primary',
              playerId: primary.playerId,
              drift_score: 200,
              peak_drift_speed: 180,
              longest_drift_time: 5,
              equipped_avatar: 0,
              equipped_avatarFrame: 0,
            },
          ],
          position: 1,
          finish_time: 15,
          xp: 10,
          coins: 5,
          drift_score: 200,
          peak_drift_speed: 180,
          longest_drift_time: 5,
          dnf_reason: 0,
        });
      if (okStatus(res.status, [200])) mPlayer.passed++;
      else mPlayer.failed++;
      expect(res.status).toBe(200);
      expect(res.body?.scoreBoard).toBeDefined();
    });

    it('GET /match-player-data/user', async () => {
      const res = await request(h.server)
        .get('/match-player-data/user')
        .query({ room_type: 0, game_mode: 1 })
        .set(h.authHeader(primary.accessToken));
      if (okStatus(res.status, [200])) mPlayer.passed++;
      else mPlayer.failed++;
      expect(res.status).toBe(200);
    });

    it('GET /match-player-data/user-stats', async () => {
      const res = await request(h.server)
        .get('/match-player-data/user-stats')
        .query({ game_mode: 1, season: 0 })
        .set(h.authHeader(primary.accessToken));
      if (okStatus(res.status, [200])) mPlayer.passed++;
      else mPlayer.failed++;
      expect(res.status).toBe(200);
    });
  });

  // ───────────────────────────── Leaderboard ─────────────────────────────
  describe('Leaderboard', () => {
    const m = trackModule('leaderboard');

    it('GET /leaderboard/table', async () => {
      const modes = await request(h.server)
        .get('/gamemode/findall')
        .set(h.authHeader(primary.accessToken));
      const list = Array.isArray(modes.body?.data)
        ? modes.body.data
        : Array.isArray(modes.body)
          ? modes.body
          : [];
      const ranked =
        list.find(
          (g: { identity?: string }) =>
            g.identity === 'DriftDual' || g.identity === 'Eliminate',
        ) ?? list[0];
      const gameModeId = ranked?._id
        ? String(ranked._id)
        : ranked?.id
          ? String(ranked.id)
          : undefined;

      if (!gameModeId) {
        m.skipped++;
        m.notes.push('no ranked gamemode for leaderboard table');
        return;
      }

      const res = await request(h.server)
        .get('/leaderboard/table')
        .query({ gameMode: gameModeId, period: 1, global: true })
        .set(h.authHeader(primary.accessToken));
      if (okStatus(res.status, [200])) m.passed++;
      else m.failed++;
      expect(res.status).toBe(200);
    });

    // intentionally skip seed/reset — they mutate global boards
    it('skips leaderboard seed/reset to avoid global mutation', () => {
      m.skipped += 2;
      m.notes.push('seed/reset not called (shared data safety)');
    });
  });

  // ───────────────────────────── Friend ─────────────────────────────
  describe('FriendReq', () => {
    const m = trackModule('friend-req');

    // Sending a request is socket-only (`friend:request:send`, see friend-req-socket e2e).
    it('GET /friend-req/friend/requests?type=sent', async () => {
      const res = await request(h.server)
        .get('/friend-req/friend/requests')
        .query({ type: 'sent' })
        .set(h.authHeader(primary.accessToken));
      if (okStatus(res.status, [200])) m.passed++;
      else m.failed++;
      expect(res.status).toBe(200);
    });

    it('GET /friend-req/friend/requests?type=received', async () => {
      const res = await request(h.server)
        .get('/friend-req/friend/requests')
        .query({ type: 'received' })
        .set(h.authHeader(secondary.accessToken));
      if (okStatus(res.status, [200])) m.passed++;
      else m.failed++;
      expect(res.status).toBe(200);
    });

    it('GET /friend-req/friends/status', async () => {
      const res = await request(h.server)
        .get('/friend-req/friends/status')
        .set(h.authHeader(primary.accessToken));
      if (okStatus(res.status, [200])) m.passed++;
      else m.failed++;
      expect(res.status).toBe(200);
    });

    it('GET /friend-req/friend/remove/:friend_id', async () => {
      const res = await request(h.server)
        .get(`/friend-req/friend/remove/${secondary.playerId}`)
        .set(h.authHeader(primary.accessToken));
      if (okStatus(res.status, [200])) m.passed++;
      else m.failed++;
      expect(okStatus(res.status, [200, 400, 404])).toBe(true);
    });
  });

  // ───────────────────────────── Recent player ─────────────────────────────
  describe('RecentPlayer', () => {
    const m = trackModule('recent-player');

    it('GET /recent-player/list', async () => {
      const res = await request(h.server)
        .get('/recent-player/list')
        .set(h.authHeader(primary.accessToken));
      if (okStatus(res.status, [200])) m.passed++;
      else m.failed++;
      expect(res.status).toBe(200);
    });
  });

  // ───────────────────────────── Player level ─────────────────────────────
  describe('Playerlevel', () => {
    const m = trackModule('playerlevel');

    it('GET /playerlevel/findall', async () => {
      const res = await request(h.server)
        .get('/playerlevel/findall')
        .set(h.authHeader(primary.accessToken));
      if (okStatus(res.status, [200])) m.passed++;
      else m.failed++;
      expect(res.status).toBe(200);
    });
  });

  // ───────────────────────────── Inventory ─────────────────────────────
  // Inventory is created at signup; there is no create / find-by-id route.
  describe('PlayerInventory', () => {
    const m = trackModule('inventory');

    it('GET /inventory/user', async () => {
      const res = await request(h.server)
        .get('/inventory/user')
        .set(h.authHeader(primary.accessToken));
      if (okStatus(res.status, [200, 404])) m.passed++;
      else m.failed++;
      expect(okStatus(res.status, [200, 404])).toBe(true);
    });

    it('GET /inventory/profile/:playerId', async () => {
      const res = await request(h.server)
        .get(`/inventory/profile/${primary.playerId}`)
        .set(h.authHeader(primary.accessToken));
      if (okStatus(res.status, [200, 400, 404])) m.passed++;
      else m.failed++;
      expect(okStatus(res.status, [200, 400, 404])).toBe(true);
    });

    it('PATCH /inventory/user/update', async () => {
      const res = await request(h.server)
        .patch('/inventory/user/update')
        .set(h.authHeader(primary.accessToken))
        .send({ car_configs: [{ carAssetId: 1 }] });
      if (okStatus(res.status, [200, 400, 404])) m.passed++;
      else m.failed++;
      expect(okStatus(res.status, [200, 400, 404])).toBe(true);
    });

    // public seed may mutate shared data — skip
    it('skips inventory/seed (shared catalog safety)', () => {
      m.skipped++;
      m.notes.push('seed not called');
    });
  });

  // ───────────────────────────── Daily reward ─────────────────────────────
  describe('DailyReward', () => {
    const m = trackModule('reward');

    it('GET /reward/daily-reward', async () => {
      const res = await request(h.server)
        .get('/reward/daily-reward')
        .set(h.authHeader(primary.accessToken));
      if (okStatus(res.status, [200, 404])) m.passed++;
      else m.failed++;
      expect(okStatus(res.status, [200, 404])).toBe(true);
    });

    it('GET /reward/reward-progress', async () => {
      const res = await request(h.server)
        .get('/reward/reward-progress')
        .set(h.authHeader(primary.accessToken));
      if (okStatus(res.status, [200, 404])) m.passed++;
      else m.failed++;
      expect(okStatus(res.status, [200, 404])).toBe(true);
    });

    it('GET /reward/claim (may fail if already claimed / no campaign)', async () => {
      const res = await request(h.server)
        .get('/reward/claim')
        .query({ isBumper: false })
        .set(h.authHeader(primary.accessToken));
      if (okStatus(res.status, [200, 400, 404])) m.passed++;
      else m.failed++;
      expect(okStatus(res.status, [200, 400, 404])).toBe(true);
    });

    it('skips reward seed/reset (shared campaign safety)', () => {
      m.skipped += 2;
      m.notes.push('seed/reset not called');
    });
  });

  // ───────────────────────────── Player rank state ─────────────────────────────
  // Replaces the removed /rank-progress routes (rank history is server-written only).
  describe('PlayerRankState', () => {
    const m = trackModule('player-rank-state');

    it('GET /player-rank-state/user', async () => {
      const res = await request(h.server)
        .get('/player-rank-state/user')
        .set(h.authHeader(primary.accessToken));
      if (okStatus(res.status, [200])) m.passed++;
      else m.failed++;
      expect(res.status).toBe(200);
    });
  });

  // ───────────────────────────── Level progress ─────────────────────────────
  describe('LevelProgress', () => {
    const m = trackModule('level-progress');

    it('GET /level-progress/user/popup', async () => {
      const res = await request(h.server)
        .get('/level-progress/user/popup')
        .set(h.authHeader(primary.accessToken));
      if (okStatus(res.status, [200, 404])) m.passed++;
      else m.failed++;
      expect(okStatus(res.status, [200, 404])).toBe(true);
    });

    it('GET /level-progress/test is admin-only (403 for players)', async () => {
      const res = await request(h.server)
        .get('/level-progress/test')
        .set(h.authHeader(primary.accessToken));
      if (okStatus(res.status, [403])) m.passed++;
      else m.failed++;
      expect(okStatus(res.status, [403])).toBe(true);
    });
  });

  // ───────────────────────────── Achievement ─────────────────────────────
  // Achievement catalog and progress rows are server-owned; the client only reads its grouped view.
  describe('AchievementProgress', () => {
    const m = trackModule('achievement-progress');

    it('GET /achievement-progress/user', async () => {
      const res = await request(h.server)
        .get('/achievement-progress/user')
        .set(h.authHeader(primary.accessToken));
      if (okStatus(res.status, [200])) m.passed++;
      else m.failed++;
      expect(res.status).toBe(200);
    });
  });

  // ───────────────────────────── Store ─────────────────────────────
  describe('Store', () => {
    const m = trackModule('store');

    it('GET /store/list', async () => {
      const res = await request(h.server)
        .get('/store/list')
        .query({ assetType: AssetType.CAR_MODEL })
        .set(h.authHeader(primary.accessToken));
      if (okStatus(res.status, [200])) m.passed++;
      else m.failed++;
      expect(res.status).toBe(200);
    });

    it('GET /store/list without assetType → 400', async () => {
      const res = await request(h.server)
        .get('/store/list')
        .set(h.authHeader(primary.accessToken));
      if (okStatus(res.status, [400])) m.passed++;
      else m.failed++;
      expect(res.status).toBe(400);
    });
  });

  // ───────────────────────────── Auth gate ─────────────────────────────
  describe('Security: protected routes require JWT', () => {
    const m = trackModule('auth-guard');

    it('GET /user/search without token → 401', async () => {
      const res = await request(h.server).get('/user/search');
      if (res.status === 401) m.passed++;
      else m.failed++;
      expect(res.status).toBe(401);
    });

    it('GET /store/list without token → 401', async () => {
      const res = await request(h.server).get('/store/list');
      if (res.status === 401) m.passed++;
      else m.failed++;
      expect(res.status).toBe(401);
    });
  });
});
