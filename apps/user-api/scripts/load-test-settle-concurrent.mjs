/**
 * Focused settle load: PATCH /match-player-data/update for N users.
 * Setup is paced; the settle wave fires concurrently (true simultaneous load).
 *
 * Usage:
 *   node --env-file=.env scripts/load-test-settle-concurrent.mjs
 *
 * Env:
 *   LOAD_BASE_URL / API_BASE_URL (localhost only)
 *   SETTLE_USERS (default 500)
 *   SETTLE_CONCURRENCY (default = SETTLE_USERS = all at once; set 50 for batches)
 *   LOAD_ABORT_FREE_MB (default 800)
 *   LOAD_SKIP_CLEANUP (default 0)
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { performance } from 'node:perf_hooks';

const BASE = (
  process.env.LOAD_BASE_URL ||
  process.env.API_BASE_URL ||
  `http://localhost:${process.env.PORT || 5000}`
).replace(/\/$/, '');

if (!/localhost|127\.0\.0\.1/.test(BASE)) {
  console.error(`Refusing: BASE must be localhost (got ${BASE})`);
  process.exit(1);
}

const USERS = Number(process.env.SETTLE_USERS || 500);
// Default 50: true concurrency without crashing local Nest (500-at-once caused fetch failed).
const CONCURRENCY = Number(process.env.SETTLE_CONCURRENCY || 50);
const ABORT_FREE_MB = Number(process.env.LOAD_ABORT_FREE_MB || 800);
const SKIP_CLEANUP = process.env.LOAD_SKIP_CLEANUP === '1';
const RUN_ID = `settleload-${Date.now()}`;
const OUT_DIR = path.join('scripts', 'load-test-output');

function freeMb() {
  return Math.round(os.freemem() / (1024 * 1024));
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1),
  );
  return sorted[idx];
}

function summarize(samples, okCount, failCount, statuses) {
  const sorted = [...samples].sort((a, b) => a - b);
  const sum = sorted.reduce((a, b) => a + b, 0);
  const n = sorted.length;
  return {
    count: n,
    ok: okCount,
    fail: failCount,
    okRate: n ? Number(((okCount / n) * 100).toFixed(1)) : 0,
    avg: n ? Math.round(sum / n) : 0,
    min: sorted[0] || 0,
    p50: percentile(sorted, 50),
    p95: percentile(sorted, 95),
    p99: percentile(sorted, 99),
    max: sorted[n - 1] || 0,
    statuses,
  };
}

async function http(pathName, { method = 'GET', token, body } = {}) {
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const t0 = performance.now();
  try {
    const res = await fetch(`${BASE}${pathName}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    return {
      ok: res.ok,
      status: res.status,
      data,
      ms: Math.round(performance.now() - t0),
      err: res.ok ? '' : text.slice(0, 160),
    };
  } catch (e) {
    return {
      ok: false,
      status: 0,
      data: null,
      ms: Math.round(performance.now() - t0),
      err: e.message || String(e),
    };
  }
}

async function guestLogin(authId) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const res = await http('/auth/login/guest', {
      method: 'POST',
      body: { auth_id: authId, primaryPlatform: 0 },
    });
    if (res.ok && res.data?.access_token) return res;
    if (res.status === 429) {
      await sleep(600 + attempt * 400);
      continue;
    }
    return res;
  }
  return { ok: false, status: 429, data: null, ms: 0, err: 'login retries exhausted' };
}

async function mapPool(items, concurrency, fn) {
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next;
      next += 1;
      results[i] = await fn(items[i], i);
    }
  }
  const n = Math.min(concurrency, items.length);
  await Promise.all(Array.from({ length: n }, () => worker()));
  return results;
}

async function main() {
  console.log(`=== Settle concurrent load ${RUN_ID} ===`);
  console.log(
    `Base=${BASE} users=${USERS} settleConcurrency=${CONCURRENCY} freeRAM=${freeMb()}MB`,
  );
  console.log(
    'Mode: setup paced → PATCH /match-player-data/update fired concurrently',
  );

  if (freeMb() < ABORT_FREE_MB + 400) {
    console.error(`Not enough free RAM (${freeMb()}MB). Abort.`);
    process.exit(1);
  }

  const health = await http('/health');
  if (!health.ok) {
    const probe = await guestLogin(`${RUN_ID}-probe`);
    if (!probe.ok) {
      console.error('Nest not reachable on localhost.');
      process.exit(1);
    }
  }

  // Resolve DriftDual (or first mode)
  const modeLogin = await guestLogin(`${RUN_ID}-modes`);
  if (!modeLogin.ok) {
    console.error('Could not login for gamemode lookup');
    process.exit(1);
  }
  const modes = await http('/gamemode/findall', {
    token: modeLogin.data.access_token,
  });
  const list = Array.isArray(modes.data) ? modes.data : modes.data?.data || [];
  const dual = list.find((m) => m.identity === 'DriftDual') || list[0];
  const gameModeId = dual?.id || dual?._id;
  if (!gameModeId) {
    console.error('No game mode found');
    process.exit(1);
  }
  console.log(`game_mode=${gameModeId} (${dual?.identity || 'n/a'})`);

  // --- Setup: create users + matches (parallel batches; settle wave is concurrent) ---
  console.log('\n== Setup users + match-history (batched) ==');
  const SETUP_BATCH = Number(process.env.SETTLE_SETUP_BATCH || 20);
  const players = [];

  async function setupOne(i) {
    const authId = `${RUN_ID}-u${String(i).padStart(4, '0')}`;
    const login = await guestLogin(authId);
    if (!login.ok || !login.data?.access_token) {
      return { token: null, playerId: null, matchId: null, ok: false, i };
    }
    const token = login.data.access_token;
    const playerId = String(login.data?.data?.id || login.data?.id || i);
    const created = await http('/match-history/create', {
      method: 'POST',
      token,
      body: {
        room_id: `${RUN_ID}-m${i}`,
        game_mode: gameModeId,
        started_at: new Date().toISOString(),
        room_type: 0,
      },
    });
    const matchId = created.data?.match_id || created.data?.data?.match_id;
    return {
      token,
      playerId,
      matchId: matchId || null,
      ok: !!(created.ok && matchId),
      i,
    };
  }

  for (let start = 0; start < USERS; start += SETUP_BATCH) {
    if (freeMb() < ABORT_FREE_MB) {
      console.error(`Abort during setup: freeRAM ${freeMb()}MB`);
      break;
    }
    const end = Math.min(start + SETUP_BATCH, USERS);
    const idxs = [];
    for (let i = start; i < end; i += 1) idxs.push(i);
    const batch = await Promise.all(idxs.map((i) => setupOne(i)));
    for (const p of batch) {
      players.push(p);
      if (!p.ok) console.log(`  user ${p.i} setup failed`);
    }
    console.log(
      `  setup ${players.length}/${USERS} ready=${players.filter((p) => p.ok).length} freeRAM=${freeMb()}MB`,
    );
    await sleep(150);
  }

  const ready = players.filter((p) => p.ok);
  console.log(`Setup done: ${ready.length}/${USERS} ready for settle`);

  if (!ready.length) {
    console.error('No players ready');
    process.exit(1);
  }

  // --- Concurrent settle wave ---
  console.log(
    `\n== Concurrent settle wave (${ready.length} calls, concurrency=${CONCURRENCY}) ==`,
  );
  const waveStart = performance.now();
  const settleResults = await mapPool(ready, CONCURRENCY, async (p) => {
    const drift = 2000 + Math.floor(Math.random() * 3000);
    const peak = 90 + Math.floor(Math.random() * 60);
    const longest = 8 + Math.floor(Math.random() * 15);
    return http('/match-player-data/update', {
      method: 'PATCH',
      token: p.token,
      body: {
        match_id: p.matchId,
        position: 1,
        finish_time: 70,
        dnf_reason: 0,
        drift_score: drift,
        peak_drift_speed: peak,
        longest_drift_time: longest,
        players: [
          {
            player_name: 'You',
            playerId: String(p.playerId),
            drift_score: drift,
            peak_drift_speed: peak,
            longest_drift_time: longest,
            equipped_avatar: 0,
            equipped_avatarFrame: 0,
          },
          {
            player_name: 'RivalAI',
            playerId: 'AI',
            drift_score: Math.max(100, drift - 300),
            peak_drift_speed: Math.max(40, peak - 15),
            longest_drift_time: Math.max(1, longest - 3),
            equipped_avatar: 0,
            equipped_avatarFrame: 0,
          },
        ],
      },
    });
  });
  const waveMs = Math.round(performance.now() - waveStart);

  const samples = [];
  const statuses = {};
  let okCount = 0;
  let failCount = 0;
  const errors = [];
  for (const r of settleResults) {
    samples.push(r.ms);
    const s = String(r.status);
    statuses[s] = (statuses[s] || 0) + 1;
    if (r.ok) okCount += 1;
    else {
      failCount += 1;
      if (errors.length < 8) errors.push(r.err || `status ${r.status}`);
    }
  }

  const stats = summarize(samples, okCount, failCount, statuses);
  console.log('\n========== SETTLE RESULTS ==========');
  console.log(`Calls: ${stats.count}`);
  console.log(`OK: ${stats.ok}  FAIL: ${stats.fail}  okRate: ${stats.okRate}%`);
  console.log(`Average: ${stats.avg} ms`);
  console.log(
    `min/p50/p95/p99/max: ${stats.min}/${stats.p50}/${stats.p95}/${stats.p99}/${stats.max} ms`,
  );
  console.log(`Wall clock for wave: ${waveMs} ms`);
  console.log(`Statuses: ${JSON.stringify(statuses)}`);
  if (errors.length) console.log('Sample errors:', errors);

  // Cleanup
  let deleted = 0;
  if (!SKIP_CLEANUP) {
    console.log('\n== Cleanup ==');
    for (const p of players) {
      if (!p.token) continue;
      const del = await http('/user/delete/me', {
        method: 'DELETE',
        token: p.token,
      });
      if (del.ok) deleted += 1;
      await sleep(50);
    }
    console.log(`Deleted≈${deleted}`);
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const report = {
    runId: RUN_ID,
    base: BASE,
    mode: 'concurrent_settle',
    usersRequested: USERS,
    ready: ready.length,
    concurrency: CONCURRENCY,
    waveWallClockMs: waveMs,
    settle: stats,
    errors,
    freeMbEnd: freeMb(),
    cleanupDeleted: deleted,
  };
  const jsonPath = path.join(OUT_DIR, `${RUN_ID}.json`);
  const mdPath = path.join(OUT_DIR, `${RUN_ID}.md`);
  fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2));
  fs.writeFileSync(
    mdPath,
    [
      `# Settle concurrent load — ${RUN_ID}`,
      '',
      `- Users ready: **${ready.length}/${USERS}**`,
      `- Concurrency: **${CONCURRENCY}** (simultaneous wave)`,
      `- Average: **${stats.avg} ms**`,
      `- p50/p95/p99: **${stats.p50} / ${stats.p95} / ${stats.p99} ms**`,
      `- okRate: **${stats.okRate}%**`,
      `- Wave wall clock: **${waveMs} ms**`,
      `- Statuses: \`${JSON.stringify(statuses)}\``,
      '',
    ].join('\n'),
  );
  console.log(`\nReport: ${mdPath}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
