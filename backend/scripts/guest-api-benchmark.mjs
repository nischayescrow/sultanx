/**
 * Guest login once, then measure cold vs warm Redis for read APIs.
 * Avoids mid-sweep re-login that invalidates the bearer session.
 *
 * Usage: node --env-file=.env scripts/guest-api-benchmark.mjs
 */
import Redis from 'ioredis';

const BASE = (
  process.env.API_BASE_URL || `http://localhost:${process.env.PORT || 5000}`
).replace(/\/$/, '');
const AUTH_ID = process.env.GUEST_AUTH_ID || 'testClient1';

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

function mongoIdFromJwt(token) {
  const payload = JSON.parse(
    Buffer.from(token.split('.')[1], 'base64url').toString('utf8'),
  );
  return String(payload.user_id);
}

async function guestLogin(authId) {
  const res = await fetch(`${BASE}/auth/login/guest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ auth_id: authId, primaryPlatform: 0 }),
  });
  const body = await res.json();
  if (!res.ok) {
    throw new Error(`login failed ${res.status}: ${JSON.stringify(body)}`);
  }
  return body;
}

async function timedFetch(path, { method = 'GET', token, body } = {}) {
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body) headers['Content-Type'] = 'application/json';

  const start = performance.now();
  let status = 0;
  let ok = false;
  try {
    const res = await fetch(`${BASE}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    status = res.status;
    ok = res.ok;
    await res.text();
  } catch {
    status = 0;
    ok = false;
  }
  return { status, ok, ms: Math.round(performance.now() - start) };
}

function unwrap(body) {
  return body?.data !== undefined ? body.data : body;
}

async function main() {
  await redis.connect();

  const login = await guestLogin(AUTH_ID);
  const token = login.access_token;
  const mongoId = mongoIdFromJwt(token);
  const playerId = String(login.data?.id ?? '');

  const ctx = {
    gameModeId: null,
    gameDataId: null,
    assetId: null,
    playerId,
    mongoId,
  };

  {
    const res = await fetch(`${BASE}/gamemode/findall?limit=5&page=1`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      const body = await res.json();
      const rows = unwrap(body);
      const first = Array.isArray(rows) ? rows[0] : null;
      ctx.gameModeId = first?._id
        ? String(first._id)
        : first?.id
          ? String(first.id)
          : null;
    }

    const gd = await fetch(`${BASE}/game-data/findall?limit=5&page=1`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (gd.ok) {
      const body = await gd.json();
      const rows = unwrap(body);
      const first = Array.isArray(rows) ? rows[0] : null;
      ctx.gameDataId = first?._id
        ? String(first._id)
        : first?.id
          ? String(first.id)
          : null;
    }

    if (ctx.gameDataId) ctx.assetId = ctx.gameDataId;
  }

  const endpoints = [
    { api: 'GET /health', path: '/health', auth: false, cached: false },
    { api: 'GET /greet', path: '/greet?lang=en', auth: false, cached: false },
    {
      api: 'GET /user/find',
      path: '/user/find',
      auth: true,
      cached: true,
      flush: `userData:${mongoId}:*`,
    },
    {
      api: 'GET /user/search',
      path: '/user/search?text=a&limit=5&page=1',
      auth: true,
      cached: false,
    },
    {
      api: 'GET /gamemode/findall',
      path: '/gamemode/findall?limit=10&page=1',
      auth: true,
      cached: true,
      flush: 'gameModeData:*',
    },
    {
      api: 'GET /challenge/by-mode/:gameModeId',
      path: () => `/challenge/by-mode/${ctx.gameModeId}`,
      auth: true,
      cached: true,
      flush: 'challengeData:*',
      skipIf: () => !ctx.gameModeId,
    },
    {
      api: 'GET /playerlevel/findall',
      path: '/playerlevel/findall',
      auth: true,
      cached: true,
      flush: 'playerLevelData:*',
    },
    {
      api: 'GET /leaderboard/table',
      path: '/leaderboard/table?limit=10&page=1&filter=0',
      auth: true,
      cached: true,
      flush: 'leaderboard:*',
    },
    {
      api: 'GET /recent-player/list',
      path: '/recent-player/list',
      auth: true,
      cached: true,
      flush: `recentPlayersData:user:${mongoId}`,
    },
    {
      api: 'GET /achievement-progress/user',
      path: '/achievement-progress/user',
      auth: true,
      cached: true,
      flush: `achievement-progress:user:${mongoId}:*`,
    },
    {
      api: 'GET /feedback-question/findall',
      path: '/feedback-question/findall',
      auth: true,
      cached: true,
      flush: 'feedbackQueData:*',
    },
    {
      api: 'GET /store/list',
      path: '/store/list',
      auth: true,
      cached: true,
      flush: 'storeData:*',
    },
    {
      api: 'GET /store/list?assetType=car_skin',
      path: '/store/list?assetType=car_skin',
      auth: true,
      cached: true,
      flush: 'storeData:*',
    },
    {
      api: 'GET /game-data/findall',
      path: '/game-data/findall?limit=10&page=1',
      auth: true,
      cached: true,
      flush: 'gameData:*',
    },
    {
      api: 'GET /game-data/find/:id',
      path: () => `/game-data/find/${ctx.gameDataId}`,
      auth: true,
      cached: true,
      flush: () => `gameData:${ctx.gameDataId}`,
      skipIf: () => !ctx.gameDataId,
    },
    {
      api: 'GET /asset-data/find/:id',
      path: () => `/asset-data/find/${ctx.assetId}`,
      auth: true,
      cached: true,
      flush: 'assetData:*',
      skipIf: () => !ctx.assetId,
    },
    {
      api: 'GET /asset-data/full-doc/:id',
      path: () => `/asset-data/full-doc/${ctx.assetId}`,
      auth: true,
      cached: true,
      flush: 'assetDataFull:*',
      skipIf: () => !ctx.assetId,
    },
    {
      api: 'GET /level-progress/user/popup',
      path: '/level-progress/user/popup',
      auth: true,
      cached: false,
    },
    {
      api: 'GET /level-progress/test',
      path: '/level-progress/test',
      auth: true,
      cached: false,
    },
    {
      api: 'GET /reward/daily-reward',
      path: '/reward/daily-reward',
      auth: true,
      cached: true,
      flush: `getDailyReward:user:${mongoId}:*`,
    },
    {
      api: 'GET /reward/reward-progress',
      path: '/reward/reward-progress',
      auth: true,
      cached: true,
      flush: `dailyRewardProgressData:user:${mongoId}`,
    },
    {
      api: 'GET /game-setting/user',
      path: '/game-setting/user',
      auth: true,
      cached: true,
      flush: `gameSettingData:user:${mongoId}`,
    },
    {
      api: 'GET /inventory/user',
      path: '/inventory/user',
      auth: true,
      cached: true,
      flush: `playerInventoryData:user:${mongoId}:*`,
    },
    {
      api: 'GET /inventory/profile/:playerId',
      path: () => `/inventory/profile/${ctx.playerId}`,
      auth: true,
      cached: false,
      skipIf: () => !ctx.playerId || ctx.playerId.length !== 10,
    },
    {
      api: 'GET /friend-req/friends/status',
      path: '/friend-req/friends/status',
      auth: true,
      cached: true,
      flush: `friendReqData:user:friends:${mongoId}`,
    },
    {
      api: 'GET /friend-req/friend/requests (sent)',
      path: '/friend-req/friend/requests?type=sent',
      auth: true,
      cached: true,
      flush: `friendReqData:user:${mongoId}`,
    },
    {
      api: 'GET /friend-req/friend/requests (received)',
      path: '/friend-req/friend/requests?type=received',
      auth: true,
      cached: true,
      flush: `friendReqData:user:${mongoId}`,
    },
    {
      api: 'GET /match-player-data/user',
      path: '/match-player-data/user?room_type=0&game_mode=0',
      auth: true,
      cached: false,
    },
    {
      api: 'GET /match-player-data/user-stats',
      path: '/match-player-data/user-stats?game_mode=0&season=0',
      auth: true,
      cached: false,
    },
    {
      api: 'POST /auth/login/guest (new user only)',
      path: '/auth/login/guest',
      method: 'POST',
      auth: false,
      cached: false,
      body: {
        auth_id: `bench-new-${Date.now()}`,
        primaryPlatform: 0,
      },
      skipWarm: true,
    },
  ];

  const rows = [];

  for (const ep of endpoints) {
    if (ep.skipIf?.()) {
      rows.push({
        api: ep.api,
        method: ep.method || 'GET',
        cached: ep.cached ? 'yes' : 'no',
        coldMs: '',
        warmMs: '',
        coldStatus: 'SKIP',
        warmStatus: '',
        ok: 'skipped',
      });
      continue;
    }

    const path = typeof ep.path === 'function' ? ep.path() : ep.path;

    if (ep.flush) {
      const pattern = typeof ep.flush === 'function' ? ep.flush() : ep.flush;
      if (pattern) await delPattern(pattern);
    }

    const cold = await timedFetch(path, {
      method: ep.method || 'GET',
      token: ep.auth ? token : undefined,
      body: ep.body,
    });

    let warm = { ms: '', status: '', ok: true };
    if (!ep.skipWarm) {
      warm = await timedFetch(path, {
        method: ep.method || 'GET',
        token: ep.auth ? token : undefined,
        body: ep.body,
      });
    }

    rows.push({
      api: ep.api,
      method: ep.method || 'GET',
      cached: ep.cached ? 'yes' : 'no',
      coldMs: cold.ms,
      warmMs: warm.ms === '' ? '' : warm.ms,
      coldStatus: cold.status,
      warmStatus: warm.status === '' ? '' : warm.status,
      ok: cold.ok && warm.ok !== false ? 'yes' : 'no',
    });
  }

  console.log('META\tGUEST_AUTH_ID\t' + AUTH_ID);
  console.log('META\tBASE_URL\t' + BASE);
  console.log('META\tPLAYER_ID\t' + playerId);
  console.log('META\tMONGO_USER_ID\t' + mongoId);
  console.log('');
  console.log(
    ['API', 'Method', 'Redis Cached', 'Cold Ms', 'Warm Ms', 'Cold Status', 'Warm Status', 'OK'].join(
      '\t',
    ),
  );

  for (const r of rows) {
    console.log(
      [
        r.api,
        r.method,
        r.cached,
        r.coldMs,
        r.warmMs,
        r.coldStatus,
        r.warmStatus,
        r.ok,
      ].join('\t'),
    );
  }

  await redis.quit();
}

main().catch(async (error) => {
  console.error(error);
  try {
    await redis.quit();
  } catch {}
  process.exit(1);
});
