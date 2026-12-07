/**
 * Local smoke: PATCH /match-player-data/update + related GETs.
 * Default: http://localhost:5000 — do NOT point at live unless explicitly requested.
 * Usage: node scripts/live-settle-smoke.mjs
 *        API_BASE_URL=http://localhost:5000 node scripts/live-settle-smoke.mjs
 */
const BASE = (process.env.API_BASE_URL || 'http://localhost:5000').replace(
  /\/$/,
  '',
);
const RUN = `labeltest-${Date.now()}`;

const EXPECTED_LABEL_KEYS = [
  'drift_score',
  'longest_drift_sec',
  'peak_speed',
  'play_time_sec',
  'match_result',
  'win_streak',
  'first_match_of_day',
  'challenge_rewards',
  'total_xp',
  'coins',
  'level_progress',
  'level',
  'reward_title',
];

const fails = [];
const passes = [];

function assert(cond, msg) {
  if (cond) {
    passes.push(msg);
    console.log('  PASS', msg);
  } else {
    fails.push(msg);
    console.log('  FAIL', msg);
  }
}

async function req(path, { method = 'GET', token, body } = {}) {
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const t0 = performance.now();
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return {
    ok: res.ok,
    status: res.status,
    ms: Math.round(performance.now() - t0),
    data,
  };
}

async function settleCase(token, byId, name, modeIdentity, body) {
  console.log(`\n--- ${name} (${modeIdentity}) ---`);
  const modeId = byId[modeIdentity];
  if (!modeId) {
    assert(false, `${name}: mode missing`);
    return null;
  }

  const created = await req('/match-history/create', {
    method: 'POST',
    token,
    body: {
      room_id: `${RUN}-${name.replace(/\s+/g, '-').slice(0, 20)}`,
      game_mode: modeId,
      started_at: new Date().toISOString(),
      room_type: 0,
    },
  });
  const matchId = created.data?.match_id;
  assert(created.ok && !!matchId, `${name}: create match`);
  if (!matchId) return null;

  const settled = await req('/match-player-data/update', {
    method: 'PATCH',
    token,
    body: { match_id: matchId, ...body },
  });
  assert(
    settled.ok,
    `${name}: settle HTTP ${settled.status} (${settled.ms}ms)`,
  );
  const d = settled.data;
  console.log('message:', d?.message);
  if (!settled.ok) {
    console.log('error body:', JSON.stringify(d).slice(0, 800));
    return null;
  }

  assert(d?.message === 'Match settled successfully', `${name}: message settled`);
  assert(d?.rankProgress === undefined, `${name}: rankProgress absent`);

  const sb = d?.scoreBoard;
  assert(!!sb, `${name}: scoreBoard present`);
  if (!sb) {
    console.log('body', JSON.stringify(d).slice(0, 800));
    return d;
  }

  const numberFields = [
    'drift_score',
    'drift_score_xp',
    'longest_drift_sec',
    'longest_drift_xp',
    'peak_speed',
    'peak_speed_xp',
    'play_time_sec',
    'play_time_xp',
    'match_result_xp',
    'win_streak',
    'win_streak_xp',
    'first_match_of_day_xp',
    'total_xp',
    'coins',
    'level',
    'current_xp',
    'level_target',
    'xpFillImage_Percentage',
  ];
  for (const f of numberFields) {
    assert(typeof sb[f] === 'number', `${name}: scoreBoard.${f} is number`);
  }
  assert(
    typeof sb.first_match_of_day === 'boolean',
    `${name}: first_match_of_day boolean`,
  );
  assert(
    typeof sb.match_result === 'string',
    `${name}: match_result string=${sb.match_result}`,
  );

  assert(!!sb.labels && typeof sb.labels === 'object', `${name}: labels object`);
  if (sb.labels) {
    for (const k of EXPECTED_LABEL_KEYS) {
      assert(
        typeof sb.labels[k] === 'string' && sb.labels[k].length > 0,
        `${name}: labels.${k}="${sb.labels[k]}"`,
      );
    }
    assert(
      !String(sb.labels.level).includes('{level}'),
      `${name}: level has no placeholder: ${sb.labels.level}`,
    );
    assert(
      sb.labels.level === 'Level' || sb.labels.level === 'المستوى',
      `${name}: level label text only: ${sb.labels.level}`,
    );
    assert(
      sb.labels.coins === 'YOU EARNED' || sb.labels.coins.includes('حصلت'),
      `${name}: coins label="${sb.labels.coins}"`,
    );
    assert(
      sb.labels.drift_score === 'Drift Point' ||
        sb.labels.drift_score.includes('دريفت'),
      `${name}: drift_score label="${sb.labels.drift_score}"`,
    );
  }

  if (d.userAchieved !== undefined) {
    assert(Array.isArray(d.userAchieved), `${name}: userAchieved array`);
    if (d.userAchieved[0]) {
      const a = d.userAchieved[0];
      assert(
        typeof a.taskKey === 'string' && typeof a.tier === 'number',
        `${name}: userAchieved item shape`,
      );
    }
  }
  if (d.levelPopUp !== undefined) {
    assert(
      typeof d.levelPopUp.current_level === 'number',
      `${name}: levelPopUp.current_level`,
    );
    assert(
      typeof d.levelPopUp.amt_text === 'string',
      `${name}: levelPopUp.amt_text`,
    );
  }

  console.log(
    'scoreBoard summary:',
    JSON.stringify({
      total_xp: sb.total_xp,
      coins: sb.coins,
      match_result: sb.match_result,
      level: sb.level,
      current_xp: sb.current_xp,
      level_target: sb.level_target,
      labels: {
        drift_score: sb.labels?.drift_score,
        coins: sb.labels?.coins,
        level: sb.labels?.level,
        total_xp: sb.labels?.total_xp,
        level_progress: sb.labels?.level_progress,
      },
    }),
  );

  const again = await req('/match-player-data/update', {
    method: 'PATCH',
    token,
    body: { match_id: matchId, position: 1, dnf_reason: 0 },
  });
  assert(
    again.data?.message === 'Match already settled',
    `${name}: idempotent settle`,
  );

  return d;
}

async function main() {
  console.log(`=== Live match-player-data settle test @ ${BASE} ===`);
  const health = await req('/health');
  assert(health.ok, 'health ok');

  const login = await req('/auth/login/guest', {
    method: 'POST',
    body: { auth_id: RUN },
  });
  assert(login.ok && !!login.data?.access_token, 'guest login');
  const token = login.data.access_token;

  const modes = await req('/gamemode/findall', { token });
  const list = Array.isArray(modes.data) ? modes.data : modes.data?.data || [];
  const byId = {};
  for (const m of list) byId[m.identity] = m.id || m._id;
  console.log('modes:', Object.keys(byId).join(', '));

  const sc = await req('/score-config/findall', { token });
  const configs = Array.isArray(sc.data) ? sc.data : sc.data?.data || [];
  console.log('score-configs:', configs.length);
  for (const c of configs) {
    const mid = String(c.gameMode);
    const ident =
      Object.entries(byId).find(([, id]) => String(id) === mid)?.[0] || mid;
    const hasLabels = !!c.labels?.drift_score;
    assert(hasLabels, `score-config ${ident} has labels in GET API`);
    if (hasLabels) {
      console.log(
        `   ${ident} labels.drift_score=`,
        JSON.stringify(c.labels.drift_score),
      );
    } else {
      console.log(`   ${ident} MISSING labels — settle may use code defaults`);
    }
  }

  await settleCase(token, byId, 'DD win', 'DriftDual', {
    position: 1,
    finish_time: 90,
    dnf_reason: 0,
    drift_score: 5000,
    peak_drift_speed: 150,
    longest_drift_time: 20,
    highest_single_drift_score: 3000,
  });

  await settleCase(token, byId, 'EL loss', 'Eliminate', {
    position: 4,
    stayTop2: false,
    finish_time: 120,
    dnf_reason: 0,
    drift_score: 2000,
    peak_drift_speed: 110,
    longest_drift_time: 10,
  });

  await settleCase(token, byId, 'FTP', 'FreeToPlay', {
    finish_time: 60,
    dnf_reason: 0,
    photoSnaps: true,
    drift_score: 3000,
    peak_drift_speed: 100,
    longest_drift_time: 15,
    microChlWon: [{ challenge_code: 'TEST', challenge_position: 1 }],
  });

  console.log('\n--- GET endpoints ---');
  const user = await req('/match-player-data/user?room_type=0&game_mode=1', {
    token,
  });
  assert(
    user.ok,
    `GET /match-player-data/user ${user.status} (${user.ms}ms)`,
  );
  const stats = await req('/match-player-data/user-stats?game_mode=1', {
    token,
  });
  assert(
    stats.ok,
    `GET /match-player-data/user-stats ${stats.status} (${stats.ms}ms)`,
  );

  console.log('\n========== SUMMARY ==========');
  console.log(`PASS ${passes.length}  FAIL ${fails.length}`);
  if (fails.length) {
    console.log('Failures:');
    for (const f of fails) console.log(' -', f);
    process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
