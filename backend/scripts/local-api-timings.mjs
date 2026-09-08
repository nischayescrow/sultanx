/**
 * Full local API timing sweep: cold (no Redis data cache) vs warm (Redis hit).
 * Also simulates pre-session-lang warm path (extra userLang Redis GET) on lang-critical routes.
 *
 * Usage:
 *   node --env-file=.env scripts/local-api-timings.mjs
 *
 * Env: API_BASE_URL, PORT, REDIS_*, MONGODB not required (HTTP only)
 */
import Redis from 'ioredis';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const BASE = (
  process.env.API_BASE_URL || `http://localhost:${process.env.PORT || 5000}`
).replace(/\/$/, '');

const RUN_ID = `timings-${Date.now()}`;

/** Baseline from pre-session-lang sweep (18 Aug 2026, localhost). */
const OLD_MS = {
  'GET /health': 6,
  'GET /greet': 6,
  'POST /auth/login/guest (existing)': 531,
  'POST /auth/login/guest (new guest)': 1441,
  'GET /auth/refresh': 414,
  'GET /auth/logout': 298,
  'POST /auth/link/provider': 21,
  'POST /auth/unlink/provider': 34,
  'GET /user/find': 63,
  'GET /user/search': 90,
  'PATCH /user/update': 299,
  'DELETE /user/delete/me': 67,
  'GET /gamemode/findall': 66,
  'GET /challenge/by-mode/:gameModeId': 149,
  'GET /playerlevel/findall': 67,
  'GET /leaderboard/table': 423,
  'GET /recent-player/list': 111,
  'GET /achievement-progress/user': 218,
  'GET /feedback-question/findall': 158,
  'GET /store/list': 105,
  'GET /store/list?assetType=car_skin': 100,
  'GET /game-data/findall': 78,
  'GET /game-data/find/:id': 38,
  'GET /asset-data/find/:id': 48,
  'GET /asset-data/full-doc/:id': 44,
  'GET /level-progress/user/popup': 56,
  'GET /level-progress/test': 65,
  'GET /reward/daily-reward': 57,
  'GET /reward/reward-progress': 49,
  'GET /reward/claim': 710,
  'POST /game-open/create': 97,
  'GET /game-setting/user': 48,
  'PATCH /game-setting/update/:id': 65,
  'POST /feedback/create': 70,
  'GET /inventory/user': 66,
  'GET /inventory/profile/:playerId': 74,
  'PATCH /inventory/user/update': 43,
  'POST /match-history/create': 403,
  'GET /match-history/room/:id': 80,
  'GET /match-history/find/:id': 77,
  'PATCH /match-history/update/:id': 68,
  'PATCH /match-player-data/update': 631,
  'GET /match-player-data/user': 65,
  'GET /match-player-data/user-stats': 68,
  'GET /friend-req/friends/status': 59,
  'GET /friend-req/friend/requests (sent)': 52,
  'GET /friend-req/friend/requests (received)': 53,
  'GET /friend-req/friend/remove/:friend_playerId': 255,
};

/** Routes where getUserLang on critical path benefited from session+CLS. */
const LANG_ROUTES = new Set([
  'GET /user/find',
  'GET /gamemode/findall',
  'GET /playerlevel/findall',
  'GET /inventory/user',
  'GET /reward/daily-reward',
  'GET /friend-req/friends/status',
  'GET /store/list',
  'GET /store/list?assetType=car_skin',
  'GET /recent-player/list',
  'GET /challenge/by-mode/:gameModeId',
  'GET /feedback-question/findall',
  'GET /achievement-progress/user',
  'GET /auth/refresh',
]);

const redis = new Redis({
  host: process.env.REDIS_HOST,
  port: Number(process.env.REDIS_PORT),
  username: process.env.REDIS_USERNAME,
  password: process.env.REDIS_PASSWORD,
  keyPrefix: 'driftgame:',
  lazyConnect: true,
});

async function delPattern(pattern) {
  const prefix = 'driftgame:';
  const stream = redis.scanStream({ match: prefix + pattern, count: 200 });
  for await (const keys of stream) {
    if (!keys.length) continue;
    const clean = keys.map((k) =>
      k.startsWith(prefix) ? k.slice(prefix.length) : k,
    );
    await redis.del(...clean);
  }
}

async function stripSessionLang(mongoUserId) {
  await redis.hdel(`sessions:${mongoUserId}`, 'lang');
  await delPattern(`userLang:user:${mongoUserId}`);
}

function mongoIdFromJwt(token) {
  const payload = JSON.parse(
    Buffer.from(token.split('.')[1], 'base64url').toString('utf8'),
  );
  return String(payload.user_id);
}

async function timedFetch(path, { method = 'GET', token, body } = {}) {
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body) headers['Content-Type'] = 'application/json';

  const start = performance.now();
  let status = 0;
  let ok = false;
  let err = '';
  try {
    const res = await fetch(`${BASE}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    status = res.status;
    ok = res.ok;
    await res.text();
  } catch (e) {
    err = e.message;
  }
  return { status, ok, ms: Math.round(performance.now() - start), err };
}

async function guestLogin(authId) {
  const res = await fetch(`${BASE}/auth/login/guest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ auth_id: authId, primaryPlatform: 0 }),
  });
  if (!res.ok) throw new Error(`guest login: ${res.status}`);
  return res.json();
}

function unwrap(body) {
  return body?.data !== undefined ? body.data : body;
}

function pad(s, n) {
  return String(s).padEnd(n);
}

async function main() {
  await redis.connect();
  console.log(`Timing sweep @ ${BASE} (${RUN_ID})\n`);

  const existingAuthId = process.env.GUEST_AUTH_ID || 'timingBenchExisting';
  const existingLogin = await guestLogin(existingAuthId);
  const existingToken = existingLogin.access_token;
  const existingRefresh = existingLogin.refresh_token;
  const existingMongoId = mongoIdFromJwt(existingToken);
  const existingPlayerId = String(existingLogin.data?.id ?? '');

  const newLogin = await guestLogin(`timing-new-${Date.now()}`);
  const newToken = newLogin.access_token;
  const newMongoId = mongoIdFromJwt(newToken);

  const claimLogin = await guestLogin(`timing-claim-${Date.now()}`);
  const claimToken = claimLogin.access_token;

  const deleteLogin = await guestLogin(`timing-delete-${Date.now()}`);
  const deleteToken = deleteLogin.access_token;

  const logoutLogin = await guestLogin(`timing-logout-${Date.now()}`);
  const logoutToken = logoutLogin.access_token;

  const ctx = {
    existingToken,
    existingRefresh,
    existingMongoId,
    existingPlayerId,
    newToken,
    newMongoId,
    claimToken,
    deleteToken,
    logoutToken,
    gameModeId: null,
    gameDataId: null,
    assetId: null,
    settingId: null,
    matchId: null,
    roomId: null,
  };

  // Resolve dynamic ids once (warm catalog)
  {
    const gm = await timedFetch('/gamemode/findall?limit=5&page=1', {
      token: existingToken,
    });
    if (gm.ok) {
      const res = await fetch(`${BASE}/gamemode/findall?limit=5&page=1`, {
        headers: { Authorization: `Bearer ${existingToken}` },
      });
      const body = await res.json();
      const rows = unwrap(body);
      const first = Array.isArray(rows) ? rows[0] : null;
      ctx.gameModeId = first?._id ? String(first._id) : first?.id ? String(first.id) : null;
    }

    const gd = await fetch(`${BASE}/game-data/findall?limit=5&page=1`, {
      headers: { Authorization: `Bearer ${existingToken}` },
    });
    if (gd.ok) {
      const body = await gd.json();
      const rows = unwrap(body);
      const first = Array.isArray(rows) ? rows[0] : null;
      ctx.gameDataId = first?._id ? String(first._id) : first?.id ? String(first.id) : null;
    }

    const gs = await fetch(`${BASE}/game-setting/user`, {
      headers: { Authorization: `Bearer ${existingToken}` },
    });
    if (gs.ok) {
      const body = await gs.json();
      const d = unwrap(body);
      ctx.settingId = d?._id ? String(d._id) : d?.id ? String(d.id) : null;
    }

    if (ctx.gameDataId) {
      const ad = await fetch(`${BASE}/asset-data/find/${ctx.gameDataId}`, {
        headers: { Authorization: `Bearer ${existingToken}` },
      });
      if (ad.ok) {
        const body = await ad.json();
        const d = unwrap(body);
        ctx.assetId = d?._id ? String(d._id) : ctx.gameDataId;
      }
    }
  }

  const endpoints = [
    { name: 'GET /health', path: '/health', auth: false, cached: false },
    { name: 'GET /greet', path: '/greet?lang=en', auth: false, cached: false },
    {
      name: 'POST /auth/login/guest (existing)',
      path: '/auth/login/guest',
      method: 'POST',
      auth: false,
      cached: false,
      body: { auth_id: existingAuthId, primaryPlatform: 0 },
      skipWarm: true,
    },
    {
      name: 'POST /auth/login/guest (new guest)',
      path: '/auth/login/guest',
      method: 'POST',
      auth: false,
      cached: false,
      body: { auth_id: `timing-new-measure-${Date.now()}`, primaryPlatform: 0 },
      skipWarm: true,
    },
    {
      name: 'GET /auth/refresh',
      path: '/auth/refresh',
      auth: 'refresh',
      token: existingRefresh,
      cached: false,
      skipWarm: true,
      langRoute: true,
    },
    {
      name: 'GET /auth/logout',
      path: '/auth/logout',
      auth: 'token',
      token: logoutToken,
      cached: false,
      skipWarm: true,
    },
    {
      name: 'POST /auth/link/provider',
      path: '/auth/link/provider',
      method: 'POST',
      auth: 'token',
      token: existingToken,
      body: { authType: 0 },
      cached: false,
      skipWarm: true,
      expectStatus: 400,
    },
    {
      name: 'POST /auth/unlink/provider',
      path: '/auth/unlink/provider',
      method: 'POST',
      auth: 'token',
      token: existingToken,
      body: { authType: 0 },
      cached: false,
      skipWarm: true,
      expectStatus: 400,
    },
    {
      name: 'GET /user/find',
      path: '/user/find',
      auth: 'token',
      token: existingToken,
      mongoId: existingMongoId,
      cached: true,
      flush: `userData:${existingMongoId}:*`,
      langRoute: true,
    },
    {
      name: 'GET /user/search',
      path: '/user/search?text=a&limit=5&page=1',
      auth: 'token',
      token: existingToken,
      cached: false,
    },
    {
      name: 'PATCH /user/update',
      path: '/user/update',
      method: 'PATCH',
      auth: 'token',
      token: existingToken,
      body: { tutorialProgress: 1 },
      cached: false,
      skipWarm: true,
    },
    {
      name: 'DELETE /user/delete/me',
      path: '/user/delete/me',
      method: 'DELETE',
      auth: 'token',
      token: deleteToken,
      cached: false,
      skipWarm: true,
    },
    {
      name: 'GET /gamemode/findall',
      path: '/gamemode/findall?limit=10&page=1',
      auth: 'token',
      token: existingToken,
      mongoId: existingMongoId,
      cached: true,
      flush: 'gameModeData:*',
      langRoute: true,
    },
    {
      name: 'GET /challenge/by-mode/:gameModeId',
      path: () => `/challenge/by-mode/${ctx.gameModeId}`,
      auth: 'token',
      token: existingToken,
      mongoId: existingMongoId,
      cached: true,
      flush: 'challengeData:*',
      langRoute: true,
      skipIf: () => !ctx.gameModeId,
    },
    {
      name: 'GET /playerlevel/findall',
      path: '/playerlevel/findall',
      auth: 'token',
      token: existingToken,
      mongoId: existingMongoId,
      cached: true,
      flush: 'playerLevelData:*',
      langRoute: true,
    },
    {
      name: 'GET /leaderboard/table',
      path: () =>
        `/leaderboard/table?gameMode=${ctx.gameModeId}&period=1&global=true`,
      auth: 'token',
      token: existingToken,
      cached: true,
      flush: 'leaderboard:*',
      skipIf: () => !ctx.gameModeId,
    },
    {
      name: 'GET /recent-player/list',
      path: '/recent-player/list',
      auth: 'token',
      token: existingToken,
      mongoId: existingMongoId,
      cached: true,
      flush: `recentPlayersData:user:${existingMongoId}`,
      langRoute: true,
    },
    {
      name: 'GET /achievement-progress/user',
      path: '/achievement-progress/user',
      auth: 'token',
      token: existingToken,
      mongoId: existingMongoId,
      cached: true,
      flush: `achievement-progress:user:${existingMongoId}:*`,
      langRoute: true,
    },
    {
      name: 'GET /feedback-question/findall',
      path: '/feedback-question/findall',
      auth: 'token',
      token: existingToken,
      mongoId: existingMongoId,
      cached: true,
      flush: 'feedbackQueData:*',
      langRoute: true,
    },
    {
      name: 'GET /store/list',
      path: '/store/list',
      auth: 'token',
      token: existingToken,
      mongoId: existingMongoId,
      cached: true,
      flush: 'storeData:*',
      langRoute: true,
    },
    {
      name: 'GET /store/list?assetType=car_skin',
      path: '/store/list?assetType=car_skin',
      auth: 'token',
      token: existingToken,
      mongoId: existingMongoId,
      cached: true,
      flush: 'storeData:*',
      langRoute: true,
    },
    {
      name: 'GET /game-data/findall',
      path: '/game-data/findall?limit=10&page=1',
      auth: 'token',
      token: existingToken,
      cached: true,
      flush: 'gameData:*',
    },
    {
      name: 'GET /game-data/find/:id',
      path: () => `/game-data/find/${ctx.gameDataId}`,
      auth: 'token',
      token: existingToken,
      cached: true,
      flush: () => `gameData:${ctx.gameDataId}`,
      skipIf: () => !ctx.gameDataId,
    },
    {
      name: 'GET /asset-data/find/:id',
      path: () => `/asset-data/find/${ctx.assetId ?? ctx.gameDataId}`,
      auth: 'token',
      token: existingToken,
      cached: true,
      flush: 'assetData:*',
      skipIf: () => !ctx.gameDataId && !ctx.assetId,
    },
    {
      name: 'GET /asset-data/full-doc/:id',
      path: () => `/asset-data/full-doc/${ctx.assetId ?? ctx.gameDataId}`,
      auth: 'token',
      token: existingToken,
      cached: true,
      flush: 'assetDataFull:*',
      skipIf: () => !ctx.gameDataId && !ctx.assetId,
    },
    {
      name: 'GET /level-progress/user/popup',
      path: '/level-progress/user/popup',
      auth: 'token',
      token: existingToken,
      cached: false,
    },
    {
      name: 'GET /level-progress/test',
      path: '/level-progress/test',
      auth: 'token',
      token: existingToken,
      cached: false,
    },
    {
      name: 'GET /reward/daily-reward',
      path: '/reward/daily-reward',
      auth: 'token',
      token: existingToken,
      mongoId: existingMongoId,
      cached: true,
      flush: `getDailyReward:user:${existingMongoId}:*`,
      langRoute: true,
    },
    {
      name: 'GET /reward/reward-progress',
      path: '/reward/reward-progress',
      auth: 'token',
      token: existingToken,
      cached: true,
      flush: `dailyRewardProgressData:user:${existingMongoId}`,
    },
    {
      name: 'GET /reward/claim',
      path: '/reward/claim?isBumper=false',
      auth: 'token',
      token: claimToken,
      cached: false,
      skipWarm: true,
    },
    {
      name: 'POST /game-open/create',
      path: '/game-open/create',
      method: 'POST',
      auth: 'token',
      token: existingToken,
      body: () => ({
        user_id: existingMongoId,
        lastOpenedAt: new Date().toISOString(),
      }),
      cached: false,
      skipWarm: true,
    },
    {
      name: 'GET /game-setting/user',
      path: '/game-setting/user',
      auth: 'token',
      token: existingToken,
      cached: true,
      flush: `gameSettingData:user:${existingMongoId}`,
    },
    {
      name: 'PATCH /game-setting/update/:id',
      path: () => `/game-setting/update/${ctx.settingId}`,
      method: 'PATCH',
      auth: 'token',
      token: existingToken,
      body: { controls: { sensitivity: 50 } },
      cached: false,
      skipWarm: true,
      skipIf: () => !ctx.settingId,
    },
    {
      name: 'POST /feedback/create',
      path: '/feedback/create',
      method: 'POST',
      auth: 'token',
      token: existingToken,
      body: { rating: 5, description: `timing-${RUN_ID}` },
      cached: false,
      skipWarm: true,
    },
    {
      name: 'GET /inventory/user',
      path: '/inventory/user',
      auth: 'token',
      token: existingToken,
      mongoId: existingMongoId,
      cached: true,
      flush: `playerInventoryData:user:${existingMongoId}:*`,
      langRoute: true,
    },
    {
      name: 'GET /inventory/profile/:playerId',
      path: () => `/inventory/profile/${existingPlayerId}`,
      auth: 'token',
      token: existingToken,
      cached: false,
      skipIf: () => !existingPlayerId || existingPlayerId.length !== 10,
    },
    {
      name: 'PATCH /inventory/user/update',
      path: '/inventory/user/update',
      method: 'PATCH',
      auth: 'token',
      token: existingToken,
      body: {},
      cached: false,
      skipWarm: true,
    },
    {
      name: 'GET /friend-req/friends/status',
      path: '/friend-req/friends/status',
      auth: 'token',
      token: existingToken,
      mongoId: existingMongoId,
      cached: true,
      flush: `friendReqData:user:friends:${existingMongoId}`,
      langRoute: true,
    },
    {
      name: 'GET /friend-req/friend/requests (sent)',
      path: '/friend-req/friend/requests?type=sent',
      auth: 'token',
      token: existingToken,
      cached: true,
      flush: `friendReqData:user:${existingMongoId}`,
    },
    {
      name: 'GET /friend-req/friend/requests (received)',
      path: '/friend-req/friend/requests?type=received',
      auth: 'token',
      token: existingToken,
      cached: true,
      flush: `friendReqData:user:${existingMongoId}`,
    },
    {
      name: 'GET /friend-req/friend/remove/:friend_playerId',
      path: '/friend-req/friend/remove/0000000000',
      auth: 'token',
      token: existingToken,
      cached: false,
      skipWarm: true,
    },
    {
      name: 'GET /match-player-data/user',
      path: '/match-player-data/user?room_type=0&game_mode=0',
      auth: 'token',
      token: existingToken,
      cached: false,
    },
    {
      name: 'GET /match-player-data/user-stats',
      path: '/match-player-data/user-stats?game_mode=0&season=0',
      auth: 'token',
      token: existingToken,
      cached: false,
    },
  ];

  // Match flow (creates ids for dependent routes)
  {
    const roomId = `timing-room-${Date.now()}`;
    ctx.roomId = roomId;
    if (ctx.gameModeId) {
      const create = await timedFetch('/match-history/create', {
        method: 'POST',
        token: existingToken,
        body: {
          room_id: roomId,
          game_mode: ctx.gameModeId,
          started_at: new Date().toISOString(),
          room_type: 0,
          isPrivateRoom: false,
        },
      });
      if (create.ok) {
        const res = await fetch(`${BASE}/match-history/create`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${existingToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            room_id: roomId,
            game_mode: ctx.gameModeId,
            started_at: new Date().toISOString(),
            room_type: 0,
            isPrivateRoom: false,
          }),
        });
        const body = await res.json();
        ctx.matchId =
          body?.data?._id ?? body?.data?.id ?? body?._id ?? body?.id ?? null;
        if (ctx.matchId) ctx.matchId = String(ctx.matchId);
      }
    }

    if (ctx.matchId) {
      endpoints.push(
        {
          name: 'POST /match-history/create',
          path: '/match-history/create',
          method: 'POST',
          auth: 'token',
          token: existingToken,
          body: {
            room_id: `timing-room-skip-${Date.now()}`,
            game_mode: ctx.gameModeId,
            started_at: new Date().toISOString(),
            room_type: 0,
            isPrivateRoom: false,
          },
          cached: false,
          skipWarm: true,
          note: 'measured via setup; row uses create from flow',
        },
        {
          name: 'GET /match-history/room/:id',
          path: () => `/match-history/room/${ctx.roomId}`,
          auth: 'token',
          token: existingToken,
          cached: false,
        },
        {
          name: 'GET /match-history/find/:id',
          path: () => `/match-history/find/${ctx.matchId}`,
          auth: 'token',
          token: existingToken,
          cached: false,
        },
        {
          name: 'PATCH /match-history/update/:id',
          path: () => `/match-history/update/${ctx.matchId}`,
          method: 'PATCH',
          auth: 'token',
          token: existingToken,
          body: {
            status: 2,
            ended_at: new Date().toISOString(),
          },
          cached: false,
          skipWarm: true,
        },
        {
          name: 'PATCH /match-player-data/update',
          path: '/match-player-data/update',
          method: 'PATCH',
          auth: 'token',
          token: existingToken,
          body: () => ({
            match_id: ctx.matchId,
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
          }),
          cached: false,
          skipWarm: true,
        },
      );
    }
  }

  const rows = [];

  for (const ep of endpoints) {
    if (ep.skipIf?.()) {
      rows.push({
        name: ep.name,
        skipped: true,
        note: 'missing prerequisite id',
      });
      continue;
    }

    const token =
      ep.auth === 'refresh'
        ? ep.token
        : ep.auth === 'token'
          ? ep.token
          : undefined;

    const pathStr = typeof ep.path === 'function' ? ep.path() : ep.path;
    const body =
      typeof ep.body === 'function' ? ep.body() : ep.body;

    if (ep.flush) {
      const pattern =
        typeof ep.flush === 'function' ? ep.flush() : ep.flush;
      if (pattern) await delPattern(pattern);
    }

    const cold = await timedFetch(pathStr, {
      method: ep.method || 'GET',
      token,
      body,
    });

    let warm = null;
    if (!ep.skipWarm) {
      warm = await timedFetch(pathStr, {
        method: ep.method || 'GET',
        token,
        body,
      });
    }

    let langOldSim = null;
    if (ep.langRoute && ep.mongoId && !ep.skipWarm) {
      // Endpoint cache warm; strip session lang to force userLang Redis GET (old path).
      await stripSessionLang(ep.mongoId);
      langOldSim = await timedFetch(pathStr, {
        method: ep.method || 'GET',
        token,
        body,
      });
      // Restore session lang from userLang cache populated by langOldSim call
      const langRaw = await redis.get(`userLang:user:${ep.mongoId}`);
      if (langRaw) {
        const lang = JSON.parse(langRaw);
        await redis.hset(`sessions:${ep.mongoId}`, { lang });
      }
    }

    const oldMs = OLD_MS[ep.name];
    const warmMs = warm?.ms ?? null;
    const deltaOld = warmMs != null && oldMs != null ? warmMs - oldMs : null;
    const langGain =
      warmMs != null && langOldSim?.ms != null ? langOldSim.ms - warmMs : null;

    rows.push({
      name: ep.name,
      method: ep.method || 'GET',
      path: pathStr,
      cached: ep.cached ?? false,
      langRoute: Boolean(ep.langRoute),
      coldMs: cold.ms,
      warmMs,
      langOldSimMs: langOldSim?.ms ?? null,
      langGainMs: langGain,
      oldMs: oldMs ?? null,
      deltaVsOldWarm: deltaOld,
      coldStatus: cold.status,
      warmStatus: warm?.status ?? null,
      ok: cold.ok || ep.expectStatus === cold.status,
      note: ep.note ?? '',
    });
  }

  console.log(
    `${pad('API', 42)} ${pad('old', 6)} ${pad('cold', 6)} ${pad('warm', 6)} ${pad('lang~', 6)} ${pad('Δold', 6)} ${pad('lang+', 6)} cache`,
  );
  console.log('-'.repeat(110));

  let langGainSum = 0;
  let langGainN = 0;

  for (const r of rows) {
    if (r.skipped) {
      console.log(`${pad(r.name, 42)} SKIPPED (${r.note})`);
      continue;
    }
    if (r.langGainMs != null) {
      langGainSum += r.langGainMs;
      langGainN++;
    }
    console.log(
      `${pad(r.name, 42)} ${pad(r.oldMs ?? '-', 6)} ${pad(r.coldMs, 6)} ${pad(r.warmMs ?? '-', 6)} ${pad(r.langOldSimMs ?? '-', 6)} ${pad(r.deltaVsOldWarm ?? '-', 6)} ${pad(r.langGainMs ?? '-', 6)} ${r.cached ? 'yes' : 'no'}`,
    );
  }

  console.log('\nLegend:');
  console.log('  cold  = Redis data cache flushed (Mongo / compute path)');
  console.log('  warm  = 2nd hit with Redis data cache + session.lang + CLS');
  console.log('  lang~ = warm but session.lang stripped (simulates old userLang Redis GET)');
  console.log('  Δold  = warm - old baseline (negative = faster)');
  console.log('  lang+ = lang~ - warm (approx session-lang savings on warm path)');

  if (langGainN) {
    console.log(
      `\nLang-route warm-path savings (avg): ${Math.round(langGainSum / langGainN)} ms over ${langGainN} routes`,
    );
  }

  const reportDir = path.join(__dirname, '..', 'test', 'reports');
  fs.mkdirSync(reportDir, { recursive: true });
  const csvPath = path.join(reportDir, 'local-api-timings.csv');
  const jsonPath = path.join(reportDir, `local-api-timings-${RUN_ID}.json`);

  const csvHeader =
    'API,Method,Path,Cached,LangRoute,OldMs,ColdMs,WarmMs,LangOldSimMs,LangGainMs,DeltaVsOldWarm,ColdStatus,WarmStatus\n';
  const csvBody = rows
    .filter((r) => !r.skipped)
    .map((r) =>
      [
        r.name,
        r.method,
        r.path,
        r.cached,
        r.langRoute,
        r.oldMs ?? '',
        r.coldMs,
        r.warmMs ?? '',
        r.langOldSimMs ?? '',
        r.langGainMs ?? '',
        r.deltaVsOldWarm ?? '',
        r.coldStatus,
        r.warmStatus ?? '',
      ]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(','),
    )
    .join('\n');
  fs.writeFileSync(csvPath, csvHeader + csvBody + '\n');

  const report = {
    generatedAt: new Date().toISOString(),
    baseUrl: BASE,
    runId: RUN_ID,
    summary: {
      langRouteAvgGainMs: langGainN ? Math.round(langGainSum / langGainN) : 0,
      langRouteCount: langGainN,
    },
    rows,
  };
  fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2));

  console.log(`\nWrote ${csvPath}`);
  console.log(`Wrote ${jsonPath}`);

  await redis.quit();
}

main().catch(async (e) => {
  console.error(e);
  try {
    await redis.quit();
  } catch {}
  process.exit(1);
});
