/**
 * One-off demo plate auction simulation (local).
 * Run: node scripts/demo-plate-auction-sim.js
 */
const BASE = process.env.API_BASE_URL || 'http://localhost:5000';
const AUCTION_ID = '6a99339000111c21274bd75e';
const CLIENTS = [
  { label: 'testClient1', auth_id: 'testClient1', playerIdHint: '5654613285' },
  { label: 'testClient2', auth_id: 'testClient2', playerIdHint: '3761975186' },
  { label: 'testClient3', auth_id: 'testClient3', playerIdHint: '7767599808' },
];

async function req(method, path, { token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  return { status: res.status, ok: res.ok, json };
}

function pickToken(loginJson) {
  return (
    loginJson?.data?.access_token ||
    loginJson?.access_token ||
    loginJson?.data?.token ||
    null
  );
}

function pickUser(loginJson) {
  const d = loginJson?.data ?? loginJson;
  return {
    mongoId: d?.userId || d?.user_id || d?.id || d?._id,
    playerId: d?.playerId || d?.id,
    firstName: d?.first_name || d?.firstName,
    totalRc: d?.totalRc,
    totalRg: d?.totalRg,
  };
}

async function main() {
  const report = {
    base: BASE,
    auctionId: AUCTION_ID,
    preflight: {},
    logins: [],
    bids: [],
    close: null,
    finalAuction: null,
    walletsAfter: [],
    errors: [],
  };

  console.log('=== PREFLIGHT: guest logins ===');
  const sessions = [];
  for (const c of CLIENTS) {
    const login = await req('POST', '/auth/login/guest', {
      body: { auth_id: c.auth_id, primaryPlatform: 0 },
    });
    if (!login.ok) {
      report.errors.push({ step: 'login', client: c.label, ...login });
      console.error('LOGIN FAIL', c.label, login.status, login.json);
      continue;
    }
    const token = pickToken(login.json);
    const user = pickUser(login.json);
    const session = { ...c, token, user, loginStatus: login.status };
    sessions.push(session);
    report.logins.push({
      label: c.label,
      auth_id: c.auth_id,
      playerIdHint: c.playerIdHint,
      mongoOrPlayerId: user.mongoId,
      firstName: user.firstName,
      totalRc: user.totalRc,
      totalRg: user.totalRg,
      hasToken: Boolean(token),
    });
    console.log(
      `OK ${c.label} token=${Boolean(token)} id=${user.mongoId} RG=${user.totalRg} RC=${user.totalRc}`,
    );
  }

  if (sessions.length < 2) {
    report.errors.push({ step: 'preflight', message: 'Need at least 2 logged-in users' });
    console.log(JSON.stringify(report, null, 2));
    process.exit(1);
  }

  const token0 = sessions[0].token;
  console.log('=== PREFLIGHT: auction GET ===');
  const auctionRes = await req('GET', `/plate-auction/${AUCTION_ID}`, {
    token: token0,
  });
  report.preflight.auction = { status: auctionRes.status, data: auctionRes.json };
  if (!auctionRes.ok) {
    report.errors.push({ step: 'auction_get', ...auctionRes });
    console.error('AUCTION FAIL', auctionRes);
    console.log(JSON.stringify(report, null, 2));
    process.exit(1);
  }
  const auction = auctionRes.json?.data ?? auctionRes.json;
  console.log(
    `auction status=${auction.status} plate=${auction.plateAssetId} season=${auction.seasonId} min=${auction.minBid} inc=${auction.bidIncrement} reserve=${auction.reservePrice} highest=${auction.currentHighestBid} endsAt=${auction.endsAt}`,
  );

  const blockers = [];
  if (auction.status !== 'live') blockers.push(`status is ${auction.status}, need live`);
  if (Number(auction.plateAssetId) !== 0) blockers.push(`plateAssetId=${auction.plateAssetId}, need 0`);
  if (Number(auction.seasonId) !== 1) blockers.push(`seasonId=${auction.seasonId}, need 1`);
  if (new Date(auction.endsAt) <= new Date()) blockers.push('endsAt already past');
  for (const s of sessions) {
    if ((s.user.totalRg ?? 0) < (auction.reservePrice ?? 5000)) {
      // warn only — may still bid lower first
    }
    if ((s.user.totalRg ?? 0) < (auction.minBid ?? 1000)) {
      blockers.push(`${s.label} RG=${s.user.totalRg} < minBid ${auction.minBid}`);
    }
  }
  report.preflight.blockers = blockers;
  if (blockers.length) {
    console.error('BLOCKERS', blockers);
    console.log(JSON.stringify(report, null, 2));
    process.exit(2);
  }

  // Bid plan: clear reserve with client3 as winner
  const minBid = Number(auction.minBid) || 1000;
  const inc = Number(auction.bidIncrement) || 100;
  const reserve = Number(auction.reservePrice) || 5000;
  const bidPlan = [
    { session: sessions[0], amount: minBid },
    { session: sessions[1], amount: minBid + inc },
    {
      session: sessions[2] || sessions[1],
      amount: Math.max(reserve, minBid + 2 * inc),
    },
  ];

  console.log('=== BIDS ===');
  for (const step of bidPlan) {
    const idem = `demo-${AUCTION_ID}-${step.session.label}-${step.amount}-${Date.now()}`;
    const bidRes = await req('POST', `/plate-auction/${AUCTION_ID}/bids`, {
      token: step.session.token,
      body: { amount: step.amount, idempotencyKey: idem },
    });
    const row = {
      label: step.session.label,
      auth_id: step.session.auth_id,
      amount: step.amount,
      httpStatus: bidRes.status,
      ok: bidRes.ok,
      response: bidRes.json,
    };
    report.bids.push(row);
    console.log(
      `${step.session.label} bid ${step.amount} => ${bidRes.status}`,
      JSON.stringify(bidRes.json),
    );
    if (!bidRes.ok) {
      report.errors.push({ step: 'bid', ...row });
    }
  }

  // Wallets after bids
  for (const s of sessions) {
    const w = await req('GET', '/wallet', { token: s.token });
    report.walletsAfter.push({
      label: s.label,
      status: w.status,
      data: w.json?.data ?? w.json,
    });
  }

  // Auction mid-state
  const mid = await req('GET', `/plate-auction/${AUCTION_ID}`, { token: token0 });
  report.preflight.afterBids = mid.json?.data ?? mid.json;

  // Signal force-close needed (handled by companion Nest script)
  report.readyForForceClose = true;
  console.log(JSON.stringify(report, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
