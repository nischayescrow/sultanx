/**
 * Live smoke: ranked settle + GET /match-player-data/user field check
 * Usage: node scripts/live-rankxp-user-field-smoke.mjs
 */
const BASE = (
  process.env.API_BASE_URL || 'http://64.227.171.181:5000'
).replace(/\/$/, '');
const RUN = `live-rxp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

async function req(method, path, { token, body, query } = {}) {
  let url = `${BASE}${path}`;
  if (query) {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null) qs.set(k, String(v));
    }
    const s = qs.toString();
    if (s) url += `?${s}`;
  }
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  return { status: res.status, body: data };
}

function unwrap(body) {
  if (body && typeof body === 'object' && body.data !== undefined) return body.data;
  return body;
}

async function main() {
  console.log(`Live ranked settle + /user field check @ ${BASE}`);
  console.log(`run=${RUN}\n`);

  const health = await req('GET', '/health');
  if (health.status !== 200) {
    console.error('FAIL health', health.status);
    process.exit(1);
  }
  console.log('PASS health');

  const login = await req('POST', '/auth/login/guest', {
    body: { auth_id: RUN, primaryPlatform: 0 },
  });
  if (login.status !== 200 || !login.body?.access_token) {
    console.error('FAIL guest login', login.status, login.body);
    process.exit(1);
  }
  const token = login.body.access_token;
  const playerId = String(unwrap(login.body)?.id ?? '');
  console.log('PASS guest login', { playerId });

  const modes = await req('GET', '/gamemode/findall', {
    token,
    query: { limit: 20, page: 1 },
  });
  const modeList = unwrap(modes.body) ?? [];
  const arr = Array.isArray(modeList) ? modeList : modeList?.data ?? [];
  const driftDual = arr.find(
    (m) =>
      m?.identity === 'DriftDual' ||
      String(m?.name?.en ?? m?.name ?? '')
        .toLowerCase()
        .includes('dual'),
  );
  const gameModeId = driftDual
    ? String(driftDual._id ?? driftDual.id)
    : undefined;
  if (!gameModeId) {
    console.error(
      'FAIL no DriftDual mode found',
      arr.map((m) => ({ id: m._id ?? m.id, identity: m.identity })),
    );
    process.exit(1);
  }
  console.log('PASS found DriftDual', { gameModeId, identity: driftDual.identity });

  const roomId = `rxp-${RUN}`.slice(0, 24);
  const create = await req('POST', '/match-history/create', {
    token,
    body: {
      room_id: roomId,
      game_mode: gameModeId,
      started_at: new Date().toISOString(),
      room_type: 0,
      isPrivateRoom: false,
    },
  });
  const matchId = String(
    create.body?.match_id ?? unwrap(create.body)?.match_id ?? '',
  );
  if (![200, 201].includes(create.status) || !matchId) {
    console.error('FAIL create match', create.status, create.body);
    process.exit(1);
  }
  console.log('PASS create ranked match', { matchId, roomId });

  const settlePayload = {
    match_id: matchId,
    position: 1,
    finish_time: 120,
    drift_score: 5000,
    peak_drift_speed: 180,
    longest_drift_time: 12,
    highest_single_drift_score: 9000,
    dnf_reason: 0,
    players: [
      {
        player_name: 'You',
        drift_score: 5000,
        peak_drift_speed: 180,
        longest_drift_time: 12,
      },
    ],
  };
  const settle = await req('PATCH', '/match-player-data/update', {
    token,
    body: settlePayload,
  });
  console.log('SETTLE status', settle.status);
  console.log('SETTLE message', settle.body?.message);
  console.log('SETTLE scoreBoard.total_xp', settle.body?.scoreBoard?.total_xp);
  console.log('SETTLE rankPopUp', settle.body?.rankPopUp ?? null);
  if (settle.status !== 200) {
    console.error('FAIL settle', settle.body);
    process.exit(1);
  }

  // game_mode=1 => Drift Dual (FindByUserGameMode.DRIFT_DUAL)
  const userList = await req('GET', '/match-player-data/user', {
    token,
    query: { room_type: 0, game_mode: 1 },
  });
  if (userList.status !== 200) {
    console.error('FAIL GET /user', userList.status, userList.body);
    process.exit(1);
  }

  const rows = userList.body?.data ?? [];
  console.log(`\nGET /match-player-data/user rows=${rows.length}`);
  if (!rows.length) {
    console.error('FAIL empty user match list');
    process.exit(1);
  }

  const latest = rows[0];
  console.log('\nLatest match row keys:', Object.keys(latest));
  console.log('Latest match row:', JSON.stringify(latest, null, 2));

  const scoreboardXp = settle.body?.scoreBoard?.total_xp;
  const hasRankXpField = Object.prototype.hasOwnProperty.call(latest, 'rankXP');
  const xpVal = latest.xp;
  const rankXpVal = latest.rankXP;

  console.log('\n=== Field analysis ===');
  console.log({
    settle_scoreBoard_total_xp: scoreboardXp,
    user_api_xp: xpVal,
    user_api_has_rankXP_field: hasRankXpField,
    user_api_rankXP: rankXpVal,
  });

  if (hasRankXpField) {
    console.log(
      '\nVERDICT: /user exposes separate rankXP field. xp is scoreboard XP (not RankXP-only).',
    );
    console.log(
      `xp === scoreBoard.total_xp? ${xpVal === scoreboardXp} (xp=${xpVal}, total_xp=${scoreboardXp})`,
    );
  } else if (
    typeof scoreboardXp === 'number' &&
    xpVal === scoreboardXp
  ) {
    console.log(
      '\nVERDICT: /user xp matches scoreBoard.total_xp — RankXP is NOT stuffed into xp (or RankXP equals scoreboard by chance). No rankXP field present on live.',
    );
  } else if (
    typeof scoreboardXp === 'number' &&
    xpVal !== scoreboardXp
  ) {
    console.log(
      '\nVERDICT: /user xp DOES NOT match scoreBoard.total_xp. Live may still map xp from rankXP (old bug), or RankXP was written into xp.',
    );
  } else {
    console.log(
      '\nVERDICT: Could not compare cleanly (missing scoreBoard.total_xp). Inspect row above.',
    );
  }

  // Also try logout disposable session
  await req('GET', '/auth/logout', { token });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
