/**
 * Benchmark PATCH /match-player-data/update with scoreBoard in response.
 * Usage: node --env-file=.env scripts/settle-scoreboard-bench.mjs [iterations]
 */
const BASE = (
  process.env.API_BASE_URL || `http://localhost:${process.env.PORT || 5000}`
).replace(/\/$/, '');

const ITERATIONS = Math.max(1, Number(process.argv[2] || 5));

async function guestLogin(authId) {
  const res = await fetch(`${BASE}/auth/login/guest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ auth_id: authId, primaryPlatform: 0 }),
  });
  if (!res.ok) throw new Error(`login failed: ${res.status}`);
  return res.json();
}

async function timedFetch(path, { method = 'GET', token, body } = {}) {
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body) headers['Content-Type'] = 'application/json';

  const start = performance.now();
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => null);
  return {
    status: res.status,
    ms: Math.round(performance.now() - start),
    body: json,
    ok: res.ok,
  };
}

async function resolveGameModeId(token) {
  const res = await timedFetch('/gamemode/findall?limit=5&page=1', { token });
  const rows = res.body?.data ?? [];
  const first = Array.isArray(rows) ? rows[0] : null;
  return first?._id ? String(first._id) : first?.id ? String(first.id) : null;
}

async function runOnce(i) {
  const authId = `bench-settle-${Date.now()}-${i}`;
  const login = await guestLogin(authId);
  const token = login.access_token;
  const gameModeId = await resolveGameModeId(token);
  if (!gameModeId) throw new Error('No game mode found');

  const roomId = `bench-room-${Date.now()}-${i}`;
  const create = await timedFetch('/match-history/create', {
    method: 'POST',
    token,
    body: {
      room_id: roomId,
      game_mode: gameModeId,
      started_at: new Date().toISOString(),
      room_type: 0,
      isPrivateRoom: false,
    },
  });
  if (!create.ok) {
    throw new Error(`create match failed: ${create.status}`);
  }

  const matchId = create.body?.match_id ?? create.body?.data?.match_id;
  if (!matchId) throw new Error('match_id missing from create response');

  const settle = await timedFetch('/match-player-data/update', {
    method: 'PATCH',
    token,
    body: {
      match_id: String(matchId),
      is_master: true,
      position: 1,
      finished: true,
      finish_time_ms: 120,
      xp: 25,
      coins: 5,
      drift_score: 2500,
      top_speed: 185,
      longest_drift_time: 8,
      nitro_usage: 2,
      crashes: 0,
      room_type: 0,
    },
  });

  return {
    createMs: create.ms,
    settleMs: settle.ms,
    settleOk: settle.ok,
    hasScoreBoard: Boolean(settle.body?.scoreBoard),
    scoreBoardKeys: settle.body?.scoreBoard
      ? Object.keys(settle.body.scoreBoard).length
      : 0,
    preMatchLevel: settle.body?.scoreBoard?.level,
    totalXp: settle.body?.scoreBoard?.total_xp,
  };
}

async function main() {
  console.log(`Settle+scoreBoard benchmark @ ${BASE} (${ITERATIONS} runs)\n`);

  const health = await timedFetch('/health');
  if (!health.ok) {
    throw new Error(`Server not reachable at ${BASE} (health=${health.status})`);
  }

  const rows = [];
  for (let i = 0; i < ITERATIONS; i++) {
    const row = await runOnce(i + 1);
    rows.push(row);
    console.log(
      `#${i + 1} settle=${row.settleMs}ms create=${row.createMs}ms scoreBoard=${row.hasScoreBoard} keys=${row.scoreBoardKeys} level=${row.preMatchLevel}`,
    );
  }

  const settleTimes = rows.map((r) => r.settleMs);
  const sum = settleTimes.reduce((a, b) => a + b, 0);
  const avg = Math.round(sum / settleTimes.length);
  const min = Math.min(...settleTimes);
  const max = Math.max(...settleTimes);
  const sorted = [...settleTimes].sort((a, b) => a - b);
  const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];

  console.log('\n--- PATCH /match-player-data/update (with scoreBoard) ---');
  console.log(`runs=${ITERATIONS} avg=${avg}ms min=${min}ms max=${max}ms p95=${p95}ms`);
  console.log(
    `scoreBoard present=${rows.filter((r) => r.hasScoreBoard).length}/${ITERATIONS}`,
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
