/**
 * Live mission flow smoke — mirrors mission-system.simulation scenarios over HTTP.
 *
 * Coverage:
 *  1) GET /missions/board shape + non-empty window (if catalog aligned)
 *  2) Drift Duel settle → SR1/SR2/SR4/SR5/SR6 progress / missionPopUp
 *  3) Training settle → SR3 possible; SR5/SR6 must NOT advance
 *  4) FreeToPlay settle → no mission progress / empty missionPopUp
 *  5) Board count/status deltas after settles
 *
 * Usage (live — only when explicitly requested):
 *   API_BASE_URL=http://64.227.171.181:5000 node scripts/live-mission-flow-smoke.mjs
 *
 * Default BASE is localhost to avoid accidental prod hits.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BASE = (process.env.API_BASE_URL || 'http://localhost:5000').replace(
  /\/$/,
  '',
);
const RUN = `mission-live-${Date.now()}`;
const OUT_DIR = path.join(__dirname, 'live-test-output');
fs.mkdirSync(OUT_DIR, { recursive: true });

const report = {
  baseUrl: BASE,
  runId: RUN,
  startedAt: new Date().toISOString(),
  steps: [],
  summary: { pass: 0, fail: 0, warn: 0 },
};

function log(...xs) {
  console.log(...xs);
}

function assert(cond, msg) {
  if (cond) {
    report.summary.pass++;
    log('  PASS', msg);
    return true;
  }
  report.summary.fail++;
  log('  FAIL', msg);
  return false;
}

function warn(msg) {
  report.summary.warn++;
  log('  WARN', msg);
}

async function req(pathname, { method = 'GET', token, body } = {}) {
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const t0 = performance.now();
  let status = 0;
  let data = null;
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
    return {
      ok: false,
      status: 0,
      ms: Math.round(performance.now() - t0),
      data: null,
      error: e.message,
    };
  }
  return {
    ok: status >= 200 && status < 300,
    status,
    ms: Math.round(performance.now() - t0),
    data,
  };
}

function boardMap(board) {
  const map = new Map();
  for (const row of [...(board?.daily || []), ...(board?.weekly || [])]) {
    map.set(row.missionId, row);
  }
  return map;
}

function findByText(board, re) {
  return [...(board?.daily || []), ...(board?.weekly || [])].filter((m) =>
    re.test(String(m.missionText || '')),
  );
}

async function getBoard(token) {
  const res = await req('/missions/board', { token });
  return res;
}

async function createAndSettle(token, byId, opts) {
  const {
    name,
    modeIdentity,
    roomType = 0,
    settle,
  } = opts;
  const modeId = byId[modeIdentity];
  if (!modeId) {
    assert(false, `${name}: missing game mode ${modeIdentity}`);
    return null;
  }

  const created = await req('/match-history/create', {
    method: 'POST',
    token,
    body: {
      room_id: `${RUN}-${name.replace(/\s+/g, '-').slice(0, 24)}-${Math.random().toString(36).slice(2, 6)}`,
      game_mode: modeId,
      started_at: new Date().toISOString(),
      room_type: roomType,
      isPrivateRoom: false,
    },
  });
  const matchId = created.data?.match_id || created.data?.id || created.data?._id;
  if (!created.ok || !matchId) {
    assert(
      false,
      `${name}: create match HTTP ${created.status} body=${JSON.stringify(created.data).slice(0, 200)}`,
    );
    return null;
  }

  const settled = await req('/match-player-data/update', {
    method: 'PATCH',
    token,
    body: { match_id: matchId, ...settle },
  });
  if (!settled.ok) {
    assert(
      false,
      `${name}: settle HTTP ${settled.status} (${settled.ms}ms) ${JSON.stringify(settled.data).slice(0, 300)}`,
    );
    return null;
  }

  assert(
    settled.data?.message === 'Match settled successfully' ||
      settled.data?.message === 'Match already settled',
    `${name}: settle message=${settled.data?.message} (${settled.ms}ms)`,
  );

  return {
    matchId,
    ms: settled.ms,
    data: settled.data,
    popup: Array.isArray(settled.data?.missionPopUp)
      ? settled.data.missionPopUp
      : settled.data?.missionPopUp == null
        ? []
        : [settled.data.missionPopUp],
  };
}

function popupIds(popup) {
  return (popup || []).map((p) => p.missionId);
}

async function main() {
  log(`=== Live mission flow smoke @ ${BASE} ===`);
  log(`runId=${RUN}`);

  const health = await req('/health');
  if (!assert(health.ok, `health ok (${health.status})`)) {
    log('Abort: cannot reach live server');
    process.exit(1);
  }

  const login = await req('/auth/login/guest', {
    method: 'POST',
    body: { auth_id: RUN, primaryPlatform: 1 },
  });
  if (!assert(login.ok && !!login.data?.access_token, 'guest login')) {
    log(JSON.stringify(login.data).slice(0, 400));
    process.exit(1);
  }
  const token = login.data.access_token;
  const playerId = login.data?.data?.id ?? login.data?.id;
  log(`playerId=${playerId}`);

  const modesRes = await req('/gamemode/findall', { token });
  const list = Array.isArray(modesRes.data)
    ? modesRes.data
    : modesRes.data?.data || [];
  const byId = {};
  for (const m of list) byId[m.identity] = m.id || m._id;
  log('modes:', Object.keys(byId).join(', ') || '(none)');
  assert(!!byId.DriftDual, 'DriftDual mode present');
  assert(!!byId.FreeToPlay, 'FreeToPlay mode present');

  // ── Board baseline ──────────────────────────────────────────────────────
  log('\n--- GET /missions/board (baseline) ---');
  let boardRes = await getBoard(token);
  assert(boardRes.ok, `board HTTP ${boardRes.status} (${boardRes.ms}ms)`);
  let board = boardRes.data;
  // Nest may wrap { data: { daily, weekly } }
  if (board?.daily == null && board?.data?.daily) board = board.data;

  assert(Array.isArray(board?.daily), 'board.daily is array');
  assert(Array.isArray(board?.weekly), 'board.weekly is array');

  const baseline = boardMap(board);
  log(
    `board daily=${board.daily.length} weekly=${board.weekly.length} ids=[${[...baseline.keys()].join(', ')}]`,
  );
  report.steps.push({
    step: 'board_baseline',
    daily: board.daily,
    weekly: board.weekly,
    ms: boardRes.ms,
  });

  if (baseline.size === 0) {
    warn(
      'Board empty — season day/week may not match seeded catalog, or missions not imported on live. Progress tests will be limited.',
    );
  } else {
    for (const row of baseline.values()) {
      assert(
        typeof row.missionId === 'number' &&
          typeof row.target === 'number' &&
          typeof row.count === 'number' &&
          typeof row.missionText === 'string' &&
          typeof row.status === 'string',
        `board row shape missionId=${row.missionId}`,
      );
    }
  }

  // Infer active task types from board text / ids (catalog may differ slightly)
  const hasAny = (pred) => [...baseline.values()].some(pred);

  // ── Case A: Drift Duel win — SR5 (+ maybe SR1/SR6) ──────────────────────
  log('\n--- Case A: Drift Duel WIN (SR5 / streak / playtime) ---');
  boardRes = await getBoard(token);
  board = boardRes.data?.daily != null ? boardRes.data : boardRes.data?.data;
  const mapBeforeA = boardMap(board);

  const caseA = await createAndSettle(token, byId, {
    name: 'dd-win',
    modeIdentity: 'DriftDual',
    roomType: 0,
    settle: {
      position: 1,
      finish_time: 90,
      dnf_reason: 0,
      drift_score: 500,
      peak_drift_speed: 85,
      longest_drift_time: 10,
      highest_single_drift_score: 100,
    },
  });
  if (caseA) {
    log('missionPopUp:', JSON.stringify(caseA.popup));
    report.steps.push({ step: 'dd_win', popup: caseA.popup, ms: caseA.ms });

    boardRes = await getBoard(token);
    board = boardRes.data?.daily != null ? boardRes.data : boardRes.data?.data;
    const mapAfterA = boardMap(board);

    // Any ACTIVE win mission should have count+1 or CLAIMED/COMPLETED
    let winProgressed = false;
    for (const [id, before] of mapBeforeA) {
      const after = mapAfterA.get(id);
      if (!after) continue;
      const text = String(before.missionText || '').toLowerCase();
      const looksWin =
        /\bwin\b/.test(text) && !/streak/.test(text);
      if (!looksWin && before.status !== 'ACTIVE') continue;
      if (looksWin) {
        if (
          after.count > before.count ||
          after.status === 'CLAIMED' ||
          after.status === 'COMPLETED' ||
          popupIds(caseA.popup).includes(id)
        ) {
          winProgressed = true;
          assert(true, `SR5-ish mission ${id} progressed ${before.count}→${after.count} status=${after.status}`);
        }
      }
    }
    if (mapBeforeA.size > 0 && hasAny((m) => /\bwin\b/i.test(m.missionText) && !/streak/i.test(m.missionText))) {
      assert(winProgressed, 'at least one win mission progressed on DD win');
    } else if (mapBeforeA.size === 0) {
      warn('skipped SR5 assert — empty board');
    } else {
      warn('no obvious win mission on board text; checking popup only');
      if (caseA.popup.length) {
        assert(true, `popup claimed missions: ${popupIds(caseA.popup).join(',')}`);
      }
    }
  }

  // ── Case B: peak speed 100 — SR4 ────────────────────────────────────────
  log('\n--- Case B: Drift Duel peak speed 100 (SR4) ---');
  boardRes = await getBoard(token);
  board = boardRes.data?.daily != null ? boardRes.data : boardRes.data?.data;
  const mapBeforeB = boardMap(board);

  const caseB = await createAndSettle(token, byId, {
    name: 'dd-speed100',
    modeIdentity: 'DriftDual',
    roomType: 0,
    settle: {
      position: 2,
      finish_time: 60,
      dnf_reason: 0,
      drift_score: 100,
      peak_drift_speed: 100,
      longest_drift_time: 5,
      highest_single_drift_score: 50,
    },
  });
  if (caseB) {
    log('missionPopUp:', JSON.stringify(caseB.popup));
    report.steps.push({ step: 'dd_speed', popup: caseB.popup, ms: caseB.ms });

    boardRes = await getBoard(token);
    board = boardRes.data?.daily != null ? boardRes.data : boardRes.data?.data;
    const mapAfterB = boardMap(board);

    let speedProgressed = false;
    for (const [id, before] of mapBeforeB) {
      const after = mapAfterB.get(id);
      if (!after || before.status !== 'ACTIVE') continue;
      const text = String(before.missionText || '').toLowerCase();
      if (!/(km\/h|kmh|speed)/.test(text)) continue;
      if (
        after.count >= before.target ||
        after.status === 'CLAIMED' ||
        after.status === 'COMPLETED' ||
        popupIds(caseB.popup).includes(id)
      ) {
        speedProgressed = true;
        assert(
          true,
          `SR4 mission ${id} completed/progressed count=${after.count}/${after.target} status=${after.status}`,
        );
      }
    }
    if (hasAny((m) => /(km\/h|kmh|speed)/i.test(m.missionText))) {
      assert(speedProgressed, 'speed mission progressed at 100 km/h');
    } else {
      warn('no speed mission on current board window');
    }
  }

  // ── Case C: 2 minutes play — SR1 ────────────────────────────────────────
  log('\n--- Case C: Drift Duel 120s play (SR1) ---');
  boardRes = await getBoard(token);
  board = boardRes.data?.daily != null ? boardRes.data : boardRes.data?.data;
  const mapBeforeC = boardMap(board);

  const caseC = await createAndSettle(token, byId, {
    name: 'dd-play2m',
    modeIdentity: 'DriftDual',
    roomType: 0,
    settle: {
      position: 2,
      finish_time: 120,
      dnf_reason: 0,
      drift_score: 0,
      peak_drift_speed: 0,
      longest_drift_time: 0,
      highest_single_drift_score: 0,
    },
  });
  if (caseC) {
    log('missionPopUp:', JSON.stringify(caseC.popup));
    report.steps.push({ step: 'dd_playtime', popup: caseC.popup, ms: caseC.ms });

    boardRes = await getBoard(token);
    board = boardRes.data?.daily != null ? boardRes.data : boardRes.data?.data;
    const mapAfterC = boardMap(board);

    let playProgressed = false;
    for (const [id, before] of mapBeforeC) {
      const after = mapAfterC.get(id);
      if (!after) continue;
      const text = String(before.missionText || '').toLowerCase();
      if (!/(minute|play\s+drift|play time)/.test(text)) continue;
      if (
        after.count > before.count ||
        after.status === 'CLAIMED' ||
        after.status === 'COMPLETED' ||
        popupIds(caseC.popup).includes(id)
      ) {
        playProgressed = true;
        assert(
          true,
          `SR1 mission ${id} ${before.count}→${after.count} status=${after.status}`,
        );
      }
    }
    if (hasAny((m) => /(minute|play\s+drift|play time)/i.test(m.missionText))) {
      assert(playProgressed, 'play-time mission progressed by +2 min');
    } else {
      warn('no play-time mission on current board window');
    }
  }

  // ── Case D: win streak SR6 — win, loss (reset), win, win ─────────────────
  log('\n--- Case D: win streak SR6 (win → loss reset → 2 wins) ---');
  boardRes = await getBoard(token);
  board = boardRes.data?.daily != null ? boardRes.data : boardRes.data?.data;
  const streakMission = [...boardMap(board).values()].find((m) =>
    /streak/i.test(String(m.missionText || '')),
  );

  if (!streakMission) {
    warn('no streak mission on board — skipping SR6 sequence asserts');
  } else {
    log(
      `streak missionId=${streakMission.missionId} target=${streakMission.target} count=${streakMission.count}`,
    );

    await createAndSettle(token, byId, {
      name: 'dd-streak-w1',
      modeIdentity: 'DriftDual',
      settle: {
        position: 1,
        finish_time: 60,
        dnf_reason: 0,
        drift_score: 10,
        peak_drift_speed: 50,
        highest_single_drift_score: 10,
      },
    });

    boardRes = await getBoard(token);
    board = boardRes.data?.daily != null ? boardRes.data : boardRes.data?.data;
    let streak = boardMap(board).get(streakMission.missionId);
    if (streak?.status === 'ACTIVE') {
      assert(
        streak.count >= 1 || streak.count === streakMission.target,
        `after win1 streak count=${streak?.count}`,
      );
    } else {
      assert(
        streak?.status === 'CLAIMED' || streak?.status === 'COMPLETED',
        `streak already done status=${streak?.status}`,
      );
    }

    // Loss should reset if still ACTIVE
    if (streak?.status === 'ACTIVE') {
      await createAndSettle(token, byId, {
        name: 'dd-streak-loss',
        modeIdentity: 'DriftDual',
        settle: {
          position: 2,
          finish_time: 60,
          dnf_reason: 0,
          drift_score: 10,
          peak_drift_speed: 50,
          highest_single_drift_score: 10,
        },
      });
      boardRes = await getBoard(token);
      board = boardRes.data?.daily != null ? boardRes.data : boardRes.data?.data;
      streak = boardMap(board).get(streakMission.missionId);
      assert(
        streak?.count === 0,
        `after loss streak reset count=${streak?.count}`,
      );

      // Two wins to complete if target=2
      const need = streakMission.target || 2;
      let lastPopup = [];
      for (let i = 0; i < need; i++) {
        const r = await createAndSettle(token, byId, {
          name: `dd-streak-w${i + 2}`,
          modeIdentity: 'DriftDual',
          settle: {
            position: 1,
            finish_time: 60,
            dnf_reason: 0,
            drift_score: 10,
            peak_drift_speed: 50,
            highest_single_drift_score: 10,
          },
        });
        lastPopup = r?.popup || [];
      }
      boardRes = await getBoard(token);
      board = boardRes.data?.daily != null ? boardRes.data : boardRes.data?.data;
      streak = boardMap(board).get(streakMission.missionId);
      assert(
        streak?.status === 'CLAIMED' ||
          streak?.status === 'COMPLETED' ||
          streak?.count >= streakMission.target ||
          popupIds(lastPopup).includes(streakMission.missionId),
        `streak complete status=${streak?.status} count=${streak?.count} popup=${popupIds(lastPopup)}`,
      );
    }
  }

  // ── Case E: Training — no SR5/SR6; SR3 possible ─────────────────────────
  log('\n--- Case E: Training settle (SR3 ok; no win/streak) ---');
  boardRes = await getBoard(token);
  board = boardRes.data?.daily != null ? boardRes.data : boardRes.data?.data;
  const mapBeforeE = boardMap(board);
  const winIdsBefore = [...mapBeforeE.values()]
    .filter(
      (m) =>
        m.status === 'ACTIVE' &&
        /\bwin\b/i.test(m.missionText) &&
        !/streak/i.test(m.missionText),
    )
    .map((m) => ({ id: m.missionId, count: m.count }));
  const streakBefore = [...mapBeforeE.values()].find((m) =>
    /streak/i.test(m.missionText),
  );

  const caseE = await createAndSettle(token, byId, {
    name: 'training-sr3',
    modeIdentity: 'DriftDual', // identity ignored when roomType=3
    roomType: 3,
    settle: {
      position: 1,
      finish_time: 60,
      dnf_reason: 0,
      drift_score: 0,
      peak_drift_speed: 0,
      highest_single_drift_score: 200,
    },
  });
  if (caseE) {
    log('missionPopUp:', JSON.stringify(caseE.popup));
    report.steps.push({
      step: 'training',
      popup: caseE.popup,
      ms: caseE.ms,
    });

    boardRes = await getBoard(token);
    board = boardRes.data?.daily != null ? boardRes.data : boardRes.data?.data;
    const mapAfterE = boardMap(board);

    for (const w of winIdsBefore) {
      const after = mapAfterE.get(w.id);
      assert(
        after?.count === w.count,
        `Training must NOT advance win mission ${w.id} (${w.count}→${after?.count})`,
      );
    }
    if (streakBefore?.status === 'ACTIVE') {
      const after = mapAfterE.get(streakBefore.missionId);
      assert(
        after?.count === streakBefore.count,
        `Training must NOT advance streak ${streakBefore.missionId}`,
      );
    }

    // If a training one-drift mission exists, it should progress
    const trainLike = [...mapBeforeE.values()].filter((m) =>
      /training|one drift|single drift|highest/i.test(String(m.missionText)),
    );
    if (trainLike.length) {
      let ok = false;
      for (const m of trainLike) {
        const after = mapAfterE.get(m.missionId);
        if (
          (after && after.count > m.count) ||
          popupIds(caseE.popup).includes(m.missionId)
        ) {
          ok = true;
          assert(true, `SR3-ish ${m.missionId} progressed`);
        }
      }
      if (!ok) warn('training-like missions on board but no progress (mode filter?)');
    } else {
      warn('no training/SR3-like mission on current board window');
    }
  }

  // ── Case F: FreeToPlay ignored ──────────────────────────────────────────
  log('\n--- Case F: FreeToPlay settle (missions ignored) ---');
  boardRes = await getBoard(token);
  board = boardRes.data?.daily != null ? boardRes.data : boardRes.data?.data;
  const mapBeforeF = boardMap(board);
  const snapshotF = JSON.stringify(
    [...mapBeforeF.values()].map((m) => ({
      id: m.missionId,
      count: m.count,
      status: m.status,
    })),
  );

  const caseF = await createAndSettle(token, byId, {
    name: 'ftp-ignored',
    modeIdentity: 'FreeToPlay',
    roomType: 0,
    settle: {
      position: 1,
      finish_time: 120,
      dnf_reason: 0,
      drift_score: 99999,
      peak_drift_speed: 200,
      highest_single_drift_score: 999,
    },
  });
  if (caseF) {
    assert(
      !caseF.popup || caseF.popup.length === 0,
      `FreeToPlay missionPopUp empty (got ${popupIds(caseF.popup)})`,
    );
    boardRes = await getBoard(token);
    board = boardRes.data?.daily != null ? boardRes.data : boardRes.data?.data;
    const mapAfterF = boardMap(board);
    const snapshotAfter = JSON.stringify(
      [...mapAfterF.values()].map((m) => ({
        id: m.missionId,
        count: m.count,
        status: m.status,
      })),
    );
    assert(
      snapshotF === snapshotAfter,
      'FreeToPlay did not change mission board counts/status',
    );
    report.steps.push({ step: 'ftp', popup: caseF.popup, ms: caseF.ms });
  }

  // ── Drift points SR2 if present ─────────────────────────────────────────
  log('\n--- Case G: Drift points settle (SR2) ---');
  boardRes = await getBoard(token);
  board = boardRes.data?.daily != null ? boardRes.data : boardRes.data?.data;
  const mapBeforeG = boardMap(board);
  const dpMissions = [...mapBeforeG.values()].filter(
    (m) =>
      m.status === 'ACTIVE' &&
      /(drift point|dp\b|15,?000|1000)/i.test(String(m.missionText)),
  );

  if (!dpMissions.length) {
    warn('no DP mission ACTIVE on board — skip SR2');
  } else {
    const caseG = await createAndSettle(token, byId, {
      name: 'dd-dp',
      modeIdentity: 'DriftDual',
      settle: {
        position: 2,
        finish_time: 60,
        dnf_reason: 0,
        drift_score: 5000,
        peak_drift_speed: 80,
        highest_single_drift_score: 1000,
      },
    });
    boardRes = await getBoard(token);
    board = boardRes.data?.daily != null ? boardRes.data : boardRes.data?.data;
    const mapAfterG = boardMap(board);
    let any = false;
    for (const m of dpMissions) {
      const after = mapAfterG.get(m.missionId);
      if (
        after &&
        (after.count > m.count ||
          after.status !== 'ACTIVE' ||
          popupIds(caseG?.popup).includes(m.missionId))
      ) {
        any = true;
        assert(
          true,
          `SR2 mission ${m.missionId} ${m.count}→${after.count} status=${after.status}`,
        );
      }
    }
    assert(any, 'at least one DP mission progressed');
    report.steps.push({ step: 'dd_dp', popup: caseG?.popup, ms: caseG?.ms });
  }

  // Final board dump
  boardRes = await getBoard(token);
  board = boardRes.data?.daily != null ? boardRes.data : boardRes.data?.data;
  report.finalBoard = board;
  report.endedAt = new Date().toISOString();
  report.summary.playerId = playerId;

  const outFile = path.join(OUT_DIR, `${RUN}.json`);
  fs.writeFileSync(outFile, JSON.stringify(report, null, 2));

  log('\n========== SUMMARY ==========');
  log(`PASS ${report.summary.pass}  FAIL ${report.summary.fail}  WARN ${report.summary.warn}`);
  log(`report: ${outFile}`);
  if (report.summary.fail) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
