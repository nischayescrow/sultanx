/**
 * API latency benchmark: cold Redis miss vs warm Redis hit.
 * Usage:
 *   API_BASE_URL=http://host:5000 node --env-file=.env scripts/api-bench.mjs
 *
 * Env (never hardcode secrets in this file):
 *   API_BASE_URL, PORT, REDIS_HOST, REDIS_PORT, REDIS_USERNAME, REDIS_PASSWORD
 */
import Redis from 'ioredis';

const BASE = (
  process.env.API_BASE_URL || `http://localhost:${process.env.PORT || 5000}`
).replace(/\/$/, '');

const skipRedisFlush = process.env.SKIP_REDIS_FLUSH === '1';

const redis = skipRedisFlush
  ? null
  : new Redis({
      host: process.env.REDIS_HOST,
      port: Number(process.env.REDIS_PORT),
      username: process.env.REDIS_USERNAME,
      password: process.env.REDIS_PASSWORD,
      keyPrefix: 'driftgame:',
      lazyConnect: true,
    });

async function delPattern(pattern) {
  if (!redis) return;
  const prefix = 'driftgame:';
  const stream = redis.scanStream({ match: prefix + pattern, count: 100 });
  for await (const keys of stream) {
    if (!keys.length) continue;
    const clean = keys.map((k) =>
      k.startsWith(prefix) ? k.slice(prefix.length) : k,
    );
    await redis.del(...clean);
  }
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
  const ms = Math.round(performance.now() - start);
  return { path, method, status, ok, ms, err };
}

async function guestLogin() {
  const auth_id = `bench-fastify-${Date.now()}`;
  const res = await fetch(`${BASE}/auth/login/guest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ auth_id }),
  });
  if (!res.ok)
    throw new Error(`guest login failed: ${res.status} ${await res.text()}`);
  return res.json();
}

function pad(s, n) {
  return String(s).padEnd(n);
}

async function main() {
  if (redis) {
    await redis.connect();
    console.log(`Benchmarking ${BASE} (Redis flush enabled)`);
  } else {
    console.log(
      `Benchmarking ${BASE} (no Redis flush: first call vs immediate repeat)`,
    );
  }

  const login = await guestLogin();
  const token = login.access_token;
  const refreshToken = login.refresh_token;
  const jwtPayload = JSON.parse(
    Buffer.from(token.split('.')[1], 'base64url').toString('utf8'),
  );
  const userId = String(jwtPayload.user_id);
  const playerId = login.data?.id;
  console.log(`Logged in mongoUser=${userId} playerId=${playerId}`);

  // Warm auth session is required; only flush data caches (not sessions).
  const cachePatterns = [
    `gameModeData:*`,
    `playerLevelData:*`,
    `carData:*`,
    `achievement:*`,
    `achievementProgress:*`,
    `playerInventoryData:*`,
    `gameSettingData:*`,
    `userLang:*`,
    `userData:${userId}:*`,
    `getDailyReward:user:${userId}:*`,
    `dailyRewardProgressData:user:${userId}`,
    `dailyRewardData:*`,
    `feedbackQueData:*`,
    `friendReqData:user:*`,
    `recentPlayersData:user:${userId}`,
    `leaderboard:*`,
  ];

  if (redis) {
    for (const p of cachePatterns) {
      await delPattern(p);
    }
    console.log('Flushed Redis data-cache patterns (sessions kept)');
  }

  let challengePath = null;
  let leaderboardPath = '/leaderboard/table?period=1&global=true';
  try {
    const gmRes = await fetch(`${BASE}/gamemode/findall?limit=5&page=0`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const gmJson = await gmRes.json();
    const modes = Array.isArray(gmJson?.data) ? gmJson.data : [];
    const ranked =
      modes.find(
        (g) => g.identity === 'DriftDual' || g.identity === 'Eliminate',
      ) ?? modes[0];
    const modeId = ranked?.id ?? ranked?._id;
    if (modeId) {
      challengePath = `/challenge/by-mode/${modeId}`;
      leaderboardPath = `/leaderboard/table?gameMode=${modeId}&period=1&global=true`;
    }
  } catch {
    /* optional */
  }

  const endpoints = [
    { name: 'GET /health', path: '/health', auth: false, cached: false },
    { name: 'GET /greet', path: '/greet?lang=en', auth: false, cached: false },
    {
      name: 'POST /auth/login/guest',
      path: '/auth/login/guest',
      method: 'POST',
      auth: false,
      cached: false,
      body: { auth_id: `bench-guest-measure-${Date.now()}` },
      skipSecond: true,
    },
    {
      name: 'GET /gamemode/findall',
      path: '/gamemode/findall?limit=20&page=0',
      auth: true,
      cached: true,
      flush: 'gameModeData:*',
    },
    ...(challengePath
      ? [
          {
            name: 'GET /challenge/by-mode/:id',
            path: challengePath,
            auth: true,
            cached: true,
            flush: 'challenge:*',
          },
        ]
      : []),
    {
      name: 'GET /playerlevel/findall',
      path: '/playerlevel/findall',
      auth: true,
      cached: true,
      flush: 'playerLevelData:*',
    },
    {
      name: 'GET /inventory/user',
      path: '/inventory/user',
      auth: true,
      cached: true,
      flush: `playerInventoryData:user:${userId}*`,
    },
    {
      name: 'GET /inventory/profile/:playerId',
      path: `/inventory/profile/${playerId}`,
      auth: true,
      cached: true,
      flush: `playerInventoryData:user:${userId}*`,
    },
    {
      name: 'GET /game-setting/user',
      path: `/game-setting/user`,
      auth: true,
      cached: true,
      flush: `gameSettingData:user:${userId}`,
    },
    {
      name: 'GET /user/find',
      path: `/user/find`,
      auth: true,
      cached: true,
      flush: `userData:${userId}:*`,
    },
    {
      name: 'GET /user/search',
      path: `/user/search?text=a&limit=5&page=1`,
      auth: true,
      cached: false,
    },
    {
      name: 'GET /store/list?assetType=car_skin',
      path: '/store/list?assetType=car_skin',
      auth: true,
      cached: true,
      flush: 'store:*',
    },
    {
      name: 'GET /score-config/findall',
      path: '/score-config/findall?limit=5&page=0',
      auth: true,
      cached: true,
      flush: 'scoreConfig:*',
    },
    {
      name: 'GET /game-data/findall',
      path: '/game-data/findall?limit=5&page=0',
      auth: true,
      cached: false,
    },
    {
      name: 'GET /reward/daily-reward',
      path: '/reward/daily-reward',
      auth: true,
      cached: true,
      flush: `getDailyReward:user:${userId}:*`,
    },
    {
      name: 'GET /reward/reward-progress',
      path: '/reward/reward-progress',
      auth: true,
      cached: true,
      flush: `dailyRewardProgressData:user:${userId}`,
    },
    {
      name: 'GET /achievement-progress/user',
      path: '/achievement-progress/user',
      auth: true,
      cached: true,
      flush: `achievement-progress:user:${userId}:*`,
    },
    {
      name: 'GET /feedback-question/findall',
      path: '/feedback-question/findall',
      auth: true,
      cached: true,
      flush: 'feedbackQueData:*',
    },
    {
      name: 'GET /leaderboard/table',
      path: leaderboardPath,
      auth: true,
      cached: true,
      flush: 'leaderboard:*',
    },
    {
      name: 'GET /friend-req/friends/status',
      path: '/friend-req/friends/status',
      auth: true,
      cached: true,
      flush: `friendReqData:user:friends:${userId}`,
    },
    {
      name: 'GET /friend-req/friend/requests?type=received',
      path: '/friend-req/friend/requests?type=received',
      auth: true,
      cached: true,
      flush: `friendReqData:user:${userId}`,
    },
    {
      name: 'GET /recent-player/list',
      path: '/recent-player/list',
      auth: true,
      cached: true,
      flush: `recentPlayersData:user:${userId}`,
    },
    {
      name: 'GET /level-progress/user/popup',
      path: '/level-progress/user/popup',
      auth: true,
      cached: false,
    },
    {
      name: 'GET /match-player-data/user',
      path: '/match-player-data/user?room_type=0&game_mode=0',
      auth: true,
      cached: false,
    },
    {
      name: 'GET /match-player-data/user-stats',
      path: '/match-player-data/user-stats?game_mode=0&season=0',
      auth: true,
      cached: false,
    },
    {
      name: 'GET /auth/refresh',
      path: '/auth/refresh',
      auth: 'refresh',
      cached: false,
      skipSecond: true,
    },
  ];

  const rows = [];

  for (const ep of endpoints) {
    if (ep.flush) await delPattern(ep.flush);

    const authToken =
      ep.auth === 'refresh' ? refreshToken : ep.auth ? token : undefined;

    const cold = await timedFetch(ep.path, {
      method: ep.method || 'GET',
      token: authToken,
      body: ep.body,
    });

    let warm = { ms: '-', status: '-', ok: true };
    if (!ep.skipSecond) {
      warm = await timedFetch(ep.path, {
        method: ep.method || 'GET',
        token: authToken,
        body: ep.body,
      });
    }

    rows.push({
      name: ep.name,
      cached: ep.cached ? 'yes' : 'no',
      coldMs: cold.ms,
      warmMs: warm.ms === '-' ? '-' : warm.ms,
      coldStatus: cold.status,
      warmStatus: warm.status === '-' ? '-' : warm.status,
      ok: cold.ok && warm.ok !== false,
      err: cold.err || warm.err || '',
    });
  }

  console.log('\nAPI response times (ms)');
  console.log(
    `${pad('API', 48)} ${pad('cached', 8)} ${pad('cold', 8)} ${pad('warm', 8)} ${pad('status', 12)} ok`,
  );
  console.log('-'.repeat(100));
  for (const r of rows) {
    console.log(
      `${pad(r.name, 48)} ${pad(r.cached, 8)} ${pad(r.coldMs, 8)} ${pad(r.warmMs, 8)} ${pad(`${r.coldStatus}/${r.warmStatus}`, 12)} ${r.ok ? 'Y' : 'N'} ${r.err}`,
    );
  }

  const slow = rows
    .filter((r) => typeof r.coldMs === 'number' && r.coldMs >= 500)
    .sort((a, b) => b.coldMs - a.coldMs);

  console.log('\nSlow APIs (cold >= 500ms):');
  if (!slow.length) console.log('  (none)');
  else
    slow.forEach((r) =>
      console.log(`  ${r.name}: cold=${r.coldMs}ms warm=${r.warmMs}ms`),
    );

  // Machine-readable for later
  const out = { base: BASE, userId, rows, slow };
  console.log('\nJSON_RESULT_START');
  console.log(JSON.stringify(out, null, 2));
  console.log('JSON_RESULT_END');

  await redis?.quit();
}

main().catch(async (e) => {
  console.error(e);
    try {
      await redis?.quit();
    } catch {}
  process.exit(1);
});
