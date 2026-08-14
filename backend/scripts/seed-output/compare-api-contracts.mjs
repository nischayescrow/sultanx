const PROD = 'http://64.227.171.181:5000';
const LOCAL = 'http://localhost:5000';
const fs = require('fs');

const authId = () =>
  'cmp-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);

async function parseBody(res) {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function guest(base) {
  const id = authId();
  const res = await fetch(base + '/auth/login/guest', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ auth_id: id }),
  });
  return { status: res.status, authId: id, body: await parseBody(res) };
}

async function get(base, path, token) {
  const res = await fetch(base + path, {
    headers: token ? { Authorization: 'Bearer ' + token } : {},
  });
  return { status: res.status, body: await parseBody(res) };
}

function pickToken(body) {
  return body?.access_token || body?.data?.access_token;
}

function pickUserId(body) {
  return (
    body?.data?.id ||
    body?.id ||
    body?.data?.user?.id ||
    body?.user?.id
  );
}

async function probe(base, label) {
  const out = { label, base };
  try {
    out.health = await get(base, '/health');
    const login = await guest(base);
    out.guestLoginStatus = login.status;
    out.guestLoginTopKeys = Object.keys(login.body || {});
    out.guestLoginDataKeys = Object.keys(login.body?.data || {});
    const token = pickToken(login.body);
    const userId = pickUserId(login.body);
    out.loginId = userId;
    out.loginIdLooksMongo = /^[a-f0-9]{24}$/i.test(String(userId || ''));
    out.loginIdLooksPlayerId = /^\d{10}$/.test(String(userId || ''));
    out.hasAccessToken = Boolean(token);

    if (token) {
      out.userFind = await get(base, '/user/find/' + (userId || 'x'), token);
      out.userMeCandidates = {
        findSlashId: out.userFind.status,
        findMe: (await get(base, '/user/find/me', token)).status,
      };
      out.userFindId = out.userFind.body?.data?.id;
      out.userFindIdLooksPlayerId = /^\d{10}$/.test(
        String(out.userFindId || ''),
      );

      out.friends = await get(base, '/friend-req/friends/status', token);
      out.friendsStatus = out.friends.status;
      out.friendsFirstId = out.friends.body?.data?.[0]?.id;

      out.leaderboard = await get(
        base,
        '/leaderboard/table?period=all&limit=3&page=1',
        token,
      );
      out.leaderboardStatus = out.leaderboard.status;
      const rows =
        out.leaderboard.body?.data?.data ||
        out.leaderboard.body?.data ||
        [];
      const lb = Array.isArray(rows) ? rows[0] : null;
      out.leaderboardUserId = lb?.user_id;
      out.leaderboardUserIdLooksPlayerId = /^\d{10}$/.test(
        String(lb?.user_id || ''),
      );
      out.leaderboardUserIdLooksMongo = /^[a-f0-9]{24}$/i.test(
        String(lb?.user_id || ''),
      );

      out.gameSettingByPlayerPath = await get(
        base,
        '/game-setting/user/' + (userId || 'me'),
        token,
      );
      out.gameSettingByUserPath = await get(
        base,
        '/game-setting/user',
        token,
      );
      out.gameSettingKeys = Object.keys(
        out.gameSettingByPlayerPath.body?.data ||
          out.gameSettingByUserPath.body?.data ||
          {},
      );

      out.search = await get(
        base,
        '/user/search?text=a&limit=3&page=1',
        token,
      );
      out.searchStatus = out.search.status;
      out.searchFirstId = out.search.body?.data?.[0]?.id;

      out.recent = await get(base, '/recent-player/list', token);
      out.recentStatus = out.recent.status;
      out.recentFirstId = out.recent.body?.data?.[0]?.id;

      out.achievements = await get(base, '/achievement', token);
      out.achievementProgress = await get(
        base,
        '/achievement-progress/user',
        token,
      );
      out.matchPlayerDataUser = await get(
        base,
        '/match-player-data/user?room_type=online&game_mode=drift_dual',
        token,
      );
      out.matchPlayerDataStats = await get(
        base,
        '/match-player-data/user-stats?game_mode=drift_dual&season=all',
        token,
      );
    }
  } catch (e) {
    out.error = String(e && e.stack ? e.stack : e);
  }
  return out;
}

(async () => {
  const [prod, local] = await Promise.all([
    probe(PROD, 'PROD'),
    probe(LOCAL, 'LOCAL'),
  ]);
  const report = {
    generatedAt: new Date().toISOString(),
    prod,
    local,
  };
  fs.mkdirSync('scripts/seed-output', { recursive: true });
  fs.writeFileSync(
    'scripts/seed-output/api-contract-compare.json',
    JSON.stringify(report, null, 2),
  );
  console.log(
    JSON.stringify(
      {
        prodSummary: {
          health: prod.health?.status,
          loginId: prod.loginId,
          mongo: prod.loginIdLooksMongo,
          player: prod.loginIdLooksPlayerId,
          userFindId: prod.userFindId,
          lbUserId: prod.leaderboardUserId,
          lbPlayer: prod.leaderboardUserIdLooksPlayerId,
          lbMongo: prod.leaderboardUserIdLooksMongo,
          gsKeys: prod.gameSettingKeys,
          friendsStatus: prod.friendsStatus,
          searchId: prod.searchFirstId,
          ach: prod.achievements?.status,
          achProg: prod.achievementProgress?.status,
          mpdUser: prod.matchPlayerDataUser?.status,
          mpdStats: prod.matchPlayerDataStats?.status,
          err: prod.error,
        },
        localSummary: {
          health: local.health?.status,
          loginId: local.loginId,
          mongo: local.loginIdLooksMongo,
          player: local.loginIdLooksPlayerId,
          userFindId: local.userFindId,
          lbUserId: local.leaderboardUserId,
          lbPlayer: local.leaderboardUserIdLooksPlayerId,
          lbMongo: local.leaderboardUserIdLooksMongo,
          gsKeys: local.gameSettingKeys,
          friendsStatus: local.friendsStatus,
          searchId: local.searchFirstId,
          ach: local.achievements?.status,
          achProg: local.achievementProgress?.status,
          mpdUser: local.matchPlayerDataUser?.status,
          mpdStats: local.matchPlayerDataStats?.status,
          err: local.error,
        },
      },
      null,
      2,
    ),
  );
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
