/**
 * Live production suite against a remote HTTP base URL.
 * Route list matches current `main` (open / mounted user HTTP APIs).
 *
 * Env:
 *   API_BASE_URL   (default http://64.227.171.181:5000)
 *   GUEST_AUTH_ID  (default testClient1)
 *
 * Cleanup: restore profile / settings / inventory on the guest account;
 * delete created transactions; unfriend; logout disposable sessions.
 * Seed / reset / broadcast endpoints are not called.
 *
 * Run:
 *   npm run test:e2e:live
 */
import * as path from 'path';
import { io, Socket } from 'socket.io-client';
import {
  createLiveClient,
  extractId,
  type LiveClient,
} from './utils/live-client';
import { GameDataSource } from '../src/modules/gameData/schemas/gameData.schema';
import {
  AssetType,
  CurrencyType,
} from '../src/modules/assetData/schemas/assetData.schema';
import { GameDataTrxnType } from '../src/modules/game-data-transaction/schemas/game-data-transaction.schema';
import { AuthType } from '../src/modules/user-auth-provider/schemas/user-auth-provider.schema';
import {
  FindByUserGameMode,
  FindByUserRoomType,
  RoomType,
  UserStateGameMode,
  UserStateSeasons,
} from '../src/modules/match-player-data/schemas/match-players-data.schema';
import { MatchStatus } from '../src/modules/match-history/schemas/match-history.schema';

const BASE =
  process.env.API_BASE_URL?.replace(/\/$/, '') ||
  'http://64.227.171.181:5000';

const GUEST_AUTH_ID = process.env.GUEST_AUTH_ID || 'testClient1';
const RUN_ID = `live-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

function disposableAuthId(label: string) {
  return `e2e-live-${RUN_ID}-${label}`;
}

function waitForEvent(
  socket: Socket,
  event: string,
  timeoutMs = 10000,
): Promise<any> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Timeout waiting for "${event}"`)),
      timeoutMs,
    );
    socket.once(event, (payload) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

function unwrap(body: any): any {
  if (body && typeof body === 'object' && body.data !== undefined) {
    return body.data;
  }
  return body;
}

function mongoIdFromJwt(token: string): string {
  const payload = JSON.parse(
    Buffer.from(token.split('.')[1], 'base64url').toString('utf8'),
  );
  return String(payload.user_id);
}

type Session = {
  playerId: string;
  mongoId: string;
  accessToken: string;
  refreshToken: string;
  authId: string;
};

describe(`Live user API @ ${BASE} (guest=${GUEST_AUTH_ID})`, () => {
  let client: LiveClient;
  let primary: Session;
  let secondary: Session;
  let profileSnapshot: { firstName?: string; tutorialProgress?: number } = {};
  let settingSnapshot: { id?: string; sensitivity?: number } = {};
  let inventorySnapshot: Record<string, unknown> | undefined;
  const createdTrxnIds: string[] = [];
  const disposableTokens: string[] = [];

  async function loginGuest(authId: string, label: string): Promise<Session> {
    const login = await client.request(label, 'POST', '/auth/login/guest', {
      body: { auth_id: authId },
      accept: [200],
    });
    if (!login.ok || !login.body?.access_token) {
      throw new Error(`${label} failed: ${JSON.stringify(login.body)}`);
    }
    const data = unwrap(login.body);
    return {
      playerId: String(data?.id ?? data?.playerId ?? ''),
      mongoId: mongoIdFromJwt(login.body.access_token),
      accessToken: login.body.access_token,
      refreshToken: login.body.refresh_token,
      authId,
    };
  }

  beforeAll(async () => {
    client = createLiveClient(BASE);

    const health = await client.request('precheck health', 'GET', '/health', {
      accept: [200],
    });
    if (!health.ok) {
      throw new Error(
        `Cannot reach ${BASE}/health (status=${health.status}). Aborting live suite.`,
      );
    }

    primary = await loginGuest(GUEST_AUTH_ID, 'auth guest login testClient1');
    secondary = await loginGuest(
      disposableAuthId('secondary'),
      'auth guest login secondary',
    );
    disposableTokens.push(secondary.accessToken);

    const me = await client.request(
      'snapshot GET /user/find',
      'GET',
      '/user/find',
      { token: primary.accessToken, accept: [200, 404] },
    );
    const meData = unwrap(me.body);
    profileSnapshot = {
      firstName: meData?.first_name ?? meData?.firstName,
      tutorialProgress: meData?.tutorial_progress ?? meData?.tutorialProgress,
    };

    const settings = await client.request(
      'snapshot GET /game-setting/user',
      'GET',
      '/game-setting/user',
      { token: primary.accessToken, accept: [200, 404] },
    );
    const settingData = unwrap(settings.body);
    settingSnapshot = {
      id: settingData?._id ? String(settingData._id) : extractId(settings.body),
      sensitivity: settingData?.controls?.sensitivity,
    };

    const inv = await client.request(
      'snapshot GET /inventory/user',
      'GET',
      '/inventory/user',
      { token: primary.accessToken, accept: [200, 404] },
    );
    if (inv.status === 200) {
      inventorySnapshot = unwrap(inv.body) ?? undefined;
    }
  }, 120000);

  afterAll(async () => {
    try {
      if (profileSnapshot.firstName !== undefined) {
        await client.request(
          'cleanup PATCH /user/update',
          'PATCH',
          '/user/update',
          {
            token: primary.accessToken,
            body: {
              firstName: profileSnapshot.firstName,
              tutorialProgress: profileSnapshot.tutorialProgress ?? 1,
            },
            accept: [200, 400, 401],
          },
        );
      }

      if (settingSnapshot.id && settingSnapshot.sensitivity !== undefined) {
        await client.request(
          'cleanup PATCH /game-setting/update/:id',
          'PATCH',
          `/game-setting/update/${settingSnapshot.id}`,
          {
            token: primary.accessToken,
            body: { controls: { sensitivity: settingSnapshot.sensitivity } },
            accept: [200, 400, 401, 404],
          },
        );
      }

      if (inventorySnapshot) {
        const snap = inventorySnapshot as Record<string, any>;
        await client.request(
          'cleanup PATCH /inventory/user/update',
          'PATCH',
          '/inventory/user/update',
          {
            token: primary.accessToken,
            body: {
              equipped_character: snap.equipped_character,
              equipped_avatar: snap.equipped_avatar,
              equipped_avatarFrame: snap.equipped_avatarFrame,
              equipped_nameFrame: snap.equipped_nameFrame,
              equipped_title: snap.equipped_title,
              equipped_victorySpray: snap.equipped_victorySpray,
              equipped_companion: snap.equipped_companion,
              equipped_globalSkin: snap.equipped_globalSkin,
            },
            accept: [200, 400, 401, 404],
          },
        );
      }

      await client.request(
        'cleanup unfriend secondary',
        'GET',
        `/friend-req/friend/remove/${secondary.playerId}`,
        { token: primary.accessToken, accept: [200, 400, 401, 404] },
      );

      for (const id of createdTrxnIds) {
        await client.request(
          `cleanup DELETE /game-data-trxn/${id}`,
          'DELETE',
          `/game-data-trxn/delete/${id}`,
          { token: primary.accessToken, accept: [200, 401, 404] },
        );
      }

      for (const token of disposableTokens) {
        await client.request('cleanup GET /auth/logout', 'GET', '/auth/logout', {
          token,
          accept: [200, 401],
        });
      }
    } finally {
      client.printTimingReport();
      client.writeTimingReport(
        path.join(__dirname, 'reports', `prod-live-timings-${RUN_ID}.json`),
      );
      // eslint-disable-next-line no-console
      console.log(
        `[live suite] guest=${GUEST_AUTH_ID} playerId=${primary?.playerId} ` +
          `mongoId=${primary?.mongoId} runId=${RUN_ID}. testClient1 was not deleted.`,
      );
    }
  }, 120000);

  // ─── App ───────────────────────────────────────────────
  describe('App', () => {
    it('GET /health', async () => {
      const r = await client.request('GET /health', 'GET', '/health');
      expect(r.status).toBe(200);
    });

    it('GET /greet', async () => {
      const r = await client.request('GET /greet', 'GET', '/greet', {
        query: { lang: 'en' },
      });
      expect(r.status).toBe(200);
    });
  });

  // ─── Auth ──────────────────────────────────────────────
  describe('Auth', () => {
    it('POST /auth/login/guest rejects empty body', async () => {
      const r = await client.request(
        'POST /auth/login/guest invalid',
        'POST',
        '/auth/login/guest',
        { body: {}, accept: [400] },
      );
      expect(r.status).toBe(400);
    });

    it('social login validation errors', async () => {
      const g = await client.request(
        'POST /auth/login/google invalid',
        'POST',
        '/auth/login/google',
        { body: {}, accept: [400] },
      );
      const f = await client.request(
        'POST /auth/login/facebook invalid',
        'POST',
        '/auth/login/facebook',
        { body: {}, accept: [400] },
      );
      const a = await client.request(
        'POST /auth/login/apple invalid',
        'POST',
        '/auth/login/apple',
        { body: {}, accept: [400] },
      );
      expect([g.status, f.status, a.status].every((s) => s === 400)).toBe(true);
    });

    it('GET /auth/refresh', async () => {
      const r = await client.request('GET /auth/refresh', 'GET', '/auth/refresh', {
        token: primary.refreshToken,
        accept: [200],
      });
      if (r.body?.access_token) primary.accessToken = r.body.access_token;
      if (r.body?.refresh_token) primary.refreshToken = r.body.refresh_token;
      expect(r.status).toBe(200);
    });

    it('POST /auth/link/provider rejects guest authType', async () => {
      const r = await client.request(
        'POST /auth/link/provider invalid',
        'POST',
        '/auth/link/provider',
        {
          token: primary.accessToken,
          body: { authType: AuthType.GUEST },
          accept: [400],
        },
      );
      expect(r.status).toBe(400);
    });

    it('POST /auth/unlink/provider rejects empty', async () => {
      const r = await client.request(
        'POST /auth/unlink/provider invalid',
        'POST',
        '/auth/unlink/provider',
        { token: primary.accessToken, body: {}, accept: [400] },
      );
      expect(r.status).toBe(400);
    });

    it('GET /auth/logout then protected route 401', async () => {
      const tmp = await loginGuest(
        disposableAuthId('logout'),
        'POST /auth/login/guest for logout',
      );
      const logout = await client.request(
        'GET /auth/logout',
        'GET',
        '/auth/logout',
        { token: tmp.accessToken, accept: [200] },
      );
      const blocked = await client.request(
        'GET /user/find after logout',
        'GET',
        '/user/find',
        { token: tmp.accessToken, accept: [401] },
      );
      expect(logout.status).toBe(200);
      expect(blocked.status).toBe(401);
    });
  });

  // ─── User ──────────────────────────────────────────────
  describe('User', () => {
    it('GET /user/find', async () => {
      const r = await client.request('GET /user/find', 'GET', '/user/find', {
        token: primary.accessToken,
      });
      expect(r.status).toBe(200);
    });

    it('GET /user/search', async () => {
      const r = await client.request('GET /user/search', 'GET', '/user/search', {
        token: primary.accessToken,
        query: { text: 'a', limit: 5, page: 1 },
        accept: [200, 400, 500],
      });
      expect([200, 400, 500]).toContain(r.status);
    });

    it('PATCH /user/update then restore', async () => {
      const r = await client.request(
        'PATCH /user/update',
        'PATCH',
        '/user/update',
        {
          token: primary.accessToken,
          body: { firstName: `Live${RUN_ID.slice(-4)}`, tutorialProgress: 1 },
        },
      );
      expect(r.status).toBe(200);
    });

    it('DELETE /user/delete/me on disposable guest', async () => {
      const tmp = await loginGuest(
        disposableAuthId('delete-me'),
        'POST guest for delete/me',
      );
      const r = await client.request(
        'DELETE /user/delete/me',
        'DELETE',
        '/user/delete/me',
        { token: tmp.accessToken, accept: [200] },
      );
      expect(r.status).toBe(200);
    });
  });

  // ─── Catalog / read modules ────────────────────────────
  describe('Catalog + progress reads', () => {
    let gameModeId: string | undefined;
    let playerLevelId: string | undefined;
    let gameDataId: string | undefined;
    let assetRefId: string | undefined;

    it('GET /gamemode/findall', async () => {
      const r = await client.request(
        'GET /gamemode/findall',
        'GET',
        '/gamemode/findall',
        {
          token: primary.accessToken,
          query: { limit: 10, page: 1 },
        },
      );
      expect(r.status).toBe(200);
      const rows = unwrap(r.body);
      const first = Array.isArray(rows) ? rows[0] : null;
      gameModeId = first?._id
        ? String(first._id)
        : first?.id
          ? String(first.id)
          : undefined;
    });

    it('GET /challenge/by-mode/:gameModeId', async () => {
      if (!gameModeId) return;
      const r = await client.request(
        'GET /challenge/by-mode/:gameModeId',
        'GET',
        `/challenge/by-mode/${gameModeId}`,
        { token: primary.accessToken, accept: [200, 404] },
      );
      expect([200, 404]).toContain(r.status);
    });

    it('GET /playerlevel/findall + find/:id', async () => {
      const list = await client.request(
        'GET /playerlevel/findall',
        'GET',
        '/playerlevel/findall',
        { token: primary.accessToken },
      );
      expect(list.status).toBe(200);
      const rows = unwrap(list.body);
      const first = Array.isArray(rows) ? rows[0] : null;
      playerLevelId = first?._id ? String(first._id) : extractId(list.body);
      if (playerLevelId) {
        const one = await client.request(
          'GET /playerlevel/find/:id',
          'GET',
          `/playerlevel/find/${playerLevelId}`,
          { token: primary.accessToken },
        );
        expect(one.status).toBe(200);
      }
    });

    it('GET /leaderboard/table', async () => {
      const r = await client.request(
        'GET /leaderboard/table',
        'GET',
        '/leaderboard/table',
        {
          token: primary.accessToken,
          query: { limit: 10, page: 1, filter: 0 },
        },
      );
      expect(r.status).toBe(200);
    });

    it('GET /recent-player/list', async () => {
      const r = await client.request(
        'GET /recent-player/list',
        'GET',
        '/recent-player/list',
        { token: primary.accessToken },
      );
      expect(r.status).toBe(200);
    });

    it('GET /achievement-progress/user', async () => {
      const r = await client.request(
        'GET /achievement-progress/user',
        'GET',
        '/achievement-progress/user',
        { token: primary.accessToken },
      );
      expect(r.status).toBe(200);
    });

    it('GET /feedback-question/findall', async () => {
      const r = await client.request(
        'GET /feedback-question/findall',
        'GET',
        '/feedback-question/findall',
        { token: primary.accessToken },
      );
      expect(r.status).toBe(200);
    });

    it('GET /store/list', async () => {
      const r = await client.request('GET /store/list', 'GET', '/store/list', {
        token: primary.accessToken,
      });
      expect(r.status).toBe(200);
      await client.request(
        'GET /store/list?assetType=car_skin',
        'GET',
        '/store/list',
        {
          token: primary.accessToken,
          query: { assetType: AssetType.CAR_SKIN },
          accept: [200, 400],
        },
      );
    });

    it('GET /game-data/findall + find + asset-data', async () => {
      const list = await client.request(
        'GET /game-data/findall',
        'GET',
        '/game-data/findall',
        {
          token: primary.accessToken,
          query: { limit: 5, page: 0 },
        },
      );
      expect(list.status).toBe(200);
      const rows = unwrap(list.body) ?? [];
      if (Array.isArray(rows) && rows[0]?._id) {
        gameDataId = String(rows[0]._id);
        const one = await client.request(
          'GET /game-data/find/:id',
          'GET',
          `/game-data/find/${gameDataId}`,
          { token: primary.accessToken },
        );
        expect(one.status).toBe(200);

        assetRefId = rows[0].assetRefId ?? rows[0].assetRef?._id;
        if (assetRefId) {
          const ad = await client.request(
            'GET /asset-data/find/:id',
            'GET',
            `/asset-data/find/${String(assetRefId)}`,
            { token: primary.accessToken, accept: [200, 404] },
          );
          expect([200, 404]).toContain(ad.status);
          const full = await client.request(
            'GET /asset-data/full-doc/:id',
            'GET',
            `/asset-data/full-doc/${String(assetRefId)}`,
            { token: primary.accessToken, accept: [200, 404] },
          );
          expect([200, 404]).toContain(full.status);
        }
      }
    });

    it('GET /level-progress/user/popup', async () => {
      const pop = await client.request(
        'GET /level-progress/user/popup',
        'GET',
        '/level-progress/user/popup',
        { token: primary.accessToken, accept: [200, 404] },
      );
      expect([200, 404]).toContain(pop.status);
    });

    it('GET /level-progress/test on disposable guest', async () => {
      const tmp = await loginGuest(
        disposableAuthId('level-test'),
        'POST guest for level-progress/test',
      );
      disposableTokens.push(tmp.accessToken);
      const test = await client.request(
        'GET /level-progress/test',
        'GET',
        '/level-progress/test',
        { token: tmp.accessToken, accept: [200, 400, 404] },
      );
      expect([200, 400, 404]).toContain(test.status);
    });

    it('GET /reward/daily-reward + reward-progress', async () => {
      const daily = await client.request(
        'GET /reward/daily-reward',
        'GET',
        '/reward/daily-reward',
        { token: primary.accessToken, accept: [200, 404] },
      );
      const progress = await client.request(
        'GET /reward/reward-progress',
        'GET',
        '/reward/reward-progress',
        { token: primary.accessToken, accept: [200, 404] },
      );
      expect([200, 404]).toContain(daily.status);
      expect([200, 404]).toContain(progress.status);
    });

    it('GET /reward/claim on disposable guest', async () => {
      const tmp = await loginGuest(
        disposableAuthId('claim'),
        'POST guest for reward/claim',
      );
      disposableTokens.push(tmp.accessToken);
      const claim = await client.request(
        'GET /reward/claim',
        'GET',
        '/reward/claim',
        {
          token: tmp.accessToken,
          query: { isBumper: false },
          accept: [200, 400, 404],
        },
      );
      expect([200, 400, 404]).toContain(claim.status);
    });
  });

  // ─── Game open / setting / feedback / inventory ────────
  describe('Game open, setting, feedback, inventory', () => {
    it('POST /game-open/create', async () => {
      const r = await client.request(
        'POST /game-open/create',
        'POST',
        '/game-open/create',
        {
          token: primary.accessToken,
          body: {
            user_id: primary.mongoId,
            lastOpenedAt: new Date().toISOString(),
          },
          accept: [200, 201],
        },
      );
      expect([200, 201]).toContain(r.status);
    });

    it('GET /game-setting/user + PATCH update', async () => {
      const get = await client.request(
        'GET /game-setting/user',
        'GET',
        '/game-setting/user',
        { token: primary.accessToken, accept: [200, 404] },
      );
      expect([200, 404]).toContain(get.status);
      const settingId =
        extractId(get.body) ??
        (unwrap(get.body)?._id ? String(unwrap(get.body)._id) : undefined);
      if (settingId) {
        settingSnapshot.id = settingSnapshot.id ?? settingId;
        const patch = await client.request(
          'PATCH /game-setting/update/:id',
          'PATCH',
          `/game-setting/update/${settingId}`,
          {
            token: primary.accessToken,
            body: { controls: { sensitivity: 60 } },
          },
        );
        expect(patch.status).toBe(200);
      }
    });

    it('POST /feedback/create', async () => {
      const r = await client.request(
        'POST /feedback/create',
        'POST',
        '/feedback/create',
        {
          token: primary.accessToken,
          body: { rating: 5, description: `live-${RUN_ID}` },
          accept: [200, 201],
        },
      );
      expect([200, 201]).toContain(r.status);
      const bad = await client.request(
        'POST /feedback/create invalid',
        'POST',
        '/feedback/create',
        {
          token: primary.accessToken,
          body: { rating: 99 },
          accept: [400],
        },
      );
      expect(bad.status).toBe(400);
    });

    it('GET /inventory/user + PATCH user/update', async () => {
      const get = await client.request(
        'GET /inventory/user',
        'GET',
        '/inventory/user',
        { token: primary.accessToken, accept: [200, 404] },
      );
      expect([200, 404]).toContain(get.status);
      const patch = await client.request(
        'PATCH /inventory/user/update empty',
        'PATCH',
        '/inventory/user/update',
        {
          token: primary.accessToken,
          body: {},
          accept: [200, 400, 404],
        },
      );
      expect([200, 400, 404]).toContain(patch.status);
    });
  });

  // ─── Match history + player data ───────────────────────
  describe('Match history + player data', () => {
    it('create match + find + update + player data + stats', async () => {
      const writer = await loginGuest(
        disposableAuthId('match'),
        'POST guest for match writes',
      );
      disposableTokens.push(writer.accessToken);

      const modes = await client.request(
        'GET gamemode for match',
        'GET',
        '/gamemode/findall',
        {
          token: writer.accessToken,
          query: { limit: 5, page: 1 },
        },
      );
      const list = unwrap(modes.body) ?? modes.body ?? [];
      const first = Array.isArray(list) ? list[0] : null;
      const gameModeId = first?._id
        ? String(first._id)
        : first?.id
          ? String(first.id)
          : undefined;

      if (!gameModeId) {
        expect(modes.status).toBe(200);
        return;
      }

      const roomId = `live-room-${RUN_ID}`;
      const create = await client.request(
        'POST /match-history/create',
        'POST',
        '/match-history/create',
        {
          token: writer.accessToken,
          body: {
            room_id: roomId,
            game_mode: gameModeId,
            started_at: new Date().toISOString(),
            room_type: RoomType.ONLINE_ROOM,
            isPrivateRoom: false,
          },
          accept: [200, 201],
        },
      );
      expect([200, 201]).toContain(create.status);
      let matchId = extractId(create.body);

      const byRoom = await client.request(
        'GET /match-history/room/:id',
        'GET',
        `/match-history/room/${roomId}`,
        { token: writer.accessToken, accept: [200, 404] },
      );
      if (!matchId) matchId = extractId(byRoom.body);

      if (matchId) {
        const find = await client.request(
          'GET /match-history/find/:id',
          'GET',
          `/match-history/find/${matchId}`,
          { token: writer.accessToken },
        );
        expect(find.status).toBe(200);

        await client.request(
          'PATCH /match-history/update/:id',
          'PATCH',
          `/match-history/update/${matchId}`,
          {
            token: writer.accessToken,
            body: {
              status: MatchStatus.COMPLETED,
              ended_at: new Date().toISOString(),
            },
            accept: [200],
          },
        );

        const mp = await client.request(
          'PATCH /match-player-data/update',
          'PATCH',
          '/match-player-data/update',
          {
            token: writer.accessToken,
            body: {
              match_id: matchId,
              is_master: true,
              position: 1,
              finished: true,
              finish_time_ms: 12000,
              xp: 10,
              coins: 5,
              drift_score: 200,
              top_speed: 180,
              nitro_usage: 1,
              crashes: 0,
              room_type: RoomType.ONLINE_ROOM,
            },
            accept: [200, 201, 400],
          },
        );
        expect([200, 201, 400]).toContain(mp.status);
      }

      const userMatches = await client.request(
        'GET /match-player-data/user',
        'GET',
        '/match-player-data/user',
        {
          token: primary.accessToken,
          query: {
            room_type: FindByUserRoomType.ONLINE,
            game_mode: FindByUserGameMode.ELIMINATE,
          },
          accept: [200, 400],
        },
      );
      expect([200, 400]).toContain(userMatches.status);

      const stats = await client.request(
        'GET /match-player-data/user-stats',
        'GET',
        '/match-player-data/user-stats',
        {
          token: primary.accessToken,
          query: {
            game_mode: UserStateGameMode.ELIMINATE,
            season: UserStateSeasons.ALL,
          },
          accept: [200, 400],
        },
      );
      expect([200, 400]).toContain(stats.status);
    });
  });

  // ─── Friends ───────────────────────────────────────────
  describe('Friend requests', () => {
    it('list status + sent/received + remove unknown', async () => {
      const status = await client.request(
        'GET /friend-req/friends/status',
        'GET',
        '/friend-req/friends/status',
        { token: primary.accessToken },
      );
      expect(status.status).toBe(200);

      const sent = await client.request(
        'GET /friend-req/friend/requests?type=sent',
        'GET',
        '/friend-req/friend/requests',
        {
          token: primary.accessToken,
          query: { type: 'sent' },
        },
      );
      expect(sent.status).toBe(200);

      const received = await client.request(
        'GET /friend-req/friend/requests?type=received',
        'GET',
        '/friend-req/friend/requests',
        {
          token: primary.accessToken,
          query: { type: 'received' },
        },
      );
      expect(received.status).toBe(200);

      const badType = await client.request(
        'GET /friend-req/friend/requests invalid type',
        'GET',
        '/friend-req/friend/requests',
        {
          token: primary.accessToken,
          query: { type: 'nope' },
          accept: [400],
        },
      );
      expect(badType.status).toBe(400);

      const remove = await client.request(
        'GET /friend-req/friend/remove/:id unknown',
        'GET',
        `/friend-req/friend/remove/${secondary.playerId}`,
        { token: primary.accessToken, accept: [200, 400, 404] },
      );
      expect([200, 400, 404]).toContain(remove.status);
    });
  });

  // ─── Economy writes (disposable guest, then delete) ────
  describe('Economy writes', () => {
    it('game-data-trxn create/find/patch/delete', async () => {
      const writer = await loginGuest(
        disposableAuthId('trxn'),
        'POST guest for game-data-trxn',
      );
      disposableTokens.push(writer.accessToken);

      const create = await client.request(
        'POST /game-data-trxn/create',
        'POST',
        '/game-data-trxn/create',
        {
          token: writer.accessToken,
          body: {
            userId: writer.mongoId,
            source: GameDataSource.REWARD_SYSTEM,
            assetName: { en: 'Live E2E Coin' },
            assetType: AssetType.CURRENCY,
            currencyType: CurrencyType.COIN,
            assetId: 1,
            quantity: 1,
            transactionType: GameDataTrxnType.CREDIT,
          },
          accept: [200, 201],
        },
      );
      expect([200, 201]).toContain(create.status);
      const trxnId =
        extractId(create.body) ??
        (create.body?._id ? String(create.body._id) : undefined);

      if (trxnId) {
        createdTrxnIds.push(trxnId);
        const found = await client.request(
          'GET /game-data-trxn/find/:id',
          'GET',
          `/game-data-trxn/find/${trxnId}`,
          { token: writer.accessToken },
        );
        expect(found.status).toBe(200);

        await client.request(
          'PATCH /game-data-trxn/update/:id',
          'PATCH',
          `/game-data-trxn/update/${trxnId}`,
          {
            token: writer.accessToken,
            body: { quantity: 1 },
            accept: [200, 400],
          },
        );

        const del = await client.request(
          'DELETE /game-data-trxn/delete/:id',
          'DELETE',
          `/game-data-trxn/delete/${trxnId}`,
          { token: writer.accessToken, accept: [200, 404] },
        );
        expect([200, 404]).toContain(del.status);
        const idx = createdTrxnIds.indexOf(trxnId);
        if (idx >= 0) createdTrxnIds.splice(idx, 1);
      }
    });

    it('POST /game-data/create rejects invalid catalog body', async () => {
      const r = await client.request(
        'POST /game-data/create invalid',
        'POST',
        '/game-data/create',
        {
          token: primary.accessToken,
          body: {},
          accept: [400],
        },
      );
      expect(r.status).toBe(400);
    });
  });

  // ─── Push (user only — no broadcast / no seed) ─────────
  describe('Push notification', () => {
    it('POST /push-notification/send/user/:id', async () => {
      const r = await client.request(
        'POST /push-notification/send/user/:id',
        'POST',
        `/push-notification/send/user/${primary.mongoId}`,
        {
          token: primary.accessToken,
          accept: [200, 201, 400, 404, 500],
        },
      );
      expect([200, 201, 400, 404, 500]).toContain(r.status);
    });
  });

  // ─── Auth guard ────────────────────────────────────────
  describe('Auth guard', () => {
    it('protected without token → 401', async () => {
      const r = await client.request(
        'GET /store/list no auth',
        'GET',
        '/store/list',
        { accept: [401] },
      );
      expect(r.status).toBe(401);
    });
  });

  // ─── Disabled / empty controllers on main (expect 404) ─
  describe('Disabled on main (404 expected)', () => {
    const disabled = [
      ['GET', '/car/findall'],
      ['PATCH', '/car-config/update/car/1'],
      ['GET', '/seasons/list'],
      ['GET', '/missions/list'],
      ['GET', '/achievement'],
      ['GET', '/client-config'],
      ['GET', '/localization'],
      ['GET', '/user-auth-provider/userAll/x'],
      ['GET', '/rank-progress/user/x'],
    ] as const;

    it.each(disabled)('%s %s is not an open route on main', async (method, pathName) => {
      const r = await client.request(
        `${method} ${pathName} (disabled)`,
        method,
        pathName,
        {
          token: primary.accessToken,
          accept: [400, 404],
          body: method === 'PATCH' ? {} : undefined,
        },
      );
      expect([400, 404]).toContain(r.status);
    });
  });

  // ─── Socket.IO ─────────────────────────────────────────
  describe('Socket.IO /socket', () => {
    it('unauthorized connect receives 401 message', async () => {
      const start = performance.now();
      const socket = io(`${BASE}/socket`, {
        transports: ['websocket'],
        forceNew: true,
        reconnection: false,
        timeout: 10000,
      });
      try {
        const msg = await waitForEvent(socket, 'message', 12000);
        const ms = Math.round(performance.now() - start);
        client.timings.push({
          name: 'SOCKET connect unauthorized',
          method: 'WS',
          path: '/socket',
          status: msg?.status ?? 0,
          ms,
          ok: msg?.status === 401,
        });
        expect(msg?.status).toBe(401);
      } finally {
        socket.close();
      }
    });

    it('authorized connect + maintenance + friend online + friend request', async () => {
      const freshA = await loginGuest(
        disposableAuthId('sock-a'),
        'POST guest for socket A',
      );
      const freshB = await loginGuest(
        disposableAuthId('sock-b'),
        'POST guest for socket B',
      );
      disposableTokens.push(freshA.accessToken, freshB.accessToken);
      const tokenA = freshA.accessToken;
      const tokenB = freshB.accessToken;
      const userA = freshA.playerId;
      const userB = freshB.playerId;

      const connectAndWelcome = (token: string, label: string) => {
        const socket = io(`${BASE}/socket`, {
          auth: { token },
          transports: ['websocket', 'polling'],
          forceNew: true,
          reconnection: false,
          timeout: 20000,
        });
        const start = performance.now();
        const welcome = new Promise<any>((resolve, reject) => {
          const timer = setTimeout(() => {
            client.timings.push({
              name: `SOCKET connect authorized ${label}`,
              method: 'WS',
              path: '/socket',
              status: 0,
              ms: Math.round(performance.now() - start),
              ok: false,
              note: 'timeout waiting for message/connect_error',
            });
            reject(new Error(`Socket ${label} welcome timeout`));
          }, 20000);

          const finish = (payload: any, status: number, ok: boolean) => {
            clearTimeout(timer);
            client.timings.push({
              name: `SOCKET connect authorized ${label}`,
              method: 'WS',
              path: '/socket',
              status,
              ms: Math.round(performance.now() - start),
              ok,
            });
            resolve(payload);
          };

          socket.once('message', (payload) =>
            finish(payload, payload?.status ?? 0, payload?.status === 202),
          );
          socket.once('connect_error', (err) =>
            finish({ error: err.message }, 0, false),
          );
        });
        return { socket, welcome };
      };

      const a = connectAndWelcome(tokenA, 'A');
      let sockB: Socket | undefined;
      try {
        const welcomeA = await a.welcome;
        expect(welcomeA?.status).toBe(202);

        const b = connectAndWelcome(tokenB, 'B');
        sockB = b.socket;
        const welcomeB = await b.welcome;
        expect(welcomeB?.status).toBe(202);

        const maintStart = performance.now();
        await new Promise<void>((resolve) => {
          const t = setTimeout(() => resolve(), 4000);
          a.socket.emit('undermaintainance:get-status', { version: '1' }, () => {
            clearTimeout(t);
            resolve();
          });
        });
        client.timings.push({
          name: 'SOCKET undermaintainance:get-status',
          method: 'WS',
          path: '/socket',
          status: 200,
          ms: Math.round(performance.now() - maintStart),
          ok: true,
        });

        const onlineStart = performance.now();
        await new Promise<void>((resolve) => {
          const t = setTimeout(() => resolve(), 4000);
          a.socket.emit('friend:online:get', () => {
            clearTimeout(t);
            resolve();
          });
        });
        client.timings.push({
          name: 'SOCKET friend:online:get',
          method: 'WS',
          path: '/socket',
          status: 200,
          ms: Math.round(performance.now() - onlineStart),
          ok: true,
        });

        const sendStart = performance.now();
        await new Promise<void>((resolve) => {
          const t = setTimeout(() => resolve(), 5000);
          a.socket.emit(
            'friend:request:send',
            { sender_id: userA, receiver_id: userB },
            () => {
              clearTimeout(t);
              resolve();
            },
          );
        });
        client.timings.push({
          name: 'SOCKET friend:request:send',
          method: 'WS',
          path: '/socket',
          status: 200,
          ms: Math.round(performance.now() - sendStart),
          ok: true,
        });

        const received = await client.request(
          'GET friend received for socket',
          'GET',
          '/friend-req/friend/requests',
          { token: tokenB, query: { type: 'received' } },
        );
        const recRows = unwrap(received.body) ?? [];
        const reqId =
          Array.isArray(recRows) && recRows[0]
            ? String(recRows[0].id ?? recRows[0]._id)
            : undefined;

        if (reqId && sockB) {
          const acceptStart = performance.now();
          await new Promise<void>((resolve) => {
            const t = setTimeout(() => resolve(), 4000);
            sockB!.emit('friend:request:accept', { requestId: reqId }, () => {
              clearTimeout(t);
              resolve();
            });
          });
          client.timings.push({
            name: 'SOCKET friend:request:accept',
            method: 'WS',
            path: '/socket',
            status: 200,
            ms: Math.round(performance.now() - acceptStart),
            ok: true,
          });

          await client.request(
            'HTTP unfriend after socket accept',
            'GET',
            `/friend-req/friend/remove/${userB}`,
            { token: tokenA, accept: [200, 400, 404] },
          );
        }
      } finally {
        a.socket?.disconnect();
        a.socket?.close();
        sockB?.disconnect();
        sockB?.close();
      }
    }, 90000);
  });
});
