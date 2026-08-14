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
  return body?.data?.id || body?.id || body?.data?.user?.id;
}

async function probe(base, label) {
  const out = { label, base };
  try {
    out.health = await get(base, '/health');
    const login = await guest(base);
    out.guestLoginStatus = login.status;
    out.guestLoginBody = login.body;
    const token = pickToken(login.body);
    const userId = pickUserId(login.body);
    out.loginId = userId;
    out.loginIdLooksMongo = /^[a-f0-9]{24}$/i.test(String(userId || ''));
    out.loginIdLooksPlayerId = /^\d{10}$/.test(String(userId || ''));

    if (token) {
      out.routes = {
        userFindOld: await get(base, '/user/find/' + userId, token),
        userFindNew: await get(base, '/user/find', token),
        userUpdateOld: await fetch(base + '/user/update/' + userId, {
          method: 'PATCH',
          headers: {
            Authorization: 'Bearer ' + token,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ firstName: 'E2E' }),
        }).then(async (res) => ({
          status: res.status,
          body: await parseBody(res),
        })),
        userUpdateNew: await fetch(base + '/user/update', {
          method: 'PATCH',
          headers: {
            Authorization: 'Bearer ' + token,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ firstName: 'E2E' }),
        }).then(async (res) => ({
          status: res.status,
          body: await parseBody(res),
        })),
        gameSettingOld: await get(
          base,
          '/game-setting/user/' + userId,
          token,
        ),
        gameSettingNew: await get(base, '/game-setting/user', token),
        friends: await get(base, '/friend-req/friends/status', token),
        leaderboard: await get(
          base,
          '/leaderboard/table?period=all&limit=3&page=1',
          token,
        ),
        search: await get(
          base,
          '/user/search?text=a&limit=3&page=1',
          token,
        ),
        recent: await get(base, '/recent-player/list', token),
        achievement: await get(base, '/achievement', token),
        achievementProgress: await get(
          base,
          '/achievement-progress/user',
          token,
        ),
        matchPlayerDataUser: await get(
          base,
          '/match-player-data/user?room_type=online&game_mode=drift_dual',
          token,
        ),
        matchPlayerDataStats: await get(
          base,
          '/match-player-data/user-stats?game_mode=drift_dual&season=all',
          token,
        ),
        friendRemoveOld: await get(
          base,
          '/friend-req/friend/remove/' + userId,
          token,
        ),
      };

      const rows =
        out.routes.leaderboard.body?.data?.data ||
        out.routes.leaderboard.body?.data ||
        [];
      const lb = Array.isArray(rows) ? rows[0] : null;
      out.leaderboardUserId = lb?.user_id;
      out.leaderboardUserIdLooksPlayerId = /^\d{10}$/.test(
        String(lb?.user_id || ''),
      );
      out.leaderboardUserIdLooksMongo = /^[a-f0-9]{24}$/i.test(
        String(lb?.user_id || ''),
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
  fs.mkdirSync('scripts/seed-output', { recursive: true });
  fs.writeFileSync(
    'scripts/seed-output/api-contract-compare.json',
    JSON.stringify({ generatedAt: new Date().toISOString(), prod, local }, null, 2),
  );
  console.log(JSON.stringify({ prod, local }, null, 2));
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
