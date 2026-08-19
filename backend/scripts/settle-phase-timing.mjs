/**
 * Settle phase timing: instruments each phase of savePlayerMatchData
 * by calling the API multiple times and measuring sub-timings via
 * separate targeted calls that isolate each phase's cost.
 *
 * Usage: node --env-file=.env scripts/settle-phase-timing.mjs [iterations]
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

/**
 * Measures individual sub-operations that correspond to phases inside
 * savePlayerMatchData, using the same user + match context.
 */
async function runOnce(i) {
  const authId = `phase-timing-${Date.now()}-${i}`;
  const login = await guestLogin(authId);
  const token = login.access_token;
  const gameModeId = await resolveGameModeId(token);
  if (!gameModeId) throw new Error('No game mode found');

  // --- Measure: matchHistory.findById (used at line 422) ---
  const roomId = `phase-room-${Date.now()}-${i}`;
  const createMatch = await timedFetch('/match-history/create', {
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
  if (!createMatch.ok) throw new Error(`create match failed: ${createMatch.status}`);
  const matchId = String(createMatch.body?.match_id ?? createMatch.body?.data?.match_id);
  const createMatchMs = createMatch.ms;

  // Measure: GET match by id (simulates matchHistoryService.findById)
  const findMatchStart = performance.now();
  await timedFetch(`/match-history/find/${matchId}`, { token });
  const findMatchMs = Math.round(performance.now() - findMatchStart);

  // Measure: user/find (simulates getScoreboardLevelSnapshot)
  const userFindStart = performance.now();
  await timedFetch('/user/find', { token });
  const userFindMs = Math.round(performance.now() - userFindStart);

  // Measure: GET /match-player-data/user (simulates resolveUnsettledPlayerRowId + winStreak + firstMatchOfDay)
  const matchPlayerDataQueryStart = performance.now();
  await timedFetch('/match-player-data/user?room_type=0&game_mode=0', { token });
  const matchPlayerDataQueryMs = Math.round(performance.now() - matchPlayerDataQueryStart);

  // --- Full settle call ---
  const settleStart = performance.now();
  const settle = await timedFetch('/match-player-data/update', {
    method: 'PATCH',
    token,
    body: {
      match_id: matchId,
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
  const settleMs = Math.round(performance.now() - settleStart);

  // --- Second settle (idempotent — measures just findMatch + resolveUnsettled check) ---
  const idempotentStart = performance.now();
  const settle2 = await timedFetch('/match-player-data/update', {
    method: 'PATCH',
    token,
    body: {
      match_id: matchId,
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
  const idempotentMs = Math.round(performance.now() - idempotentStart);

  return {
    createMatchMs,
    findMatchMs,
    userFindMs,
    matchPlayerDataQueryMs,
    settleMs,
    idempotentMs,
    settleOk: settle.ok,
    hasScoreBoard: Boolean(settle.body?.scoreBoard),
  };
}

async function main() {
  console.log(`Phase timing @ ${BASE} (${ITERATIONS} runs)\n`);

  const health = await timedFetch('/health');
  if (!health.ok) throw new Error(`Server not reachable (health=${health.status})`);

  const rows = [];
  for (let i = 0; i < ITERATIONS; i++) {
    const row = await runOnce(i + 1);
    rows.push(row);
    console.log(
      `#${i + 1}  settle=${row.settleMs}ms  idempotent=${row.idempotentMs}ms  ` +
      `findMatch=${row.findMatchMs}ms  userFind=${row.userFindMs}ms  ` +
      `matchPlyQuery=${row.matchPlayerDataQueryMs}ms  createMatch=${row.createMatchMs}ms  ` +
      `scoreBoard=${row.hasScoreBoard}`,
    );
  }

  const avg = (arr) => Math.round(arr.reduce((a, b) => a + b, 0) / arr.length);

  console.log('\n--- AVERAGES ---');
  console.log(`Full settle (with scoreBoard):  ${avg(rows.map(r => r.settleMs))}ms`);
  console.log(`Idempotent (already settled):   ${avg(rows.map(r => r.idempotentMs))}ms`);
  console.log(`  → overhead = findMatch + resolveUnsettled check only`);
  console.log(`findMatch (GET by id):          ${avg(rows.map(r => r.findMatchMs))}ms`);
  console.log(`userFind (level snapshot):      ${avg(rows.map(r => r.userFindMs))}ms`);
  console.log(`matchPlayerData query:          ${avg(rows.map(r => r.matchPlayerDataQueryMs))}ms`);
  console.log(`createMatch (for context):      ${avg(rows.map(r => r.createMatchMs))}ms`);

  const avgSettle = avg(rows.map(r => r.settleMs));
  const avgIdempotent = avg(rows.map(r => r.idempotentMs));
  const phaseBCost = avgSettle - avgIdempotent;

  console.log('\n--- PHASE BREAKDOWN (estimated) ---');
  console.log(`Phase: findMatch + resolveUnsettled:       ~${avgIdempotent}ms  (idempotent path)`);
  console.log(`Phase: preMatchLevel + config + scoreCtx:  ~${avg(rows.map(r => r.userFindMs))}ms  (parallel, ~userFind)`);
  console.log(`Phase: claimSettle + PhaseB + scoreboard:  ~${phaseBCost}ms  (settle - idempotent)`);
  console.log(`  This includes: claimSettle (Mongo write) + achievements + wallet + score calc`);
  console.log(`\nTotal avg settle: ${avgSettle}ms`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
