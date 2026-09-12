/**
 * Production multi-sample latency for Unity APIs (testClient1).
 * Login / health / gamemode / score-config are setup-only (not reported).
 * Deletes the guest after the run.
 */
const BASE = (
  process.env.API_BASE_URL || "http://64.227.171.181:5000"
).replace(/\/$/, "");
const AUTH_ID = "testClient1";
const GET_ROUNDS = 5;
const GET_CONCURRENCY = 3;
const WRITE_SAMPLES = 5;

async function timed(method, path, { token, body } = {}) {
  const headers = { Accept: "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const t0 = performance.now();
  let status = 0;
  let json = null;
  let err = "";
  try {
    const res = await fetch(BASE + path, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    status = res.status;
    const text = await res.text();
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = { _raw: text.slice(0, 200) };
    }
  } catch (e) {
    err = e.message;
  }
  return {
    method,
    path,
    status,
    ms: Math.round(performance.now() - t0),
    json,
    err,
  };
}

function stats(samples) {
  const ms = samples.map((s) => s.ms).sort((a, b) => a - b);
  const sum = ms.reduce((a, b) => a + b, 0);
  const mid = Math.floor(ms.length / 2);
  const p50 =
    ms.length % 2 ? ms[mid] : Math.round((ms[mid - 1] + ms[mid]) / 2);
  const statuses = [...new Set(samples.map((s) => s.status))];
  const errors = samples.filter((s) => s.err || s.status >= 400);
  return {
    n: ms.length,
    avg: Math.round(sum / ms.length),
    min: ms[0],
    max: ms[ms.length - 1],
    p50,
    statuses,
    failN: errors.length,
    failSample: errors[0]
      ? {
          status: errors[0].status,
          err: errors[0].err,
          msg: errors[0].json?.message ?? errors[0].json?.error,
        }
      : null,
  };
}

async function mapPool(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  async function worker() {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx], idx);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

async function sampleGet(method, path, token) {
  const jobs = Array.from({ length: GET_ROUNDS * GET_CONCURRENCY }, () => ({
    method,
    path,
  }));
  return mapPool(jobs, GET_CONCURRENCY, (j) => timed(j.method, j.path, { token }));
}

async function sampleWrite(method, path, token, body) {
  const rows = [];
  for (let i = 0; i < WRITE_SAMPLES; i++) {
    rows.push(await timed(method, path, { token, body }));
  }
  return rows;
}

function pad(s, n) {
  return String(s).padEnd(n);
}

const login = await timed("POST", "/auth/login/guest", {
  body: { auth_id: AUTH_ID, primaryPlatform: 0 },
});
if (login.status !== 200 || !login.json?.access_token) {
  console.error("Login failed", login.status, login.json);
  process.exit(1);
}

let token = login.json.access_token;
let refresh = login.json.refresh_token;
const playerId = login.json.data?.id;
const jwt = JSON.parse(
  Buffer.from(token.split(".")[1], "base64url").toString("utf8"),
);
console.log(
  `Logged in ${AUTH_ID} playerId=${playerId} mongo=${jwt.user_id} (login ${login.ms}ms, not in averages)`,
);

const gm = await timed("GET", "/gamemode/findall?limit=20&page=0", { token });
const modeId = gm.json?.data?.[0]?.id;
const gd = await timed("GET", "/game-data/findall?limit=1&page=0", { token });
const gameDataId = gd.json?.data?.[0]?._id;
const settings = await timed("GET", "/game-setting/user", { token });
const settingId = settings.json?.data?.id || settings.json?.data?._id;
const levels = await timed("GET", "/playerlevel/findall", { token });
const levelId = (levels.json?.data || [])[0]?._id || (levels.json?.data || [])[0]?.id;

const rows = [];

async function addGet(name, path) {
  const samples = await sampleGet("GET", path, token);
  rows.push({ name, method: "GET", path, ...stats(samples) });
}

async function addWrite(name, method, path, body) {
  const samples = await sampleWrite(method, path, token, body);
  rows.push({ name, method, path, ...stats(samples) });
}

await addGet("GET /greet", "/greet?lang=en");

{
  const refreshSamples = [];
  let currentRefresh = refresh;
  for (let i = 0; i < WRITE_SAMPLES; i++) {
    const r = await timed("GET", "/auth/refresh", { token: currentRefresh });
    refreshSamples.push(r);
    if (r.json?.access_token) {
      token = r.json.access_token;
      currentRefresh = r.json.refresh_token;
      refresh = currentRefresh;
    }
  }
  rows.push({
    name: "GET /auth/refresh",
    method: "GET",
    path: "/auth/refresh",
    ...stats(refreshSamples),
  });
}

await addGet("GET /user/find", "/user/find");
await addGet("GET /user/search", "/user/search?text=a&limit=5&page=1");
await addWrite("PATCH /user/update", "PATCH", "/user/update", {
  tutorialProgress: 1,
});

if (playerId) {
  await addGet(
    "GET /inventory/profile/:playerId",
    `/inventory/profile/${playerId}`,
  );
}
await addGet("GET /inventory/user", "/inventory/user");
await addWrite("PATCH /inventory/user/update", "PATCH", "/inventory/user/update", {});

await addGet("GET /store/list", "/store/list?assetType=car_skin");
await addGet("GET /game-data/findall", "/game-data/findall?limit=5&page=0");
if (gameDataId) {
  await addGet("GET /game-data/find/:id", `/game-data/find/${gameDataId}`);
  await addGet("GET /asset-data/find/:id", `/asset-data/find/${gameDataId}`);
}

await addGet("GET /game-setting/user", "/game-setting/user");
if (settingId) {
  await addWrite(
    "PATCH /game-setting/update/:id",
    "PATCH",
    `/game-setting/update/${settingId}`,
    { controls: { sensitivity: 75 } },
  );
}

await addGet("GET /playerlevel/findall", "/playerlevel/findall");
if (levelId && /^[a-f0-9]{24}$/i.test(String(levelId))) {
  await addGet("GET /playerlevel/find/:id", `/playerlevel/find/${levelId}`);
}

if (modeId) {
  await addGet("GET /challenge/by-mode/:id", `/challenge/by-mode/${modeId}`);
  await addGet(
    "GET /leaderboard/table",
    `/leaderboard/table?gameMode=${modeId}&period=1&global=true`,
  );
} else {
  console.warn("skip GET /leaderboard/table — no modeId");
}
await addGet("GET /recent-player/list", "/recent-player/list");
await addGet("GET /achievement-progress/user", "/achievement-progress/user");
await addGet("GET /feedback-question/findall", "/feedback-question/findall");
await addGet("GET /reward/daily-reward", "/reward/daily-reward");
await addGet("GET /reward/reward-progress", "/reward/reward-progress");
await addGet("GET /level-progress/user/popup", "/level-progress/user/popup");
await addGet(
  "GET /match-player-data/user",
  "/match-player-data/user?room_type=0&game_mode=0",
);
await addGet(
  "GET /match-player-data/user-stats",
  "/match-player-data/user-stats?game_mode=0&season=0",
);
await addGet("GET /friend-req/friends/status", "/friend-req/friends/status");
await addGet(
  "GET /friend-req/friend/requests sent",
  "/friend-req/friend/requests?type=sent",
);
await addGet(
  "GET /friend-req/friend/requests received",
  "/friend-req/friend/requests?type=received",
);

const roomId = `avg-bench-${Date.now()}`;
const created = await timed("POST", "/match-history/create", {
  token,
  body: {
    room_id: roomId,
    game_mode: modeId,
    started_at: new Date().toISOString(),
    room_type: 0,
  },
});
rows.push({
  name: "POST /match-history/create",
  method: "POST",
  path: "/match-history/create",
  ...stats([created]),
});
const matchId = created.json?.match_id;
if (matchId) {
  await addGet("GET /match-history/find/:id", `/match-history/find/${matchId}`);
  await addGet("GET /match-history/room/:id", `/match-history/room/${roomId}`);
  await addWrite(
    "PATCH /match-history/update/:id",
    "PATCH",
    `/match-history/update/${matchId}`,
    { status: 1, ended_at: new Date().toISOString() },
  );
}

await addWrite("POST /game-open/create", "POST", "/game-open/create", {
  user_id: jwt.user_id,
  lastOpenedAt: new Date().toISOString(),
});
await addWrite("POST /feedback/create", "POST", "/feedback/create", {
  rating: 5,
  description: "avg-timing",
});

console.log("\nProduction averages @", BASE);
console.log(
  `GET samples=${GET_ROUNDS * GET_CONCURRENCY} (${GET_ROUNDS} rounds x ${GET_CONCURRENCY} parallel)`,
);
console.log(`WRITE samples=${WRITE_SAMPLES} sequential`);
console.log(
  `${pad("API", 46)} ${pad("n", 4)} ${pad("avg", 6)} ${pad("p50", 6)} ${pad("min", 6)} ${pad("max", 6)} ${pad("status", 12)} fail`,
);
console.log("-".repeat(108));
for (const r of rows.sort((a, b) => b.avg - a.avg)) {
  const fail = r.failN
    ? `${r.failN} ${JSON.stringify(r.failSample)}`
    : "0";
  console.log(
    `${pad(r.name, 46)} ${pad(r.n, 4)} ${pad(r.avg, 6)} ${pad(r.p50, 6)} ${pad(r.min, 6)} ${pad(r.max, 6)} ${pad(r.statuses.join("/"), 12)} ${fail}`,
  );
}

const del = await timed("DELETE", "/user/delete/me", { token });
console.log(
  `\nDELETE /user/delete/me → ${del.status} ${del.ms}ms`,
  del.json?.message || del.json?.error || "",
);
if (del.status !== 200) {
  console.error("Delete failed", del.json);
  process.exit(1);
}
