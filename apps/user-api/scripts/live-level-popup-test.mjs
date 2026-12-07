/**
 * Live: verify levelPopUp in PATCH /match-player-data/update across scenarios.
 * Usage: API_BASE_URL=http://64.227.171.181:5000 node scripts/live-level-popup-test.mjs
 */
const BASE = (process.env.API_BASE_URL || 'http://64.227.171.181:5000').replace(
  /\/$/,
  '',
);
const RUN = `lvl-popup-${Date.now()}`;

const results = [];

async function req(path, { method = 'GET', token, body } = {}) {
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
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
  return { ok: res.ok, status: res.status, data };
}

async function guest(label) {
  const r = await req('/auth/login/guest', {
    method: 'POST',
    body: { auth_id: `${RUN}-${label}` },
  });
  if (!r.ok || !r.data?.access_token) {
    throw new Error(`login failed: ${JSON.stringify(r.data)}`);
  }
  return r.data.access_token;
}

async function settleCase(name, token, modeId, body, expect) {
  const create = await req('/match-history/create', {
    method: 'POST',
    token,
    body: {
      room_id: `${RUN}-${name}-${Math.random().toString(36).slice(2, 8)}`,
      game_mode: modeId,
      started_at: new Date().toISOString(),
      room_type: 0,
    },
  });
  const matchId = create.data?.match_id;
  if (!matchId) {
    results.push({ name, ok: false, error: 'create failed', create: create.data });
    console.log(`FAIL ${name}: create match`);
    return;
  }

  const settle = await req('/match-player-data/update', {
    method: 'PATCH',
    token,
    body: { match_id: matchId, dnf_reason: 0, ...body },
  });

  const popup = settle.data?.levelPopUp;
  const sb = settle.data?.scoreBoard;
  const row = {
    name,
    settleOk: settle.ok,
    message: settle.data?.message,
    total_xp: sb?.total_xp,
    preLevel: sb?.level,
    preCurrentXp: sb?.current_xp,
    preLevelTarget: sb?.level_target,
    levelPopUp: popup ?? null,
    expectPopup: expect.popup,
    expectNoPopup: expect.noPopup,
  };

  let pass = settle.ok && settle.data?.message === 'Match settled successfully';
  if (expect.popup) {
    pass =
      pass &&
      popup != null &&
      typeof popup.current_level === 'number' &&
      popup.current_level >= 2 &&
      typeof popup.amt_text === 'string';
  }
  if (expect.noPopup) {
    pass = pass && popup == null;
  }

  row.pass = pass;
  results.push(row);

  const flag = pass ? 'PASS' : 'FAIL';
  console.log(
    `${flag} ${name}: xp=${sb?.total_xp} preL=${sb?.level} popup=${popup ? `L${popup.current_level} ${popup.amt_text}` : 'none'}`,
  );
  if (!pass) {
    console.log('  body:', JSON.stringify(settle.data).slice(0, 600));
  }
}

async function main() {
  console.log(`=== levelPopUp live test @ ${BASE} ===\n`);
  const health = await req('/health');
  if (!health.ok) throw new Error('health failed');
  console.log('Health OK\n');

  const token = await guest('boot');
  const modes = await req('/gamemode/findall', { token });
  const list = Array.isArray(modes.data) ? modes.data : modes.data?.data || [];
  const byId = {};
  for (const m of list) byId[m.identity] = m.id || m._id;

  const highXp = {
    position: 1,
    finish_time: 900,
    drift_score: 500000,
    peak_drift_speed: 400,
    longest_drift_time: 600,
    highest_single_drift_score: 20000,
  };

  const lowXp = {
    position: 1,
    finish_time: 5,
    drift_score: 10,
    peak_drift_speed: 20,
    longest_drift_time: 1,
  };

  // 1) Fresh user — first high-XP Training match should level up (L1→L2+)
  const t1 = await guest('training-first');
  await settleCase('Training #1 high XP (expect popup)', t1, byId.Training, highXp, {
    popup: true,
  });

  // 2) Same user — second match may or may not popup depending on threshold; log only
  await settleCase('Training #2 high XP (may popup)', t1, byId.Training, highXp, {});

  // 3) Fresh user — minimal XP, usually no popup on brand-new account after first match already leveled
  const t2 = await guest('training-low');
  await settleCase('Training low XP fresh user', t2, byId.Training, lowXp, {
    popup: true, // first match on fresh guest often still crosses L2 from any XP
  });

  // 4) FreeToPlay high XP
  const f1 = await guest('ftp-high');
  await settleCase('FreeToPlay high XP', f1, byId.FreeToPlay, highXp, { popup: true });

  // 5) DriftDual high XP (ranked)
  if (byId.DriftDual) {
    const d1 = await guest('dd-high');
    await settleCase('DriftDual high XP win', d1, byId.DriftDual, highXp, {
      popup: true,
    });
  }

  // 6) Eliminate high XP
  if (byId.Eliminate) {
    const e1 = await guest('el-high');
    await settleCase('Eliminate high XP', e1, byId.Eliminate, {
      ...highXp,
      position: 2,
      players: [
        {
          player_name: 'You',
          drift_score: 500000,
          peak_drift_speed: 400,
          longest_drift_time: 600,
        },
      ],
    }, { popup: true });
  }

  // 7) Double settle — second call must NOT return levelPopUp again
  const t3 = await guest('idempotent');
  const create = await req('/match-history/create', {
    method: 'POST',
    token: t3,
    body: {
      room_id: `${RUN}-idem-${Math.random().toString(36).slice(2, 8)}`,
      game_mode: byId.Training,
      started_at: new Date().toISOString(),
      room_type: 0,
    },
  });
  const mid = create.data?.match_id;
  const first = await req('/match-player-data/update', {
    method: 'PATCH',
    token: t3,
    body: { match_id: mid, dnf_reason: 0, ...highXp },
  });
  const second = await req('/match-player-data/update', {
    method: 'PATCH',
    token: t3,
    body: { match_id: mid, dnf_reason: 0, ...highXp },
  });
  const idemPass =
    first.data?.message === 'Match settled successfully' &&
    second.data?.message === 'Match already settled' &&
    second.data?.levelPopUp == null &&
    second.data?.scoreBoard == null;
  results.push({
    name: 'Idempotent second settle (no popup/scoreBoard)',
    pass: idemPass,
    firstPopup: first.data?.levelPopUp ?? null,
    secondPopup: second.data?.levelPopUp ?? null,
  });
  console.log(
    `${idemPass ? 'PASS' : 'FAIL'} Idempotent second settle: 1st popup=${first.data?.levelPopUp ? 'yes' : 'no'} 2nd popup=${second.data?.levelPopUp ? 'yes' : 'no'}`,
  );

  const passed = results.filter((r) => r.pass).length;
  const failed = results.filter((r) => r.pass === false).length;
  console.log(`\n======== SUMMARY: ${passed} passed, ${failed} failed / ${results.length} cases ========`);
  if (failed) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
