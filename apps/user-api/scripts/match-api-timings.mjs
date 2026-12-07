/**
 * Cold vs warm timings for match-history + match-player-data APIs.
 * Usage: node --env-file=.env scripts/match-api-timings.mjs
 *
 * These routes are not Redis response-cached; warm = immediate 2nd hit.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BASE = (
  process.env.API_BASE_URL || `http://localhost:${process.env.PORT || 5000}`
).replace(/\/$/, '');
const RUN_ID = `match-timings-${Date.now()}`;

function pad(s, n) {
  return String(s).padEnd(n);
}

function unwrap(body) {
  return body?.data !== undefined ? body.data : body;
}

async function guestLogin(authId) {
  const res = await fetch(`${BASE}/auth/login/guest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ auth_id: authId, primaryPlatform: 0 }),
  });
  if (!res.ok) throw new Error(`guest login: ${res.status} ${await res.text()}`);
  return res.json();
}

async function timedFetch(urlPath, { method = 'GET', token, body } = {}) {
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body) headers['Content-Type'] = 'application/json';

  const start = performance.now();
  let status = 0;
  let ok = false;
  let json = null;
  let err = '';
  try {
    const res = await fetch(`${BASE}${urlPath}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    status = res.status;
    ok = res.ok;
    const text = await res.text();
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = { raw: text };
    }
  } catch (e) {
    err = e.message;
  }
  return {
    status,
    ok,
    ms: Math.round(performance.now() - start),
    json,
    err,
  };
}

async function resolveGameModeId(token) {
  for (const page of [0, 1]) {
    const res = await timedFetch(`/gamemode/findall?limit=20&page=${page}`, {
      token,
    });
    if (!res.ok) continue;
    const rows = unwrap(res.json);
    const list = Array.isArray(rows) ? rows : [];
    const ranked =
      list.find(
        (g) => g.identity === 'DriftDual' || g.identity === 'Eliminate',
      ) ?? list[0];
    if (!ranked) continue;
    const id = ranked._id ?? ranked.id;
    if (id) return String(id);
  }
  return null;
}

async function main() {
  console.log(`Match API timing @ ${BASE} (${RUN_ID})\n`);

  const login = await guestLogin(`match-timing-${Date.now()}`);
  const token = login.access_token;
  const settleLogin = await guestLogin(`match-settle-${Date.now()}`);
  const settleToken = settleLogin.access_token;

  const gameModeId = await resolveGameModeId(token);
  if (!gameModeId) {
    throw new Error('No game mode found — seed gamemodes first');
  }
  console.log(`gameModeId=${gameModeId}`);

  // One create for dependent GETs / update / score-board
  const roomId = `match-timing-room-${Date.now()}`;
  const createSetup = await timedFetch('/match-history/create', {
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
  if (!createSetup.ok) {
    throw new Error(
      `match create setup failed: ${createSetup.status} ${JSON.stringify(createSetup.json)}`,
    );
  }
  const matchId = String(
    createSetup.json?.match_id ??
      createSetup.json?.data?.match_id ??
      createSetup.json?.data?._id ??
      createSetup.json?.data?.id ??
      '',
  );
  if (!matchId) {
    throw new Error(
      `no match_id in create response: ${JSON.stringify(createSetup.json)}`,
    );
  }
  console.log(`matchId=${matchId} roomId=${roomId} (setup create ${createSetup.ms}ms)\n`);

  // Separate match for settle timing (fresh join stub)
  const settleRoom = `match-settle-room-${Date.now()}`;
  const settleCreate = await timedFetch('/match-history/create', {
    method: 'POST',
    token: settleToken,
    body: {
      room_id: settleRoom,
      game_mode: gameModeId,
      started_at: new Date().toISOString(),
      room_type: 0,
      isPrivateRoom: false,
    },
  });
  const settleMatchId = String(
    settleCreate.json?.match_id ??
      settleCreate.json?.data?.match_id ??
      '',
  );
  if (!settleCreate.ok || !settleMatchId) {
    throw new Error(
      `settle match create failed: ${settleCreate.status} ${JSON.stringify(settleCreate.json)}`,
    );
  }

  const endpoints = [
    {
      name: 'POST /match-history/create',
      path: '/match-history/create',
      method: 'POST',
      token,
      body: {
        room_id: `match-timing-create-${Date.now()}`,
        game_mode: gameModeId,
        started_at: new Date().toISOString(),
        room_type: 0,
        isPrivateRoom: false,
      },
      skipWarm: true,
    },
    {
      name: 'GET /match-history/find/:id',
      path: `/match-history/find/${matchId}`,
      token,
    },
    {
      name: 'GET /match-history/room/:id',
      path: `/match-history/room/${roomId}`,
      token,
    },
    {
      name: 'PATCH /match-history/update/:id',
      path: `/match-history/update/${matchId}`,
      method: 'PATCH',
      token,
      body: {
        status: 1,
        ended_at: new Date().toISOString(),
      },
      skipWarm: true,
    },
    {
      name: 'GET /match-player-data/user',
      path: '/match-player-data/user?room_type=0&game_mode=1',
      token,
    },
    {
      name: 'GET /match-player-data/user-stats',
      path: '/match-player-data/user-stats?game_mode=1&season=0',
      token,
    },
    {
      name: 'POST /match-player-data/score-board',
      path: '/match-player-data/score-board',
      method: 'POST',
      token,
      body: {
        match_id: matchId,
        players: [
          {
            player_name: 'P1',
            drift_score: 1200,
            peak_drift_speed: 180,
            longest_drift_time: 4.5,
          },
          {
            player_name: 'P2',
            drift_score: 900,
            peak_drift_speed: 160,
            longest_drift_time: 3.2,
          },
        ],
      },
      skipWarm: true,
    },
    {
      name: 'PATCH /match-player-data/update (settle)',
      path: '/match-player-data/update',
      method: 'PATCH',
      token: settleToken,
      body: {
        match_id: settleMatchId,
        position: 1,
        finish_time: 15,
        xp: 10,
        coins: 5,
        drift_score: 200,
        peak_drift_speed: 180,
        longest_drift_time: 5,
        dnf_reason: 0,
      },
      skipWarm: true,
    },
  ];

  const rows = [];
  console.log(
    `${pad('API', 44)} ${pad('cold', 6)} ${pad('warm', 6)} ${pad('st', 4)} ok`,
  );
  console.log('-'.repeat(70));

  for (const ep of endpoints) {
    const cold = await timedFetch(ep.path, {
      method: ep.method || 'GET',
      token: ep.token,
      body: ep.body,
    });

    let warm = null;
    if (!ep.skipWarm) {
      warm = await timedFetch(ep.path, {
        method: ep.method || 'GET',
        token: ep.token,
        body: ep.body,
      });
    }

    const row = {
      name: ep.name,
      method: ep.method || 'GET',
      path: ep.path,
      coldMs: cold.ms,
      warmMs: warm?.ms ?? null,
      coldStatus: cold.status,
      warmStatus: warm?.status ?? null,
      ok: cold.ok,
      err: cold.err || (!cold.ok ? JSON.stringify(cold.json)?.slice(0, 200) : ''),
    };
    rows.push(row);

    console.log(
      `${pad(ep.name, 44)} ${pad(cold.ms, 6)} ${pad(warm?.ms ?? '-', 6)} ${pad(cold.status, 4)} ${cold.ok ? 'yes' : 'NO'}`,
    );
    if (!cold.ok && row.err) console.log(`  -> ${row.err}`);
  }

  console.log('\nLegend: cold = 1st hit; warm = immediate 2nd hit (no Redis data-cache on these routes)');

  const reportDir = path.join(__dirname, '..', 'test', 'reports');
  fs.mkdirSync(reportDir, { recursive: true });
  const jsonPath = path.join(reportDir, `${RUN_ID}.json`);
  const csvPath = path.join(reportDir, 'match-api-timings.csv');

  fs.writeFileSync(
    jsonPath,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        baseUrl: BASE,
        runId: RUN_ID,
        gameModeId,
        matchId,
        settleMatchId,
        setupCreateMs: createSetup.ms,
        rows,
      },
      null,
      2,
    ),
  );

  const csv =
    'API,Method,Path,ColdMs,WarmMs,ColdStatus,WarmStatus,Ok\n' +
    rows
      .map((r) =>
        [
          r.name,
          r.method,
          r.path,
          r.coldMs,
          r.warmMs ?? '',
          r.coldStatus,
          r.warmStatus ?? '',
          r.ok,
        ]
          .map((v) => `"${String(v).replace(/"/g, '""')}"`)
          .join(','),
      )
      .join('\n') +
    '\n';
  fs.writeFileSync(csvPath, csv);

  console.log(`\nWrote ${csvPath}`);
  console.log(`Wrote ${jsonPath}`);

  if (rows.some((r) => !r.ok)) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
