/**
 * Live full test: match-player-data settle flows on deployed server.
 *
 * Coverage:
 *  1) Scoreboard calc vs active score-config (all game modes, multi-match cases)
 *  2) All 35 achievement unlocks via PATCH /match-player-data/update → userAchieved
 *  3) Level-up levelPopUp (drive as many 1→N as XP budget allows; catalog 1–51)
 *  4) Rank promote/demote via GET /player-rank-state/user (rankProgress commented out)
 *  5) match-player-data + match-history API timings (cold≈1st / warm≈2nd hit)
 *
 * Usage:
 *   node scripts/live-match-player-full-test.mjs
 *   node scripts/live-match-player-full-test.mjs --phase=score,achievements,level,rank,timings
 *   node scripts/live-match-player-full-test.mjs --skip-heavy   # skip 500-win loops
 *
 * Env: API_BASE_URL (default http://64.227.171.181:5000)
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BASE = (
  process.env.API_BASE_URL || 'http://64.227.171.181:5000'
).replace(/\/$/, '');

const args = process.argv.slice(2);
const phaseArg = args.find((a) => a.startsWith('--phase='))?.slice(8);
const SKIP_HEAVY = args.includes('--skip-heavy');
const PHASES = phaseArg
  ? new Set(phaseArg.split(',').map((s) => s.trim()))
  : new Set(['score', 'achievements', 'level', 'rank', 'timings']);

const RUN_ID = `livefull-${Date.now()}`;
const OUT_DIR = path.join(__dirname, 'live-test-output');
fs.mkdirSync(OUT_DIR, { recursive: true });

const report = {
  baseUrl: BASE,
  runId: RUN_ID,
  startedAt: new Date().toISOString(),
  phases: {},
  summary: { pass: 0, fail: 0, warn: 0 },
};

function log(...xs) {
  console.log(...xs);
}

function assert(cond, msg, bucket) {
  if (cond) {
    report.summary.pass++;
    bucket.passed.push(msg);
    return true;
  }
  report.summary.fail++;
  bucket.failed.push(msg);
  log('  FAIL:', msg);
  return false;
}

function warn(msg, bucket) {
  report.summary.warn++;
  bucket.warnings.push(msg);
  log('  WARN:', msg);
}

function roundXp(v) {
  return Math.round(v);
}
function clamp(v, min, max) {
  return Math.min(Math.max(v, min), max);
}

function calcExpected(raw, cfg) {
  const caps = cfg.inputCaps;
  const driftScore = clamp(raw.driftScore ?? 0, 0, caps.maxDriftScore);
  const longestDriftSec = clamp(
    raw.longestDriftSec ?? 0,
    0,
    caps.maxLongestDriftSec,
  );
  const peakSpeed = clamp(raw.peakSpeed ?? 0, 0, caps.maxPeakSpeed);
  const playTimeSec = clamp(raw.playTimeSec ?? 0, 0, caps.maxPlayTimeSec);
  const winStreak = Math.max(0, Math.floor(raw.winStreak ?? 0));
  const isEarlyExit = Boolean(raw.isEarlyExit);

  const drift_score_xp =
    cfg.driftPointsPerExp > 0
      ? roundXp(
          (driftScore / cfg.driftPointsPerExp) * cfg.driftPointExpPerUnit,
        )
      : 0;
  const longest_drift_xp =
    cfg.longestDriftBaseSeconds > 0
      ? roundXp(
          (longestDriftSec / cfg.longestDriftBaseSeconds) *
            cfg.longestDriftExpPerSecond,
        )
      : 0;
  let peak_speed_xp = 0;
  if (peakSpeed > 0 && cfg.speedBaseSpeed > 0) {
    const clamped = Math.min(peakSpeed, cfg.speedCapSpeed);
    const ratio = clamped / cfg.speedBaseSpeed;
    peak_speed_xp = roundXp(
      Math.min(
        cfg.speedBaseXp * Math.pow(ratio, cfg.speedExponent),
        cfg.speedCapXp,
      ),
    );
  }

  let match_result_xp = 0;
  if (cfg.enableMatchResult && raw.outcome) {
    match_result_xp = roundXp(
      raw.outcome === 'WIN'
        ? cfg.matchWinExp
        : raw.outcome === 'LOSS'
          ? cfg.matchLossExp
          : cfg.matchDrawExp,
    );
  }
  let win_streak_xp = 0;
  if (cfg.enableWinStreak && cfg.winStreakTiers?.length) {
    let best = 0;
    for (const t of cfg.winStreakTiers) {
      if (winStreak >= t.minWins && t.exp > best) best = t.exp;
    }
    win_streak_xp = roundXp(best);
  }
  let first_match_of_day_xp = 0;
  if (cfg.enableFirstMatchOfDay && raw.isFirstMatchOfDay) {
    first_match_of_day_xp = roundXp(cfg.firstMatchOfDayExp);
  }
  let play_time_xp = 0;
  if (cfg.enablePlayTime && cfg.playTimeBaseSeconds > 0) {
    play_time_xp = roundXp(
      (playTimeSec / cfg.playTimeBaseSeconds) * cfg.playTimeExpPerSecond,
    );
  }

  const total_xp =
    drift_score_xp +
    longest_drift_xp +
    peak_speed_xp +
    match_result_xp +
    win_streak_xp +
    first_match_of_day_xp +
    play_time_xp;
  const coins = Math.round(total_xp * cfg.softCurrencyRatio);

  return {
    drift_score: driftScore,
    drift_score_xp,
    longest_drift_sec: longestDriftSec,
    longest_drift_xp,
    peak_speed: peakSpeed,
    peak_speed_xp,
    play_time_sec: cfg.enablePlayTime && !isEarlyExit ? playTimeSec : 0,
    play_time_xp,
    match_result: raw.outcome,
    match_result_xp,
    win_streak: winStreak,
    win_streak_xp,
    first_match_of_day: Boolean(raw.isFirstMatchOfDay) && !isEarlyExit,
    first_match_of_day_xp,
    total_xp,
    coins,
  };
}

async function timedFetch(pathname, { method = 'GET', token, body } = {}) {
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const t0 = performance.now();
  let status = 0;
  let data = null;
  let err = '';
  try {
    const res = await fetch(`${BASE}${pathname}`, {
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
  } catch (e) {
    err = e.message;
  }
  return {
    status,
    ok: status >= 200 && status < 300,
    ms: Math.round(performance.now() - t0),
    data,
    err,
  };
}

async function guestLogin(label) {
  const auth_id = `${RUN_ID}-${label}`;
  const res = await timedFetch('/auth/login/guest', {
    method: 'POST',
    body: { auth_id },
  });
  if (!res.ok || !res.data?.access_token) {
    throw new Error(`login failed ${label}: ${JSON.stringify(res.data)}`);
  }
  return {
    authId: auth_id,
    token: res.data.access_token,
    playerId: String(res.data.data?.id ?? ''),
    loginMs: res.ms,
  };
}

async function createMatch(token, gameModeId, roomType = 0, roomSuffix = '') {
  const res = await timedFetch('/match-history/create', {
    method: 'POST',
    token,
    body: {
      room_id: `${RUN_ID}-${roomSuffix || 'r'}-${Math.random().toString(36).slice(2, 8)}`,
      game_mode: gameModeId,
      started_at: new Date().toISOString(),
      room_type: roomType,
    },
  });
  const matchId = res.data?.match_id || res.data?.data?.match_id;
  return { ...res, matchId };
}

async function settle(token, body) {
  return timedFetch('/match-player-data/update', {
    method: 'PATCH',
    token,
    body,
  });
}

async function createAndSettle(token, gameModeId, settleBody, opts = {}) {
  const created = await createMatch(
    token,
    gameModeId,
    opts.roomType ?? 0,
    opts.roomSuffix,
  );
  if (!created.matchId) {
    return {
      create: created,
      settle: null,
      matchId: null,
      error: 'no match_id',
    };
  }
  const settled = await settle(token, {
    match_id: created.matchId,
    ...settleBody,
  });
  return { create: created, settle: settled, matchId: created.matchId };
}

function scoreBoardClose(actual, expected, fields) {
  const diffs = [];
  for (const f of fields) {
    if (actual?.[f] !== expected[f]) {
      diffs.push(`${f}: got ${actual?.[f]} expected ${expected[f]}`);
    }
  }
  return diffs;
}

async function loadContext(token) {
  const [gm, sc, pl, ach, rank] = await Promise.all([
    timedFetch('/gamemode/findall', { token }),
    timedFetch('/score-config/findall', { token }),
    timedFetch('/playerlevel/findall', { token }),
    timedFetch('/achievement-progress/user', { token }),
    timedFetch('/player-rank-state/user', { token }),
  ]);
  const modes = Array.isArray(gm.data) ? gm.data : gm.data?.data || [];
  const configs = Array.isArray(sc.data) ? sc.data : sc.data?.data || [];
  const levels = Array.isArray(pl.data) ? pl.data : pl.data?.data || [];
  const byIdentity = {};
  for (const m of modes) byIdentity[m.identity] = m.id || m._id;
  const configByMode = {};
  for (const c of configs) {
    if (c.status !== 'active') continue;
    configByMode[String(c.gameMode)] = c;
  }
  return {
    modes,
    byIdentity,
    configByMode,
    levels,
    achievements: ach.data,
    rank: rank.data ?? rank,
  };
}

// ─── Phase: Scoreboard ─────────────────────────────────────────────────────
async function phaseScore(ctx) {
  const bucket = {
    passed: [],
    failed: [],
    warnings: [],
    cases: [],
  };
  log('\n=== PHASE: SCOREBOARD ===');
  const session = await guestLogin('score');
  const { byIdentity, configByMode } = ctx;
  const modeCases = [
    {
      identity: 'DriftDual',
      name: 'DD win first-of-day high stats',
      body: {
        position: 1,
        finish_time: 90,
        dnf_reason: 0,
        drift_score: 8000,
        peak_drift_speed: 180,
        longest_drift_time: 40,
        highest_single_drift_score: 3000,
      },
      expectCtx: (first) => ({
        driftScore: 8000,
        longestDriftSec: 40,
        peakSpeed: 180,
        playTimeSec: 90,
        outcome: 'WIN',
        winStreak: 1,
        isFirstMatchOfDay: first,
        isEarlyExit: false,
      }),
    },
    {
      identity: 'DriftDual',
      name: 'DD loss streak reset',
      body: {
        position: 2,
        finish_time: 100,
        dnf_reason: 0,
        drift_score: 2000,
        peak_drift_speed: 100,
        longest_drift_time: 10,
      },
      expectCtx: () => ({
        driftScore: 2000,
        longestDriftSec: 10,
        peakSpeed: 100,
        playTimeSec: 100,
        outcome: 'LOSS',
        winStreak: 0,
        isFirstMatchOfDay: false,
        isEarlyExit: false,
      }),
    },
    {
      identity: 'DriftDual',
      name: 'DD win streak build #2',
      body: {
        position: 1,
        finish_time: 80,
        dnf_reason: 0,
        drift_score: 5000,
        peak_drift_speed: 140,
        longest_drift_time: 20,
      },
      expectCtx: () => ({
        driftScore: 5000,
        longestDriftSec: 20,
        peakSpeed: 140,
        playTimeSec: 80,
        outcome: 'WIN',
        winStreak: 1,
        isFirstMatchOfDay: false,
        isEarlyExit: false,
      }),
    },
    {
      identity: 'DriftDual',
      name: 'DD win streak #2 (streak xp)',
      body: {
        position: 1,
        finish_time: 70,
        dnf_reason: 0,
        drift_score: 5000,
        peak_drift_speed: 150,
        longest_drift_time: 25,
      },
      expectCtx: () => ({
        driftScore: 5000,
        longestDriftSec: 25,
        peakSpeed: 150,
        playTimeSec: 70,
        outcome: 'WIN',
        winStreak: 2,
        isFirstMatchOfDay: false,
        isEarlyExit: false,
      }),
    },
    {
      identity: 'DriftDual',
      name: 'DD input caps clamp',
      body: {
        position: 1,
        finish_time: 9999,
        dnf_reason: 0,
        drift_score: 999999,
        peak_drift_speed: 999,
        longest_drift_time: 9999,
      },
      expectCtx: () => ({
        driftScore: 999999,
        longestDriftSec: 9999,
        peakSpeed: 999,
        playTimeSec: 9999,
        outcome: 'WIN',
        winStreak: 3,
        isFirstMatchOfDay: false,
        isEarlyExit: false,
      }),
    },
    {
      identity: 'Eliminate',
      name: 'EL win + playTime + stayTop2',
      body: {
        position: 1,
        stayTop2: true,
        finish_time: 200,
        dnf_reason: 0,
        drift_score: 9000,
        peak_drift_speed: 170,
        longest_drift_time: 50,
      },
      expectCtx: (first) => ({
        driftScore: 9000,
        longestDriftSec: 50,
        peakSpeed: 170,
        playTimeSec: 200,
        outcome: 'WIN',
        winStreak: 1,
        isFirstMatchOfDay: first,
        isEarlyExit: false,
      }),
    },
    {
      identity: 'Eliminate',
      name: 'EL loss mid place',
      body: {
        position: 4,
        finish_time: 150,
        dnf_reason: 0,
        drift_score: 3000,
        peak_drift_speed: 110,
        longest_drift_time: 15,
      },
      expectCtx: () => ({
        driftScore: 3000,
        longestDriftSec: 15,
        peakSpeed: 110,
        playTimeSec: 150,
        outcome: 'LOSS',
        winStreak: 0,
        isFirstMatchOfDay: false,
        isEarlyExit: false,
      }),
    },
    {
      identity: 'FreeToPlay',
      name: 'FTP drift-only (flags off)',
      body: {
        finish_time: 120,
        dnf_reason: 0,
        drift_score: 2000,
        peak_drift_speed: 120,
        longest_drift_time: 30,
        photoSnaps: true,
      },
      expectCtx: (first) => ({
        driftScore: 2000,
        longestDriftSec: 30,
        peakSpeed: 120,
        playTimeSec: 120,
        outcome: undefined,
        winStreak: 0,
        isFirstMatchOfDay: first,
        isEarlyExit: false,
      }),
    },
    {
      identity: 'FreeToPlay',
      name: 'FTP over cap clamp',
      body: {
        finish_time: 60,
        dnf_reason: 0,
        drift_score: 100000,
        peak_drift_speed: 300,
        longest_drift_time: 100,
      },
      expectCtx: () => ({
        driftScore: 100000,
        longestDriftSec: 100,
        peakSpeed: 300,
        playTimeSec: 60,
        outcome: undefined,
        winStreak: 0,
        isFirstMatchOfDay: false,
        isEarlyExit: false,
      }),
    },
    {
      identity: 'Training',
      name: 'Training high cap win',
      body: {
        position: 1,
        finish_time: 300,
        dnf_reason: 0,
        drift_score: 100000,
        peak_drift_speed: 200,
        longest_drift_time: 100,
      },
      expectCtx: (first) => ({
        driftScore: 100000,
        longestDriftSec: 100,
        peakSpeed: 200,
        playTimeSec: 300,
        outcome: 'WIN',
        winStreak: 1,
        isFirstMatchOfDay: first,
        isEarlyExit: false,
      }),
    },
  ];

  const firstByMode = {};
  for (const tc of modeCases) {
    const modeId = byIdentity[tc.identity];
    const cfg = configByMode[modeId];
    if (!modeId || !cfg) {
      assert(false, `${tc.name}: missing mode/config`, bucket);
      continue;
    }
    const isFirst = firstByMode[tc.identity] !== false;
    const expectRaw = tc.expectCtx(isFirst);
    // After first settle for mode, subsequent are not first-of-day for that mode
    // (server tracks per gameMode). For streak cases we set expectCtx accordingly.
    const expected = calcExpected(expectRaw, cfg);
    const result = await createAndSettle(session.token, modeId, tc.body, {
      roomSuffix: tc.name.replace(/\s+/g, '-').slice(0, 24),
    });
    firstByMode[tc.identity] = false;

    const sb = result.settle?.data?.scoreBoard;
    const fields = [
      'drift_score',
      'drift_score_xp',
      'longest_drift_sec',
      'longest_drift_xp',
      'peak_speed',
      'peak_speed_xp',
      'match_result_xp',
      'win_streak',
      'win_streak_xp',
      'first_match_of_day_xp',
      'play_time_xp',
      'total_xp',
      'coins',
    ];
    const diffs = scoreBoardClose(sb, expected, fields);
    const ok =
      result.settle?.ok &&
      result.settle?.data?.message === 'Match settled successfully' &&
      diffs.length === 0;
    assert(
      ok,
      `${tc.name} [${tc.identity}] total_xp=${sb?.total_xp} expected=${expected.total_xp}` +
        (diffs.length ? ` diffs=${diffs.join('; ')}` : ''),
      bucket,
    );
    if (result.settle?.data?.rankProgress !== undefined) {
      warn(`${tc.name}: rankProgress unexpectedly present in response`, bucket);
    } else {
      assert(true, `${tc.name}: rankProgress absent (commented out) as expected`, bucket);
    }
    bucket.cases.push({
      name: tc.name,
      identity: tc.identity,
      ms: result.settle?.ms,
      expected,
      actual: sb,
      diffs,
      message: result.settle?.data?.message,
    });
    log(
      `  ${ok ? 'PASS' : 'FAIL'} ${tc.name} xp=${sb?.total_xp}/${expected.total_xp} (${result.settle?.ms}ms)`,
    );
  }

  // Idempotent second settle
  const modeId = byIdentity.DriftDual;
  const once = await createAndSettle(session.token, modeId, {
    position: 1,
    drift_score: 100,
    dnf_reason: 0,
  });
  const twice = await settle(session.token, {
    match_id: once.matchId,
    position: 1,
    drift_score: 100,
    dnf_reason: 0,
  });
  assert(
    twice.data?.message === 'Match already settled',
    `idempotent settle: ${twice.data?.message}`,
    bucket,
  );

  report.phases.score = bucket;
  return bucket;
}

// ─── Phase: Achievements (all 35) ──────────────────────────────────────────
async function phaseAchievements(ctx) {
  const bucket = {
    passed: [],
    failed: [],
    warnings: [],
    unlocked: [],
    progress: {},
  };
  log('\n=== PHASE: ACHIEVEMENTS (35 tiers) ===');
  const session = await guestLogin('ach');
  const { byIdentity } = ctx;

  const unlockedKeys = new Set(); // taskKey:tier

  function collectUnlocks(settleRes, note) {
    const list = settleRes?.data?.userAchieved;
    if (!Array.isArray(list) || !list.length) return;
    for (const a of list) {
      const key = `${a.taskKey}:${a.tier}`;
      unlockedKeys.add(key);
      bucket.unlocked.push({ ...a, note, matchMs: settleRes.ms });
      log(`  UNLOCK ${key} ${a.achm_name || a.requiredTask || ''}`);
    }
  }

  async function loopWins(modeId, count, bodyFn, label) {
    const t0 = Date.now();
    for (let i = 0; i < count; i++) {
      const body = bodyFn(i);
      const r = await createAndSettle(session.token, modeId, body, {
        roomSuffix: `${label}-${i}`,
      });
      if (!r.settle?.ok) {
        warn(`${label}#${i} settle failed: ${JSON.stringify(r.settle?.data)}`, bucket);
        break;
      }
      collectUnlocks(r.settle, `${label}#${i + 1}`);
      if ((i + 1) % 50 === 0 || i === count - 1) {
        log(
          `  … ${label} ${i + 1}/${count} unlocked=${unlockedKeys.size} (${Date.now() - t0}ms)`,
        );
      }
    }
  }

  // FreeToPlay: DRIFT_POINTS + WIN_MICRO_CHALLENGES in one/few matches
  const ftpId = byIdentity.FreeToPlay;
  const micro500 = Array.from({ length: 500 }, (_, i) => ({
    challenge_code: `LIVE_CH_${(i % 20) + 1}`,
    challenge_position: 1,
  }));
  {
    const r = await createAndSettle(
      session.token,
      ftpId,
      {
        dnf_reason: 0,
        finish_time: 60,
        drift_score: 5_000_000,
        peak_drift_speed: 100,
        longest_drift_time: 10,
        microChlWon: micro500,
      },
      { roomSuffix: 'ftp-batch' },
    );
    assert(r.settle?.ok, `FTP batch settle ok`, bucket);
    collectUnlocks(r.settle, 'ftp-batch');
  }

  // PHOTO_SNAPS: +1 per match → need 500 (or skip-heavy: 10 for tier1-2 sample)
  const photoTarget = SKIP_HEAVY ? 10 : 500;
  await loopWins(
    ftpId,
    photoTarget,
    () => ({
      dnf_reason: 0,
      finish_time: 30,
      photoSnaps: true,
      drift_score: 1,
    }),
    'PHOTO',
  );

  // DriftDual: WIN_DUELS + WIN_IN_ROW via consecutive wins
  const ddId = byIdentity.DriftDual;
  const duelTarget = SKIP_HEAVY ? 10 : 500;
  await loopWins(
    ddId,
    duelTarget,
    () => ({
      position: 1,
      dnf_reason: 0,
      finish_time: 60,
      drift_score: 1000,
      peak_drift_speed: 120,
      longest_drift_time: 10,
      highest_single_drift_score: 500,
    }),
    'DUEL',
  );

  // Eliminate: WIN_ELIMINATION + STAY_TOP_2
  const elId = byIdentity.Eliminate;
  const elimTarget = SKIP_HEAVY ? 10 : 500;
  await loopWins(
    elId,
    elimTarget,
    () => ({
      position: 1,
      stayTop2: true,
      dnf_reason: 0,
      finish_time: 90,
      drift_score: 1000,
      peak_drift_speed: 120,
      longest_drift_time: 10,
    }),
    'ELIM',
  );

  const expected = [
    ...[1, 10, 50, 200, 500].map((n, i) => ({
      taskKey: 'WIN_DUELS',
      tier: i + 1,
      req: n,
    })),
    ...[2, 5, 10, 20, 50].map((n, i) => ({
      taskKey: 'WIN_IN_ROW',
      tier: i + 1,
      req: n,
    })),
    ...[1, 10, 50, 200, 500].map((n, i) => ({
      taskKey: 'WIN_ELIMINATION',
      tier: i + 1,
      req: n,
    })),
    ...[1, 10, 50, 200, 500].map((n, i) => ({
      taskKey: 'STAY_TOP_2',
      tier: i + 1,
      req: n,
    })),
    ...[10, 50, 100, 200, 500].map((n, i) => ({
      taskKey: 'PHOTO_SNAPS',
      tier: i + 1,
      req: n,
    })),
    ...[1, 10, 50, 200, 500].map((n, i) => ({
      taskKey: 'WIN_MICRO_CHALLENGES',
      tier: i + 1,
      req: n,
    })),
    ...[1e5, 5e5, 1e6, 2e6, 5e6].map((n, i) => ({
      taskKey: 'DRIFT_POINTS',
      tier: i + 1,
      req: n,
    })),
  ];

  const finalProg = await timedFetch('/achievement-progress/user', {
    token: session.token,
  });
  bucket.progress = finalProg.data;

  for (const e of expected) {
    const key = `${e.taskKey}:${e.tier}`;
    const inResponse = unlockedKeys.has(key);
    // Also accept completed in progress API if response missed (shouldn't)
    let inProgress = false;
    const groups = Array.isArray(finalProg.data?.data)
      ? finalProg.data.data
      : Array.isArray(finalProg.data)
        ? finalProg.data
        : [];
    for (const g of groups) {
      for (const t of g.tasks || []) {
        if (t.taskKey !== e.taskKey) continue;
        const tier = (t.achievements || []).find((a) => a.tier === e.tier);
        if (tier?.isCompleted) inProgress = true;
      }
    }
    const reachable =
      !SKIP_HEAVY ||
      e.req <= 10 ||
      e.taskKey === 'WIN_MICRO_CHALLENGES' ||
      e.taskKey === 'DRIFT_POINTS' ||
      (e.taskKey === 'WIN_IN_ROW' && e.req <= 10);

    if (!reachable) {
      warn(`skip heavy tier ${key} (req=${e.req})`, bucket);
      continue;
    }
    assert(
      inResponse || inProgress,
      `achievement ${key} unlocked (inUpdateResponse=${inResponse}, inProgress=${inProgress})`,
      bucket,
    );
    if (inProgress && !inResponse) {
      warn(
        `${key} completed in progress API but not seen in update userAchieved`,
        bucket,
      );
    }
  }

  assert(
    unlockedKeys.size >= (SKIP_HEAVY ? 10 : 30),
    `unlocked via update response count=${unlockedKeys.size}`,
    bucket,
  );
  bucket.unlockedCount = unlockedKeys.size;
  bucket.unlockedKeys = [...unlockedKeys].sort();
  report.phases.achievements = bucket;
  return bucket;
}

// ─── Phase: Level up ───────────────────────────────────────────────────────
async function phaseLevel(ctx) {
  const bucket = {
    passed: [],
    failed: [],
    warnings: [],
    popups: [],
    levelsCatalog: ctx.levels.length,
  };
  log('\n=== PHASE: LEVEL UP ===');
  assert(ctx.levels.length === 51, `playerlevel catalog size=${ctx.levels.length} (want 51)`, bucket);

  // Monotonic thresholds
  let mono = true;
  for (let i = 1; i < ctx.levels.length; i++) {
    if (ctx.levels[i].requiredXp < ctx.levels[i - 1].requiredXp) mono = false;
  }
  assert(mono, 'level requiredXp monotonic', bucket);
  assert(ctx.levels[0].requiredXp === 0, 'level 1 requiredXp=0', bucket);
  assert(
    ctx.levels[50].requiredXp === 6543931 || ctx.levels[50].requiredXp > 6e6,
    `level 51 requiredXp=${ctx.levels[50].requiredXp}`,
    bucket,
  );

  const session = await guestLogin('level');
  const trainingId = ctx.byIdentity.Training;
  const maxMatches = SKIP_HEAVY ? 30 : 120;
  const seenLevels = new Set();

  for (let i = 0; i < maxMatches; i++) {
    const r = await createAndSettle(
      session.token,
      trainingId,
      {
        position: 1,
        dnf_reason: 0,
        finish_time: 900,
        drift_score: 500000,
        peak_drift_speed: 400,
        longest_drift_time: 600,
        highest_single_drift_score: 20000,
      },
      { roomSuffix: `lvl-${i}`, roomType: 0 },
    );
    if (!r.settle?.ok) {
      warn(`level match#${i} failed: ${JSON.stringify(r.settle?.data)}`, bucket);
      break;
    }
    const popup = r.settle.data?.levelPopUp;
    if (popup) {
      bucket.popups.push(popup);
      seenLevels.add(popup.current_level);
      log(
        `  levelPopUp → level ${popup.current_level} asset=${popup.assetType}/${popup.assetId} amt=${popup.amt_text} (match ${i + 1})`,
      );
      assert(
        typeof popup.current_level === 'number' &&
          popup.current_level >= 2 &&
          popup.current_level <= 51,
        `levelPopUp current_level=${popup.current_level} in 2..51`,
        bucket,
      );
      assert(
        popup.assetType != null && popup.amt_text != null,
        `levelPopUp shape ok at L${popup.current_level}`,
        bucket,
      );
    }
    // Stop if we somehow hit 51
    if (popup?.current_level >= 51) break;
  }

  const me = await timedFetch('/user/find', { token: session.token });
  const userLevel =
    me.data?.data?.level ?? me.data?.level ?? me.data?.data?.playerLevel;
  bucket.finalUserLevel = userLevel;
  bucket.uniquePopups = [...seenLevels].sort((a, b) => a - b);

  assert(bucket.popups.length >= 1, `got >=1 levelPopUp (got ${bucket.popups.length})`, bucket);
  warn(
    `Live XP cap: full 1→51 needs ~${ctx.levels[50].requiredXp} XP; verified popups for levels: ${bucket.uniquePopups.join(',') || 'none'}; final user level≈${userLevel}`,
    bucket,
  );

  report.phases.level = bucket;
  return bucket;
}

// ─── Phase: Rank progression ───────────────────────────────────────────────
async function phaseRank(ctx) {
  const bucket = {
    passed: [],
    failed: [],
    warnings: [],
    snapshots: [],
    eventsInferred: [],
  };
  log('\n=== PHASE: RANK (via /player-rank-state/user; rankProgress commented out) ===');
  const session = await guestLogin('rank');
  const ddId = ctx.byIdentity.DriftDual;
  const elId = ctx.byIdentity.Eliminate;

  async function snap(label) {
    const r = await timedFetch('/player-rank-state/user', {
      token: session.token,
    });
    const p = r.data?.player || r.data?.data?.player || r.data;
    const row = {
      label,
      rank: p?.rank,
      subTier: p?.subTier,
      rankXp: p?.rankXp,
      cumulativeRankXp: p?.cumulativeRankXp,
      demotionShieldActive: p?.demotionShieldActive,
      ms: r.ms,
    };
    bucket.snapshots.push(row);
    log(
      `  snap ${label}: rank=${row.rank} sub=${row.subTier} xp=${row.rankXp} cum=${row.cumulativeRankXp} shield=${row.demotionShieldActive}`,
    );
    return row;
  }

  let prev = await snap('start');
  assert(prev.rank === 6, `start at SALIK(6) got ${prev.rank}`, bucket);

  // Strong DD wins to promote Salik → Saqr (need 300 RankXP)
  // winBase 25 + elite + speed + streak can be ~40+/match
  const winBody = (i) => ({
    position: 1,
    dnf_reason: 0,
    finish_time: 80,
    drift_score: 20000,
    peak_drift_speed: 180,
    longest_drift_time: 30,
    highest_single_drift_score: 9000,
  });

  let rankProgressAbsent = true;
  for (let i = 0; i < 40; i++) {
    const r = await createAndSettle(session.token, ddId, winBody(i), {
      roomSuffix: `rank-w-${i}`,
    });
    if (r.settle?.data?.rankProgress !== undefined) rankProgressAbsent = false;

    const cur = await snap(`after-win-${i + 1}`);
    if (
      cur.rank < prev.rank ||
      (cur.rank === prev.rank && Number(cur.subTier) > Number(prev.subTier))
    ) {
      bucket.eventsInferred.push({
        type: cur.rank < prev.rank ? 'FULL_RANK_PROMOTE' : 'SUB_TIER_PROMOTE',
        from: prev,
        to: cur,
      });
      log(`  EVENT promote inferred → rank ${cur.rank} sub ${cur.subTier}`);
    }
    prev = cur;
    if (cur.rank <= 5 && Number(cur.subTier) >= 2) break; // SAQR II+
    if ((cur.cumulativeRankXp || 0) >= 900) break;
  }
  assert(rankProgressAbsent, 'rankProgress absent on settle responses', bucket);

  assert(
    bucket.eventsInferred.some((e) => e.type.includes('PROMOTE')) ||
      prev.rank < 6 ||
      prev.cumulativeRankXp > 0,
    `rank progressed from Salik (cumXp=${prev.cumulativeRankXp} rank=${prev.rank})`,
    bucket,
  );

  // Demote path: quit / loss penalties
  const beforeDemote = prev;
  for (let i = 0; i < 25; i++) {
    const r = await createAndSettle(
      session.token,
      ddId,
      {
        position: 2,
        dnf_reason: 2, // QUIT
        finish_time: 10,
        drift_score: 100,
        peak_drift_speed: 50,
        longest_drift_time: 1,
      },
      { roomSuffix: `rank-l-${i}` },
    );
    if (!r.settle?.ok) {
      warn(`demote settle failed ${JSON.stringify(r.settle?.data)}`, bucket);
      break;
    }
    const cur = await snap(`after-loss-${i + 1}`);
    if (
      cur.rank > prev.rank ||
      (cur.rank === prev.rank && cur.subTier < prev.subTier) ||
      (cur.demotionShieldActive === false && prev.demotionShieldActive === true)
    ) {
      let type = 'SUB_TIER_DEMOTE';
      if (cur.rank > prev.rank) type = 'FULL_RANK_DEMOTE';
      if (prev.demotionShieldActive && !cur.demotionShieldActive && cur.rank === prev.rank && cur.subTier === prev.subTier) {
        type = 'SHIELD_ABSORB';
      }
      bucket.eventsInferred.push({ type, from: prev, to: cur });
      log(`  EVENT ${type} inferred`);
    }
    prev = cur;
    if (bucket.eventsInferred.filter((e) => e.type.includes('DEMOTE') || e.type === 'SHIELD_ABSORB').length >= 2) {
      break;
    }
  }

  // Elimination placement XP path
  const beforeEl = prev;
  for (let i = 0; i < 8; i++) {
    await createAndSettle(
      session.token,
      elId,
      {
        position: 1,
        stayTop2: true,
        dnf_reason: 0,
        finish_time: 120,
        drift_score: 15000,
        peak_drift_speed: 170,
        longest_drift_time: 40,
        highest_single_drift_score: 8000,
      },
      { roomSuffix: `rank-el-${i}` },
    );
    prev = await snap(`after-elim-${i + 1}`);
  }
  if (prev.cumulativeRankXp !== beforeEl.cumulativeRankXp) {
    assert(
      true,
      `elimination matches changed cumulativeRankXp ${beforeEl.cumulativeRankXp}→${prev.cumulativeRankXp}`,
      bucket,
    );
  } else {
    warn('elimination matches did not change cumulativeRankXp', bucket);
  }

  const promoteCount = bucket.eventsInferred.filter((e) =>
    e.type.includes('PROMOTE'),
  ).length;
  const demoteCount = bucket.eventsInferred.filter(
    (e) => e.type.includes('DEMOTE') || e.type === 'SHIELD_ABSORB',
  ).length;
  assert(promoteCount >= 1, `inferred promote events=${promoteCount}`, bucket);
  if (beforeDemote.rank < 6 || beforeDemote.subTier > 0) {
    assert(
      demoteCount >= 1 || prev.rankXp < beforeDemote.rankXp || prev.rank > beforeDemote.rank,
      `demote/shield/xp-drop observed (events=${demoteCount})`,
      bucket,
    );
  } else {
    warn('could not reach sub-tier high enough to observe demote cleanly', bucket);
  }

  report.phases.rank = bucket;
  return bucket;
}

// ─── Phase: Timings cold/warm ──────────────────────────────────────────────
async function phaseTimings(ctx) {
  const bucket = {
    passed: [],
    failed: [],
    warnings: [],
    rows: [],
  };
  log('\n=== PHASE: TIMINGS (cold≈1st hit / warm≈2nd+ hit; no Redis FLUSH on remote) ===');
  warn(
    'True Redis FLUSH not available over public HTTP; cold = first fetch of unique/cached key, warm = immediate repeat',
    bucket,
  );

  const session = await guestLogin('timing');
  const ddId = ctx.byIdentity.DriftDual;

  async function measure(name, fn, repeats = 3) {
    const samples = [];
    for (let i = 0; i < repeats; i++) {
      const r = await fn(i);
      samples.push(r);
    }
    const cold = samples[0];
    const warmSamples = samples.slice(1);
    const warmAvg = Math.round(
      warmSamples.reduce((a, s) => a + s.ms, 0) / Math.max(1, warmSamples.length),
    );
    const row = {
      name,
      coldMs: cold.ms,
      warmAvgMs: warmAvg,
      warmSamples: warmSamples.map((s) => s.ms),
      coldStatus: cold.status,
      ok: samples.every((s) => s.ok),
    };
    bucket.rows.push(row);
    assert(row.ok, `${name} all ok (cold=${row.coldMs}ms warmAvg=${row.warmAvgMs}ms)`, bucket);
    log(
      `  ${name}: cold=${row.coldMs}ms warmAvg=${row.warmAvgMs}ms warm=[${row.warmSamples.join(',')}]`,
    );
    return row;
  }

  // Create a match to use for find endpoints
  const created = await createMatch(session.token, ddId, 0, 'timing');
  const matchId = created.matchId;
  const roomId = created.data?.room_id; // may be undefined — use from request
  // re-read via find

  await measure('POST /match-history/create', async (i) => {
    const r = await createMatch(session.token, ddId, 0, `t-c-${i}`);
    return { ms: r.ms, status: r.status, ok: r.ok && !!r.matchId };
  });

  await measure('GET /match-history/find/:id', async () => {
    const r = await timedFetch(`/match-history/find/${matchId}`, {
      token: session.token,
    });
    return { ms: r.ms, status: r.status, ok: r.ok };
  });

  // room find — get room from find match
  const found = await timedFetch(`/match-history/find/${matchId}`, {
    token: session.token,
  });
  const room =
    found.data?.room_id ||
    found.data?.roomId ||
    found.data?.data?.room_id ||
    found.data?.data?.roomId;
  if (room) {
    await measure('GET /match-history/room/:id', async () => {
      const r = await timedFetch(`/match-history/room/${room}`, {
        token: session.token,
      });
      return { ms: r.ms, status: r.status, ok: r.ok };
    });
  } else {
    warn('could not resolve room_id for room timing', bucket);
  }

  await measure('PATCH /match-history/update/:id', async (i) => {
    // create fresh then update
    const c = await createMatch(session.token, ddId, 0, `t-u-${i}`);
    const r = await timedFetch(`/match-history/update/${c.matchId}`, {
      method: 'PATCH',
      token: session.token,
      body: { status: 1 },
    });
    return { ms: r.ms, status: r.status, ok: r.ok };
  });

  await measure('PATCH /match-player-data/update', async (i) => {
    const r = await createAndSettle(
      session.token,
      ddId,
      {
        position: 1,
        dnf_reason: 0,
        finish_time: 60,
        drift_score: 2000,
        peak_drift_speed: 120,
        longest_drift_time: 10,
      },
      { roomSuffix: `t-s-${i}` },
    );
    return {
      ms: (r.create?.ms || 0) + (r.settle?.ms || 0),
      settleMs: r.settle?.ms,
      status: r.settle?.status,
      ok: r.settle?.ok,
    };
  });

  // Also record settle-only separately
  {
    const samples = [];
    for (let i = 0; i < 3; i++) {
      const c = await createMatch(session.token, ddId, 0, `t-so-${i}`);
      const s = await settle(session.token, {
        match_id: c.matchId,
        position: 2,
        dnf_reason: 0,
        finish_time: 50,
        drift_score: 1500,
        peak_drift_speed: 100,
        longest_drift_time: 8,
      });
      samples.push(s);
    }
    bucket.rows.push({
      name: 'PATCH /match-player-data/update (settle-only)',
      coldMs: samples[0].ms,
      warmAvgMs: Math.round((samples[1].ms + samples[2].ms) / 2),
      warmSamples: [samples[1].ms, samples[2].ms],
      ok: samples.every((s) => s.ok),
    });
    log(
      `  settle-only: cold=${samples[0].ms}ms warmAvg=${Math.round((samples[1].ms + samples[2].ms) / 2)}ms`,
    );
  }

  await measure('GET /match-player-data/user', async () => {
    const r = await timedFetch('/match-player-data/user', {
      token: session.token,
    });
    // may need query params
    if (r.status === 400) {
      const r2 = await timedFetch(
        '/match-player-data/user?room_type=0&game_mode=1',
        { token: session.token },
      );
      return { ms: r2.ms, status: r2.status, ok: r2.ok };
    }
    return { ms: r.ms, status: r.status, ok: r.ok };
  });

  await measure('GET /match-player-data/user-stats', async () => {
    const r = await timedFetch('/match-player-data/user-stats?game_mode=1', {
      token: session.token,
    });
    return { ms: r.ms, status: r.status, ok: r.ok };
  });

  report.phases.timings = bucket;
  return bucket;
}

// ─── Main ──────────────────────────────────────────────────────────────────
async function main() {
  log(`Live full test → ${BASE} run=${RUN_ID}`);
  log(`Phases: ${[...PHASES].join(', ')} skipHeavy=${SKIP_HEAVY}`);

  const health = await timedFetch('/health');
  if (!health.ok) {
    throw new Error(`Server not healthy: ${health.status} ${health.err}`);
  }
  log(`Health OK (${health.ms}ms)`);

  const boot = await guestLogin('boot');
  const ctx = await loadContext(boot.token);
  log(
    'Modes:',
    Object.entries(ctx.byIdentity)
      .map(([k, v]) => `${k}=${v}`)
      .join(', '),
  );
  log(`Levels catalog: ${ctx.levels.length}`);

  if (PHASES.has('score')) await phaseScore(ctx);
  if (PHASES.has('achievements')) await phaseAchievements(ctx);
  if (PHASES.has('level')) await phaseLevel(ctx);
  if (PHASES.has('rank')) await phaseRank(ctx);
  if (PHASES.has('timings')) await phaseTimings(ctx);

  report.finishedAt = new Date().toISOString();
  const outFile = path.join(OUT_DIR, `${RUN_ID}.json`);
  fs.writeFileSync(outFile, JSON.stringify(report, null, 2));

  log('\n========== SUMMARY ==========');
  log(`PASS=${report.summary.pass} FAIL=${report.summary.fail} WARN=${report.summary.warn}`);
  for (const [phase, b] of Object.entries(report.phases)) {
    log(
      `  ${phase}: pass=${b.passed.length} fail=${b.failed.length} warn=${b.warnings.length}`,
    );
    if (b.failed?.length) {
      for (const f of b.failed.slice(0, 20)) log(`    - ${f}`);
    }
  }
  log(`Report: ${outFile}`);
  if (report.summary.fail > 0) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
