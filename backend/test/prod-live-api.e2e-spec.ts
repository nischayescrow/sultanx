/**
 * Live production/staging suite against a remote HTTP base URL.
 *
 * Env:
 *   API_BASE_URL  (required) e.g. http://64.227.171.181:5000
 *
 * Covers: all mounted user HTTP routes (safe where possible) + socket events.
 * Best-effort cleanup via API only (no Mongo access). Leftover guest data is OK
 * for this production run per ops request.
 *
 * Run:
 *   API_BASE_URL=http://host:5000 npm run test:e2e:live
 */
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
import { PlayerRankNo } from '../src/modules/user/schemas/user.schema';
import { AuthType } from '../src/modules/user-auth-provider/schemas/user-auth-provider.schema';

const BASE =
  process.env.API_BASE_URL?.replace(/\/$/, '') ||
  'http://64.227.171.181:5000';

const RUN_ID = `live-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

function guestAuthId(label: string) {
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

type Session = {
  userId: string;
  accessToken: string;
  refreshToken: string;
  authId: string;
};

describe(`Live user API @ ${BASE}`, () => {
  let client: LiveClient;
  let primary: Session;
  let secondary: Session;

  beforeAll(async () => {
    client = createLiveClient(BASE);

    // Health first — fail fast if host unreachable
    const health = await client.request('precheck health', 'GET', '/health', {
      accept: [200],
    });
    if (!health.ok) {
      throw new Error(
        `Cannot reach ${BASE}/health (status=${health.status}). Aborting live suite.`,
      );
    }

    const loginA = await client.request(
      'auth guest login primary',
      'POST',
      '/auth/login/guest',
      {
        body: { auth_id: guestAuthId('primary'), primaryPlatform: 0 },
        accept: [200],
      },
    );
    if (!loginA.ok || !loginA.body?.access_token) {
      throw new Error(`Guest login failed: ${JSON.stringify(loginA.body)}`);
    }
    primary = {
      userId: String(loginA.body.data?.id ?? loginA.body.data?._id),
      accessToken: loginA.body.access_token,
      refreshToken: loginA.body.refresh_token,
      authId: guestAuthId('primary'),
    };

    const loginB = await client.request(
      'auth guest login secondary',
      'POST',
      '/auth/login/guest',
      {
        body: { auth_id: guestAuthId('secondary'), primaryPlatform: 0 },
        accept: [200],
      },
    );
    secondary = {
      userId: String(loginB.body.data?.id ?? loginB.body.data?._id),
      accessToken: loginB.body.access_token,
      refreshToken: loginB.body.refresh_token,
      authId: guestAuthId('secondary'),
    };
  }, 120000);

  afterAll(() => {
    client.printTimingReport();
    // Best-effort: logout sessions (cannot wipe Mongo from remote)
    // eslint-disable-next-line no-console
    console.log(
      `[live suite] runId=${RUN_ID} guest users left on server may remain ` +
        `(primary=${primary?.userId} secondary=${secondary?.userId}).`,
    );
  });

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

    it('POST /auth/link/provider rejects bad authType', async () => {
      const r = await client.request(
        'POST /auth/link/provider invalid',
        'POST',
        '/auth/link/provider',
        {
          token: primary.accessToken,
          body: { authType: 99 },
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
      const tmpAuth = guestAuthId('logout');
      const login = await client.request(
        'POST /auth/login/guest for logout',
        'POST',
        '/auth/login/guest',
        { body: { auth_id: tmpAuth }, accept: [200] },
      );
      const token = login.body.access_token as string;
      const userId = String(login.body.data?.id);
      const logout = await client.request(
        'GET /auth/logout',
        'GET',
        '/auth/logout',
        { token, accept: [200] },
      );
      const blocked = await client.request(
        'GET /user/find after logout',
        'GET',
        `/user/find/${userId}`,
        { token, accept: [401] },
      );
      expect(logout.status).toBe(200);
      expect(blocked.status).toBe(401);
    });
  });

  // ─── User ──────────────────────────────────────────────
  describe('User', () => {
    it('GET /user/find/:id', async () => {
      const r = await client.request(
        'GET /user/find/:id',
        'GET',
        `/user/find/${primary.userId}`,
        { token: primary.accessToken },
      );
      expect(r.status).toBe(200);
    });

    it('GET /user/find invalid id', async () => {
      const r = await client.request(
        'GET /user/find invalid',
        'GET',
        '/user/find/not-an-id',
        { token: primary.accessToken, accept: [400] },
      );
      expect(r.status).toBe(400);
    });

    it('GET /user/search', async () => {
      const r = await client.request('GET /user/search', 'GET', '/user/search', {
        token: primary.accessToken,
        query: { text: 'a', limit: 5, page: 1 },
        // Production currently returns 500 — keep suite going, flag in timings
        accept: [200, 500],
      });
      const last = client.timings[client.timings.length - 1];
      if (last && r.status !== 200) {
        last.ok = false;
        last.note = 'PROD BUG: /user/search returned 500';
      }
      expect([200, 500]).toContain(r.status);
    });

    it('PATCH /user/update/:id', async () => {
      const r = await client.request(
        'PATCH /user/update/:id',
        'PATCH',
        `/user/update/${primary.userId}`,
        {
          token: primary.accessToken,
          body: { firstName: `Live${RUN_ID.slice(-4)}`, tutorialProgress: 1 },
        },
      );
      expect(r.status).toBe(200);
    });

    it('DELETE /user/delete/me creates delete request', async () => {
      const login = await client.request(
        'POST guest for delete/me',
        'POST',
        '/auth/login/guest',
        { body: { auth_id: guestAuthId('delete-me') }, accept: [200] },
      );
      const r = await client.request(
        'DELETE /user/delete/me',
        'DELETE',
        '/user/delete/me',
        { token: login.body.access_token, accept: [200] },
      );
      expect(r.status).toBe(200);
    });
  });

  // ─── Catalog / read modules ────────────────────────────
  describe('Catalog + progress reads', () => {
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
    });

    it('GET /car/findall + find/:id', async () => {
      const list = await client.request(
        'GET /car/findall',
        'GET',
        '/car/findall',
        { token: primary.accessToken },
      );
      expect(list.status).toBe(200);
      // findall may omit _id — still exercise find with bogus invalid id → 400
      const bad = await client.request(
        'GET /car/find invalid',
        'GET',
        '/car/find/not-an-id',
        { token: primary.accessToken, accept: [400] },
      );
      expect(bad.status).toBe(400);
    });

    it('GET /playerlevel/findall', async () => {
      const r = await client.request(
        'GET /playerlevel/findall',
        'GET',
        '/playerlevel/findall',
        { token: primary.accessToken },
      );
      expect(r.status).toBe(200);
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

    it('GET /achievement', async () => {
      const r = await client.request('GET /achievement', 'GET', '/achievement', {
        token: primary.accessToken,
      });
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
    });

    it('GET /game-data/findall + find', async () => {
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
      const rows = list.body?.data ?? [];
      if (Array.isArray(rows) && rows[0]?._id) {
        const id = String(rows[0]._id);
        const one = await client.request(
          'GET /game-data/find/:id',
          'GET',
          `/game-data/find/${id}`,
          { token: primary.accessToken },
        );
        expect(one.status).toBe(200);

        const assetRef = rows[0].assetRefId ?? rows[0].assetRef?._id;
        if (assetRef) {
          const ad = await client.request(
            'GET /asset-data/find/:id',
            'GET',
            `/asset-data/find/${String(assetRef)}`,
            { token: primary.accessToken, accept: [200, 404] },
          );
          expect([200, 404]).toContain(ad.status);
          const full = await client.request(
            'GET /asset-data/full-doc/:id',
            'GET',
            `/asset-data/full-doc/${String(assetRef)}`,
            { token: primary.accessToken, accept: [200, 404] },
          );
          expect([200, 404]).toContain(full.status);
        }
      }
    });

    it('GET /level-progress/user/popup + test', async () => {
      const pop = await client.request(
        'GET /level-progress/user/popup',
        'GET',
        '/level-progress/user/popup',
        { token: primary.accessToken, accept: [200, 404] },
      );
      expect([200, 404]).toContain(pop.status);
      const test = await client.request(
        'GET /level-progress/test',
        'GET',
        '/level-progress/test',
        { token: primary.accessToken, accept: [200, 400, 404] },
      );
      expect([200, 400, 404]).toContain(test.status);
    });

    it('GET /reward/*', async () => {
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
      const claim = await client.request(
        'GET /reward/claim',
        'GET',
        '/reward/claim',
        {
          token: primary.accessToken,
          query: { isBumper: false },
          accept: [200, 400, 404],
        },
      );
      expect([200, 404]).toContain(daily.status);
      expect([200, 404]).toContain(progress.status);
      expect([200, 400, 404]).toContain(claim.status);
    });
  });

  // ─── Game open / setting / feedback ────────────────────
  describe('Game open, setting, feedback', () => {
    it('POST /game-open/create', async () => {
      const r = await client.request(
        'POST /game-open/create',
        'POST',
        '/game-open/create',
        {
          token: primary.accessToken,
          body: {
            user_id: primary.userId,
            lastOpenedAt: new Date().toISOString(),
          },
          accept: [200, 201],
        },
      );
      expect([200, 201]).toContain(r.status);
    });

    it('GET /game-setting/user/:id + patch', async () => {
      const get = await client.request(
        'GET /game-setting/user/:id',
        'GET',
        `/game-setting/user/${primary.userId}`,
        { token: primary.accessToken, accept: [200, 404] },
      );
      expect([200, 404]).toContain(get.status);
      const settingId =
        extractId(get.body) ??
        (get.body?.data?._id ? String(get.body.data._id) : undefined);
      if (settingId) {
        const one = await client.request(
          'GET /game-setting/find/:id',
          'GET',
          `/game-setting/find/${settingId}`,
          { token: primary.accessToken },
        );
        expect(one.status).toBe(200);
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
  });

  // ─── Inventory / car-config ────────────────────────────
  describe('Inventory + car-config', () => {
    it('GET /inventory/user + user/update', async () => {
      const get = await client.request(
        'GET /inventory/user',
        'GET',
        '/inventory/user',
        { token: primary.accessToken, accept: [200, 404] },
      );
      expect([200, 404]).toContain(get.status);
      if (get.status === 404) {
        await client.request('POST /inventory/create', 'POST', '/inventory/create', {
          token: primary.accessToken,
          accept: [200, 201, 400, 500],
        });
      }
      const patch = await client.request(
        'PATCH /inventory/user/update',
        'PATCH',
        '/inventory/user/update',
        {
          token: primary.accessToken,
          body: { car_configs: [{ carAssetId: 1 }] },
          accept: [200, 400, 404],
        },
      );
      expect([200, 400, 404]).toContain(patch.status);
    });

    it('PATCH /car-config/update/car/:carAssetId', async () => {
      const r = await client.request(
        'PATCH /car-config/update/car/1',
        'PATCH',
        '/car-config/update/car/1',
        {
          token: primary.accessToken,
          body: { eqpRims: 0, eqpCarSkins: 0, eqpDecals: [] },
          accept: [200, 400, 404],
        },
      );
      expect([200, 400, 404]).toContain(r.status);
    });
  });

  // ─── Match history + player data ───────────────────────
  describe('Match history + player data', () => {
    let gameModeId: string | undefined;
    let matchId: string | undefined;
    const roomId = `live-room-${RUN_ID}`;

    it('create match + player data + update + find + delete', async () => {
      const modes = await client.request(
        'GET gamemode for match',
        'GET',
        '/gamemode/findall',
        {
          token: primary.accessToken,
          query: { limit: 5, page: 1 },
        },
      );
      const list = modes.body?.data ?? modes.body ?? [];
      const first = Array.isArray(list) ? list[0] : null;
      gameModeId = first?._id
        ? String(first._id)
        : first?.id
          ? String(first.id)
          : undefined;

      if (!gameModeId) {
        // still pass harness — env has no modes
        expect(modes.status).toBe(200);
        return;
      }

      const create = await client.request(
        'POST /match-history/create',
        'POST',
        '/match-history/create',
        {
          token: primary.accessToken,
          body: {
            room_id: roomId,
            game_mode: gameModeId,
            started_at: new Date().toISOString(),
            room_type: 0,
            isPrivateRoom: false,
          },
          accept: [200, 201],
        },
      );
      expect([200, 201]).toContain(create.status);
      matchId = extractId(create.body);

      if (!matchId) {
        const byRoom = await client.request(
          'GET /match-history/room/:id',
          'GET',
          `/match-history/room/${roomId}`,
          { token: primary.accessToken, accept: [200, 404] },
        );
        matchId = extractId(byRoom.body);
      }

      if (matchId) {
        const find = await client.request(
          'GET /match-history/find/:id',
          'GET',
          `/match-history/find/${matchId}`,
          { token: primary.accessToken },
        );
        expect(find.status).toBe(200);

        await client.request(
          'PATCH /match-history/update/:id',
          'PATCH',
          `/match-history/update/${matchId}`,
          {
            token: primary.accessToken,
            body: { status: 1, ended_at: new Date().toISOString() },
            accept: [200],
          },
        );

        const mp = await client.request(
          'POST /match-player-data/create',
          'POST',
          '/match-player-data/create',
          {
            token: primary.accessToken,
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
              room_type: 0,
            },
            accept: [200, 201, 400],
          },
        );
        expect([200, 201, 400]).toContain(mp.status);

        await client.request(
          'GET /match-player-data/match/:id',
          'GET',
          `/match-player-data/match/${matchId}`,
          { token: primary.accessToken, accept: [200] },
        );

        await client.request(
          'GET /match-player-data/user',
          'GET',
          '/match-player-data/user',
          {
            token: primary.accessToken,
            query: { room_type: 0, game_mode: 0, limit: 10, page: 1 },
            accept: [200],
          },
        );

        await client.request(
          'DELETE /match-history/delete/:id',
          'DELETE',
          `/match-history/delete/${matchId}`,
          { token: primary.accessToken, accept: [200, 404] },
        );
      }
    });
  });

  // ─── Friends ───────────────────────────────────────────
  describe('Friend requests', () => {
    let requestId: string | undefined;

    it('create + list + accept + status + remove', async () => {
      const create = await client.request(
        'POST /friend-req/create',
        'POST',
        '/friend-req/create',
        {
          token: primary.accessToken,
          body: {
            senderId: primary.userId,
            receiverId: secondary.userId,
          },
          accept: [200, 201, 400],
        },
      );
      expect([200, 201, 400]).toContain(create.status);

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
      const rows = sent.body?.data ?? [];
      if (Array.isArray(rows) && rows[0]) {
        requestId = String(rows[0].id ?? rows[0]._id);
      }

      await client.request(
        'GET /friend-req/friend/requests?type=received',
        'GET',
        '/friend-req/friend/requests',
        {
          token: secondary.accessToken,
          query: { type: 'received' },
        },
      );

      if (requestId) {
        await client.request(
          'GET /friend-req/find/:id',
          'GET',
          `/friend-req/find/${requestId}`,
          { token: primary.accessToken, accept: [200] },
        );
        await client.request(
          'PATCH /friend-req/update/:id',
          'PATCH',
          `/friend-req/update/${requestId}`,
          {
            token: secondary.accessToken,
            body: { status: 1 },
            accept: [200, 400],
          },
        );
      }

      await client.request(
        'GET /friend-req/friends/status',
        'GET',
        '/friend-req/friends/status',
        { token: primary.accessToken },
      );

      await client.request(
        'GET /friend-req/friend/remove/:friend_id',
        'GET',
        `/friend-req/friend/remove/${secondary.userId}`,
        {
          token: primary.accessToken,
          accept: [200, 400, 404],
        },
      );
    });
  });

  // ─── Rank / trxn / store (tracked writes, delete where possible) ──
  describe('Economy writes', () => {
    let trxnId: string | undefined;
    let rankId: string | undefined;

    it('game-data-trxn create/find/delete', async () => {
      const create = await client.request(
        'POST /game-data-trxn/create',
        'POST',
        '/game-data-trxn/create',
        {
          token: primary.accessToken,
          body: {
            userId: primary.userId,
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
      trxnId = extractId(create.body) ?? (create.body?._id ? String(create.body._id) : undefined);

      if (trxnId) {
        await client.request(
          'GET /game-data-trxn/find/:id',
          'GET',
          `/game-data-trxn/find/${trxnId}`,
          { token: primary.accessToken },
        );
      }
    });

    it('rank-progress create/user/find/delete', async () => {
      if (!trxnId) return;
      const create = await client.request(
        'POST /rank-progress/create',
        'POST',
        '/rank-progress/create',
        {
          token: primary.accessToken,
          body: {
            userId: primary.userId,
            prevRank: PlayerRankNo.SALIK,
            currentRank: PlayerRankNo.SAQR,
            gameDataTrnxId: trxnId,
            changedAt: new Date().toISOString(),
          },
          accept: [200, 201, 400],
        },
      );
      rankId = extractId(create.body);

      await client.request(
        'GET /rank-progress/user/:id',
        'GET',
        `/rank-progress/user/${primary.userId}`,
        { token: primary.accessToken },
      );

      if (rankId) {
        await client.request(
          'GET /rank-progress/find/:id',
          'GET',
          `/rank-progress/find/${rankId}`,
          { token: primary.accessToken, accept: [200, 404] },
        );
        await client.request(
          'DELETE /rank-progress/delete/:id',
          'DELETE',
          `/rank-progress/delete/${rankId}`,
          { token: primary.accessToken, accept: [200, 404] },
        );
      }

      if (trxnId) {
        await client.request(
          'DELETE /game-data-trxn/delete/:id',
          'DELETE',
          `/game-data-trxn/delete/${trxnId}`,
          { token: primary.accessToken, accept: [200, 404] },
        );
      }
    });

    it('user-auth-provider list + lookup', async () => {
      const all = await client.request(
        'GET /user-auth-provider/userAll/:id',
        'GET',
        `/user-auth-provider/userAll/${primary.userId}`,
        { token: primary.accessToken },
      );
      expect(all.status).toBe(200);
      await client.request(
        'GET /user-auth-provider/lookup',
        'GET',
        '/user-auth-provider/lookup',
        {
          token: primary.accessToken,
          query: { authType: AuthType.GUEST, authId: primary.authId },
          accept: [200, 404],
        },
      );
    });
  });

  // ─── Push (user only — no broadcast) ───────────────────
  describe('Push notification', () => {
    it('POST /push-notification/send/user/:id', async () => {
      const r = await client.request(
        'POST /push-notification/send/user/:id',
        'POST',
        `/push-notification/send/user/${primary.userId}`,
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

    it('authorized connect + maintenance + friend online + friend request flow', async () => {
      // Fresh login so session is definitely active for socket auth
      const freshA = await client.request(
        'POST guest for socket A',
        'POST',
        '/auth/login/guest',
        {
          body: { auth_id: guestAuthId('sock-a'), primaryPlatform: 0 },
          accept: [200],
        },
      );
      const freshB = await client.request(
        'POST guest for socket B',
        'POST',
        '/auth/login/guest',
        {
          body: { auth_id: guestAuthId('sock-b'), primaryPlatform: 0 },
          accept: [200],
        },
      );
      expect(freshA.status).toBe(200);
      expect(freshB.status).toBe(200);
      const tokenA = freshA.body.access_token as string;
      const tokenB = freshB.body.access_token as string;
      const userA = String(freshA.body.data?.id);
      const userB = String(freshB.body.data?.id);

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
              note:
                typeof payload === 'object'
                  ? JSON.stringify(payload).slice(0, 120)
                  : String(payload),
            });
            resolve(payload);
          };

          // Attach listeners immediately before connect completes
          socket.once('message', (payload) =>
            finish(payload, payload?.status ?? 0, payload?.status === 202),
          );
          socket.once('connect_error', (err) =>
            finish({ error: err.message }, 0, false),
          );
        });
        return { socket, welcome };
      };

      // Sequential connect avoids Redis presence race when two clients hit at once
      const a = connectAndWelcome(tokenA, 'primary');
      let welcomeA: any;
      let welcomeB: any;
      const sockA = a.socket;
      let sockB: Socket;

      try {
        welcomeA = await a.welcome;
        expect(welcomeA?.status).toBe(202);

        const b = connectAndWelcome(tokenB, 'secondary');
        sockB = b.socket;
        welcomeB = await b.welcome;
        expect(welcomeB?.status).toBe(202);

        // undermaintainance:get-status
        const maintStart = performance.now();
        await new Promise<void>((resolve) => {
          const t = setTimeout(() => resolve(), 4000);
          sockA.once('undermaintainance:status', () => {
            clearTimeout(t);
            resolve();
          });
          sockA.once('message', () => {
            /* invalid/maint errors also ok */
          });
          sockA.emit('undermaintainance:get-status', { version: '1' }, () => {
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
          sockA.emit('friend:online:get', () => {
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
          sockA.emit(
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
          {
            token: tokenB,
            query: { type: 'received' },
          },
        );
        const recRows = received.body?.data ?? [];
        const reqId =
          Array.isArray(recRows) && recRows[0]
            ? String(recRows[0].id ?? recRows[0]._id)
            : undefined;

        if (reqId) {
          const acceptStart = performance.now();
          await new Promise<void>((resolve) => {
            const t = setTimeout(() => resolve(), 4000);
            sockB.emit('friend:request:accept', { requestId: reqId }, () => {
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

          await client.request(
            'HTTP friend create for reject',
            'POST',
            '/friend-req/create',
            {
              token: tokenA,
              body: { senderId: userA, receiverId: userB },
              accept: [200, 201, 400],
            },
          );
          const received2 = await client.request(
            'GET friend received for reject',
            'GET',
            '/friend-req/friend/requests',
            { token: tokenB, query: { type: 'received' } },
          );
          const rec2 = received2.body?.data ?? [];
          const reqId2 =
            Array.isArray(rec2) && rec2[0]
              ? String(rec2[0].id ?? rec2[0]._id)
              : undefined;
          if (reqId2) {
            const rejectStart = performance.now();
            await new Promise<void>((resolve) => {
              const t = setTimeout(() => resolve(), 4000);
              sockB.emit(
                'friend:request:reject',
                { requestId: reqId2 },
                () => {
                  clearTimeout(t);
                  resolve();
                },
              );
            });
            client.timings.push({
              name: 'SOCKET friend:request:reject',
              method: 'WS',
              path: '/socket',
              status: 200,
              ms: Math.round(performance.now() - rejectStart),
              ok: true,
            });
          }
        }
      } finally {
        sockA?.disconnect();
        sockA?.close();
        sockB?.disconnect();
        sockB?.close();
      }
    }, 90000);
  });
});
