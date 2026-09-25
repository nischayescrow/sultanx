/**
 * Safe local load test: virtual game-player journeys (HTTP + Socket.IO).
 * Default target: http://localhost:5000 — never point at live/prod hosts.
 *
 * Usage:
 *   node --env-file=.env scripts/load-test-player-journey.mjs
 *
 * Env:
 *   LOAD_BASE_URL / API_BASE_URL  (default http://localhost:5000)
 *   LOAD_MAX_USERS                (default 200)
 *   LOAD_SPIKE_USERS              (default 250)
 *   LOAD_SPIKE_SEC                (default 45)
 *   LOAD_SOAK_SEC                 (default 300)
 *   LOAD_ABORT_FREE_MB            (default 800)
 *   LOAD_BATCH_SIZE               (default 20)
 *   LOAD_SKIP_CLEANUP             (default 0)
 */
import { io } from 'socket.io-client';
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
  console.error(
    `Refusing to run: LOAD_BASE_URL must be localhost (got ${BASE})`,
  );
  process.exit(1);
}

const MAX_USERS = Number(process.env.LOAD_MAX_USERS || 200);
const SPIKE_USERS = Number(process.env.LOAD_SPIKE_USERS || 250);
const SPIKE_SEC = Number(process.env.LOAD_SPIKE_SEC || 45);
const SOAK_SEC = Number(process.env.LOAD_SOAK_SEC || 300);
const HOLD_SEC = Number(process.env.LOAD_HOLD_SEC || 60);
const ABORT_FREE_MB = Number(process.env.LOAD_ABORT_FREE_MB || 800);
const BATCH_SIZE = Number(process.env.LOAD_BATCH_SIZE || 20);
const SKIP_CLEANUP = process.env.LOAD_SKIP_CLEANUP === '1';

const RUN_ID = `loadtest-${Date.now()}`;
const OUT_DIR = path.join('scripts', 'load-test-output');

const apiStats = new Map();
const socketStats = new Map();
const players = [];
let aborted = false;
let abortReason = '';
let gameModeId = null;
let phaseName = 'init';

function freeMb() {
  return Math.round(os.freemem() / (1024 * 1024));
}

function ensureStat(map, key) {
  if (!map.has(key)) {
    map.set(key, {
      key,
      count: 0,
      ok: 0,
      fail: 0,
      statuses: {},
      samples: [],
      errors: [],
    });
  }
  return map.get(key);
}

function recordSample(stat, ms, ok, status, err) {
  stat.count += 1;
  if (ok) stat.ok += 1;
  else stat.fail += 1;
  const s = String(status ?? 'err');
  stat.statuses[s] = (stat.statuses[s] || 0) + 1;
  stat.samples.push(ms);
  if (!ok && err && stat.errors.length < 8) {
    stat.errors.push(String(err).slice(0, 180));
  }
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1),
  );
  return sorted[idx];
}

function summarize(map) {
  return [...map.values()]
    .map((s) => {
      const sorted = [...s.samples].sort((a, b) => a - b);
      return {
        key: s.key,
        count: s.count,
        ok: s.ok,
        fail: s.fail,
        okRate: s.count ? Number(((s.ok / s.count) * 100).toFixed(1)) : 0,
        p50: percentile(sorted, 50),
        p95: percentile(sorted, 95),
        p99: percentile(sorted, 99),
        max: sorted[sorted.length - 1] || 0,
        statuses: s.statuses,
        errors: s.errors,
      };
    })
    .sort((a, b) => b.p95 - a.p95);
}

async function http(label, pathName, { method = 'GET', token, body } = {}) {
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const t0 = performance.now();
  let status = 0;
  let data = null;
  let err = '';
  try {
    const res = await fetch(`${BASE}${pathName}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    status = res.status;
    const text = await res.text();
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    const ok = res.ok;
    recordSample(ensureStat(apiStats, label), Math.round(performance.now() - t0), ok, status, !ok ? text.slice(0, 120) : '');
    return { ok, status, data, ms: Math.round(performance.now() - t0) };
  } catch (e) {
    err = e.message || String(e);
    recordSample(ensureStat(apiStats, label), Math.round(performance.now() - t0), false, 0, err);
    return { ok: false, status: 0, data: null, ms: Math.round(performance.now() - t0), err };
  }
}

function waitEvent(socket, event, timeoutMs = 12000, pred) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, onEvent);
      reject(new Error(`timeout ${event}`));
    }, timeoutMs);
    function onEvent(payload) {
      if (pred && !pred(payload)) return;
      clearTimeout(timer);
      socket.off(event, onEvent);
      resolve(payload);
    }
    socket.on(event, onEvent);
  });
}

function emitAck(socket, event, payload, timeoutMs = 12000) {
  return new Promise((resolve) => {
    const t0 = performance.now();
    const timer = setTimeout(() => {
      recordSample(ensureStat(socketStats, event), Math.round(performance.now() - t0), false, 'timeout', 'ack timeout');
      resolve({ ok: false, timeout: true });
    }, timeoutMs);
    socket.emit(event, payload ?? {}, (ack) => {
      clearTimeout(timer);
      const ok = !!ack?.ok || ack?.status === 200 || ack?.status === 201;
      recordSample(
        ensureStat(socketStats, event),
        Math.round(performance.now() - t0),
        ok || ack?.ok === true,
        ack?.status ?? (ack?.ok ? 200 : 0),
        ok ? '' : JSON.stringify(ack || {}).slice(0, 120),
      );
      resolve(ack || { ok: false });
    });
  });
}

function checkAbort(context) {
  const free = freeMb();
  if (free < ABORT_FREE_MB) {
    aborted = true;
    abortReason = `free RAM ${free}MB < ${ABORT_FREE_MB}MB during ${context}`;
    return true;
  }
  return false;
}

async function sleep(ms) {
  await new Promise((r) => setTimeout(r, ms));
}

async function guestLoginWithRetry(authId) {
  // Global IP throttle: short ~20/sec, sustained ~120/min — pace + retry.
  let last = null;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    last = await http('POST /auth/login/guest', '/auth/login/guest', {
      method: 'POST',
      body: { auth_id: authId, primaryPlatform: 0 },
    });
    if (last.ok && last.data?.access_token) return last;
    if (last.status === 429) {
      await sleep(700 + attempt * 400);
      continue;
    }
    break;
  }
  return last;
}

async function createPlayer(index) {
  const authId = `${RUN_ID}-u${String(index).padStart(4, '0')}`;
  const login = await guestLoginWithRetry(authId);
  if (!login.ok || !login.data?.access_token) {
    return {
      index,
      authId,
      ok: false,
      err: `login ${login.status}`,
    };
  }

  const token = login.data.access_token;
  let mongoId = '';
  try {
    const payload = JSON.parse(
      Buffer.from(token.split('.')[1], 'base64url').toString('utf8'),
    );
    mongoId = String(payload.user_id || '');
  } catch {
    // ignore
  }

  const playerId = String(login.data?.data?.id || login.data?.id || '');
  const socket = io(`${BASE}/socket`, {
    auth: { token },
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
    timeout: 12000,
  });

  const tSock = performance.now();
  try {
    const welcome = await waitEvent(
      socket,
      'message',
      15000,
      (p) => p?.status === 202 || p?.status === 401,
    );
    const ok = welcome?.status === 202;
    recordSample(
      ensureStat(socketStats, 'connect+welcome'),
      Math.round(performance.now() - tSock),
      ok,
      welcome?.status,
      ok ? '' : JSON.stringify(welcome).slice(0, 100),
    );
    if (!ok) {
      socket.close();
      return { index, authId, mongoId, token, playerId, ok: false, err: 'welcome' };
    }
  } catch (e) {
    recordSample(
      ensureStat(socketStats, 'connect+welcome'),
      Math.round(performance.now() - tSock),
      false,
      'err',
      e.message,
    );
    socket.close();
    return { index, authId, mongoId, token, playerId, ok: false, err: e.message };
  }

  // Boot APIs (real player cold start)
  await http('GET /user/find', '/user/find', { token });
  await http('GET /inventory/user', '/inventory/user', { token });
  await http('GET /game-setting/user', '/game-setting/user', { token });
  await http('GET /missions/board', '/missions/board', { token });
  await http('GET /player-rank-state/user', '/player-rank-state/user', { token });
  await http('GET /friend-req/friends/status', '/friend-req/friends/status', { token });

  return {
    index,
    authId,
    mongoId,
    token,
    playerId,
    socket,
    ok: true,
    role: index % 10 < 3 ? 'match' : index % 10 < 5 ? 'social' : 'lobby',
    alive: true,
  };
}

async function lobbyTick(player) {
  if (!player.alive || !player.socket?.connected) return;
  await emitAck(player.socket, 'friend:online:get');
  if (Math.random() < 0.35) {
    await emitAck(player.socket, 'player:status:set', { live_status: 1 });
  }
  if (Math.random() < 0.25) {
    await http('GET /friend-req/friends/status', '/friend-req/friends/status', {
      token: player.token,
    });
  }
  if (Math.random() < 0.15) {
    await emitAck(player.socket, 'undermaintainance:get-status', { version: '1' });
  }
}

async function matchTick(player) {
  if (!player.alive || !gameModeId) return;
  const roomId = `${RUN_ID}-m${player.index}-${Date.now()}`;
  const created = await http('POST /match-history/create', '/match-history/create', {
    method: 'POST',
    token: player.token,
    body: {
      room_id: roomId,
      game_mode: gameModeId,
      started_at: new Date().toISOString(),
      room_type: 0,
    },
  });
  const matchId = created.data?.match_id || created.data?.data?.match_id;
  if (!created.ok || !matchId) return;

  const drift = 1000 + Math.floor(Math.random() * 4000);
  const peak = 80 + Math.floor(Math.random() * 80);
  const longest = 5 + Math.floor(Math.random() * 20);
  const selfId = String(player.playerId || 'AI');

  await http('PATCH /match-player-data/update', '/match-player-data/update', {
    method: 'PATCH',
    token: player.token,
    body: {
      match_id: matchId,
      position: 1,
      finish_time: 60 + Math.floor(Math.random() * 40),
      dnf_reason: 0,
      drift_score: drift,
      peak_drift_speed: peak,
      longest_drift_time: longest,
      // DriftDual/Eliminate require lobby players rows
      players: [
        {
          player_name: `P${player.index}`,
          playerId: selfId,
          drift_score: drift,
          peak_drift_speed: peak,
          longest_drift_time: longest,
          equipped_avatar: 0,
          equipped_avatarFrame: 0,
        },
        {
          player_name: 'RivalAI',
          playerId: 'AI',
          drift_score: Math.max(100, drift - 200),
          peak_drift_speed: Math.max(50, peak - 10),
          longest_drift_time: Math.max(1, longest - 2),
          equipped_avatar: 0,
          equipped_avatarFrame: 0,
        },
      ],
    },
  });

  await http(
    'GET /match-player-data/user-stats',
    '/match-player-data/user-stats?game_mode=1&season=0',
    { token: player.token },
  );
  await http(
    'GET /match-player-data/scoreboard',
    `/match-player-data/scoreboard?match_id=${matchId}`,
    { token: player.token },
  );
}

async function socialPair(a, b) {
  if (!a?.alive || !b?.alive || !a.playerId || !b.playerId) return;
  if (!a.socket?.connected || !b.socket?.connected) return;
  if (a._socialUsed || b._socialUsed) return;
  a._socialUsed = true;
  b._socialUsed = true;

  const receivedP = waitEvent(
    b.socket,
    'friend:request:received',
    8000,
    (p) => String(p?.request?.sender?.id) === String(a.playerId),
  ).catch(() => null);

  await emitAck(a.socket, 'friend:request:send', {
    receiver_id: b.playerId,
  });
  const received = await receivedP;
  const requestId = received?.request?.id;
  if (!requestId) return;

  if (Math.random() < 0.6) {
    await emitAck(b.socket, 'friend:request:accept', { requestId });
    await sleep(300);
    const inviteP = waitEvent(b.socket, 'room:invite:received', 8000).catch(
      () => null,
    );
    await emitAck(a.socket, 'room:invite:send', {
      receiver_id: b.playerId,
      room_id: `${RUN_ID}-room-${a.index}`,
      mode_type: 1,
      max_players: 2,
      has_password: false,
    });
    const invite = await inviteP;
    const inviteId = invite?.invite?.id;
    if (inviteId) {
      await emitAck(b.socket, 'room:invite:respond', {
        invite_id: inviteId,
        accepted: Math.random() < 0.5,
      });
    }
  } else {
    await emitAck(b.socket, 'friend:request:reject', { requestId });
  }
}

async function addPlayers(from, to) {
  // Create sequentially so guest login stays under Nest throttle.
  for (let i = from; i < to; i += 1) {
    if (checkAbort(`ramp add ${i}`)) return;
    const p = await createPlayer(i);
    players.push(p);
    if (!p.ok) {
      console.log(`  player ${p.index} failed boot: ${p.err}`);
    }
    if ((i + 1) % 10 === 0 || i + 1 === to) {
      const alive = players.filter((x) => x.ok).length;
      console.log(
        `  [${phaseName}] users ${alive}/${players.length} freeRAM=${freeMb()}MB`,
      );
    }
    await sleep(250);
  }
}

async function runActivity(seconds, label) {
  phaseName = label;
  const endAt = Date.now() + seconds * 1000;
  let loops = 0;
  while (Date.now() < endAt && !aborted) {
    if (checkAbort(label)) break;
    loops += 1;
    const alive = players.filter((p) => p.ok && p.alive && p.socket?.connected);
    // Lobby ticks: higher sample under high-concurrency capacity runs
    const lobbySample = alive.filter(() => Math.random() < 0.55);
    await Promise.all(lobbySample.map((p) => lobbyTick(p)));

    if (loops % 2 === 0) {
      const matchers = alive.filter((p) => p.role === 'match').slice(0, 28);
      await Promise.all(matchers.map((p) => matchTick(p)));
    }

    if (loops % 3 === 0) {
      const socials = alive.filter((p) => p.role === 'social');
      for (let i = 0; i + 1 < socials.length; i += 2) {
        if (Math.random() < 0.55) await socialPair(socials[i], socials[i + 1]);
      }
    }

    await sleep(1500);
  }
}

async function cleanupPlayers() {
  if (SKIP_CLEANUP) {
    console.log('Skipping cleanup (LOAD_SKIP_CLEANUP=1)');
    return { deleted: 0 };
  }
  let deleted = 0;
  const alive = players.filter((p) => p.token);
  for (let i = 0; i < alive.length; i += BATCH_SIZE) {
    const batch = alive.slice(i, i + BATCH_SIZE);
    await Promise.all(
      batch.map(async (p) => {
        try {
          p.socket?.close();
        } catch {
          // ignore
        }
        const res = await http('DELETE /user/delete/me', '/user/delete/me', {
          method: 'DELETE',
          token: p.token,
        });
        if (res.ok || res.status === 200 || res.status === 201) deleted += 1;
      }),
    );
    await sleep(200);
  }
  return { deleted };
}

function writeReport(extra) {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const api = summarize(apiStats);
  const sockets = summarize(socketStats);
  const alive = players.filter((p) => p.ok).length;
  const report = {
    runId: RUN_ID,
    base: BASE,
    startedAt: extra.startedAt,
    finishedAt: new Date().toISOString(),
    aborted,
    abortReason: abortReason || null,
    config: {
      MAX_USERS,
      SPIKE_USERS,
      SPIKE_SEC,
      SOAK_SEC,
      ABORT_FREE_MB,
      BATCH_SIZE,
    },
    host: {
      freeMbEnd: freeMb(),
      totalMb: Math.round(os.totalmem() / (1024 * 1024)),
      cpus: os.cpus().length,
    },
    players: {
      attempted: players.length,
      bootOk: alive,
      bootOkRate: players.length
        ? Number(((alive / players.length) * 100).toFixed(1))
        : 0,
    },
    api,
    sockets,
    cleanup: extra.cleanup,
    phases: extra.phases,
  };

  const jsonPath = path.join(OUT_DIR, `${RUN_ID}.json`);
  fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2));

  const lines = [];
  lines.push(`# Load test report — ${RUN_ID}`);
  lines.push('');
  lines.push(`- Base: \`${BASE}\``);
  lines.push(`- Boot OK: **${alive}/${players.length}** (${report.players.bootOkRate}%)`);
  lines.push(`- Aborted: **${aborted ? 'YES — ' + abortReason : 'no'}**`);
  lines.push(`- Free RAM end: **${report.host.freeMbEnd} MB**`);
  lines.push(`- Cleanup deleted: **${extra.cleanup?.deleted ?? 0}**`);
  lines.push('');
  lines.push('## Phases');
  for (const p of extra.phases) {
    lines.push(
      `- ${p.name}: users=${p.users} freeRAM=${p.freeMb}MB duration=${p.sec}s`,
    );
  }
  lines.push('');
  lines.push('## API (sorted by p95 desc)');
  lines.push('| Route | count | ok% | p50 | p95 | p99 | max | statuses |');
  lines.push('|---|---:|---:|---:|---:|---:|---:|---|');
  for (const r of api) {
    lines.push(
      `| ${r.key} | ${r.count} | ${r.okRate} | ${r.p50} | ${r.p95} | ${r.p99} | ${r.max} | ${JSON.stringify(r.statuses)} |`,
    );
  }
  lines.push('');
  lines.push('## Socket (sorted by p95 desc)');
  lines.push('| Event | count | ok% | p50 | p95 | p99 | max | statuses |');
  lines.push('|---|---:|---:|---:|---:|---:|---:|---|');
  for (const r of sockets) {
    lines.push(
      `| ${r.key} | ${r.count} | ${r.okRate} | ${r.p50} | ${r.p95} | ${r.p99} | ${r.max} | ${JSON.stringify(r.statuses)} |`,
    );
  }
  lines.push('');
  lines.push('## Top issues / fix candidates');
  const badApi = api.filter((r) => r.okRate < 95 || r.p95 > 500);
  const badSock = sockets.filter((r) => r.okRate < 95 || r.p95 > 800);
  if (!badApi.length && !badSock.length) {
    lines.push('- No major outliers vs pass criteria (ok≥95%, GET p95&lt;500ms).');
  } else {
    for (const r of badApi) {
      lines.push(
        `- API **${r.key}**: ok ${r.okRate}% p95 ${r.p95}ms — ${r.errors[0] || 'see statuses'}`,
      );
    }
    for (const r of badSock) {
      lines.push(
        `- Socket **${r.key}**: ok ${r.okRate}% p95 ${r.p95}ms — ${r.errors[0] || 'see statuses'}`,
      );
    }
  }

  const mdPath = path.join(OUT_DIR, `${RUN_ID}.md`);
  fs.writeFileSync(mdPath, lines.join('\n'));
  return { jsonPath, mdPath, report };
}

async function main() {
  const startedAt = new Date().toISOString();
  const phases = [];
  console.log(`=== Load test ${RUN_ID} ===`);
  console.log(`Base=${BASE} max=${MAX_USERS} spike=${SPIKE_USERS}`);
  console.log(`Free RAM start: ${freeMb()} MB (abort < ${ABORT_FREE_MB} MB)`);

  if (freeMb() < ABORT_FREE_MB + 400) {
    console.error(
      `Not enough free RAM to start safely (${freeMb()} MB). Free more memory first.`,
    );
    process.exit(1);
  }

  const health = await http('GET /health', '/health');
  if (!health.ok) {
    // some apps may not expose /health — try guest login probe
    const probe = await http('POST /auth/login/guest', '/auth/login/guest', {
      method: 'POST',
      body: { auth_id: `${RUN_ID}-probe`, primaryPlatform: 0 },
    });
    if (!probe.ok) {
      console.error('Nest not reachable on localhost. Start the backend first.');
      process.exit(1);
    }
  }

  // Resolve one game mode for match ticks
  const modeLogin = await http('POST /auth/login/guest', '/auth/login/guest', {
    method: 'POST',
    body: { auth_id: `${RUN_ID}-modes`, primaryPlatform: 0 },
  });
  if (modeLogin.ok && modeLogin.data?.access_token) {
    const modes = await http('GET /gamemode/findall', '/gamemode/findall', {
      token: modeLogin.data.access_token,
    });
    const list = Array.isArray(modes.data)
      ? modes.data
      : modes.data?.data || [];
    const dual = list.find((m) => m.identity === 'DriftDual') || list[0];
    gameModeId = dual?.id || dual?._id || null;
    console.log(`Using game_mode=${gameModeId} (${dual?.identity || 'n/a'})`);
  }

  const rampCandidates = [
    50, 100, 150, 200, 250, 300, 350, 400, 450, 500, MAX_USERS,
  ];
  const rampSteps = [...new Set(rampCandidates.filter((n) => n <= MAX_USERS))].sort(
    (a, b) => a - b,
  );

  let already = 0;
  for (const target of rampSteps) {
    if (aborted) break;
    phaseName = `ramp-${target}`;
    console.log(`\n== Ramp to ${target} ==`);
    const t0 = Date.now();
    await addPlayers(already, target);
    already = target;
    await runActivity(HOLD_SEC, `hold-${target}`);
    phases.push({
      name: `ramp-${target}`,
      users: players.filter((p) => p.ok).length,
      freeMb: freeMb(),
      sec: Math.round((Date.now() - t0) / 1000),
    });
  }

  if (!aborted) {
    console.log(`\n== Soak ${SOAK_SEC}s at ~${MAX_USERS} ==`);
    const t0 = Date.now();
    await runActivity(SOAK_SEC, 'soak');
    phases.push({
      name: 'soak',
      users: players.filter((p) => p.ok && p.socket?.connected).length,
      freeMb: freeMb(),
      sec: Math.round((Date.now() - t0) / 1000),
    });
  }

  if (!aborted && SPIKE_USERS > MAX_USERS) {
    console.log(`\n== Spike to ${SPIKE_USERS} for ${SPIKE_SEC}s ==`);
    const t0 = Date.now();
    await addPlayers(players.length, SPIKE_USERS);
    await runActivity(SPIKE_SEC, 'spike');
    phases.push({
      name: 'spike',
      users: players.filter((p) => p.ok).length,
      freeMb: freeMb(),
      sec: Math.round((Date.now() - t0) / 1000),
    });
  }

  console.log('\n== Cleanup ==');
  for (const p of players) {
    try {
      p.alive = false;
      p.socket?.close();
    } catch {
      // ignore
    }
  }
  await sleep(1000);
  const cleanup = await cleanupPlayers();
  console.log(`Cleanup deleted≈${cleanup.deleted}`);

  const { jsonPath, mdPath, report } = writeReport({
    startedAt,
    cleanup,
    phases,
  });

  console.log('\n========== SUMMARY ==========');
  console.log(`Boot OK: ${report.players.bootOk}/${report.players.attempted}`);
  console.log(`Aborted: ${aborted ? abortReason : 'no'}`);
  console.log(`Report: ${mdPath}`);
  console.log(`JSON:   ${jsonPath}`);
  if (aborted) process.exitCode = 2;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
