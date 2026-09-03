/**
 * Multi-user plate auction simulation (local).
 * Default: 10 guest bidders, escalating + re-bid chaos, then force-close via cron.
 *
 * Usage:
 *   node --env-file=.env scripts/demo-plate-auction-multi-sim.js
 *
 * Env overrides:
 *   API_BASE_URL, USER_COUNT (default 10), STARTING_RG (default 10000),
 *   PLATE_ASSET_ID (default 0), SEASON_ID (default 1),
 *   MIN_BID / BID_INCREMENT / RESERVE (demo-friendly defaults: 100/50/1000),
 *   SKIP_SETUP=1 to reuse AUCTION_ID without Mongo create
 */
const { MongoClient, ObjectId } = require('mongodb');

const BASE = process.env.API_BASE_URL || 'http://localhost:5000';
const USER_COUNT = Number(process.env.USER_COUNT || 10);
const STARTING_RG = Number(process.env.STARTING_RG || 10_000);
const PLATE_ASSET_ID = Number(process.env.PLATE_ASSET_ID || 0);
const SEASON_ID = Number(process.env.SEASON_ID || 1);
const MIN_BID = Number(process.env.MIN_BID || 100);
const BID_INCREMENT = Number(process.env.BID_INCREMENT || 50);
const RESERVE = Number(process.env.RESERVE || 1000);
const SKIP_SETUP = process.env.SKIP_SETUP === '1';
const FORCE_CLOSE = process.env.FORCE_CLOSE !== '0';
const POLL_SECONDS = Number(process.env.POLL_SECONDS || 90);

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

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

function decodeJwtPayload(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length < 2) return null;
  try {
    const json = Buffer.from(parts[1], 'base64url').toString('utf8');
    return JSON.parse(json);
  } catch {
    try {
      const json = Buffer.from(parts[1], 'base64').toString('utf8');
      return JSON.parse(json);
    } catch {
      return null;
    }
  }
}

function pickUser(loginJson, token) {
  const d = loginJson?.data ?? loginJson;
  const jwt = decodeJwtPayload(token);
  return {
    mongoId: String(jwt?.user_id || d?.userId || d?.user_id || d?._id || ''),
    playerId: d?.id || d?.playerId,
    firstName: d?.first_name || d?.firstName,
    totalRc: d?.totalRc,
    totalRg: d?.totalRg,
  };
}

function buildClients(n) {
  return Array.from({ length: n }, (_, i) => {
    const idx = i + 1;
    return {
      label: `testClient${idx}`,
      auth_id: `testClient${idx}`,
    };
  });
}

/**
 * Escalating wave + a few re-bids so escrow/refund gets exercise across many users.
 * Final bid clears reserve; last bidder wins.
 */
function buildBidPlan(sessions, { minBid, bidIncrement, reserve }) {
  const plan = [];
  let amount = minBid;

  // Wave 1: each user bids once, climbing by increment
  for (const session of sessions) {
    plan.push({ session, amount });
    amount += bidIncrement;
  }

  // Wave 2: first half re-bids higher (outbid churn)
  const half = Math.ceil(sessions.length / 2);
  for (let i = 0; i < half; i++) {
    plan.push({ session: sessions[i], amount });
    amount += bidIncrement;
  }

  // Final: last user wins at/above reserve
  const winner = sessions[sessions.length - 1];
  const finalAmount = Math.max(amount, reserve);
  plan.push({ session: winner, amount: finalAmount, isFinal: true });

  return plan;
}

async function mongoSetup(userIds) {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI missing (use node --env-file=.env ...)');

  const client = new MongoClient(uri);
  await client.connect();
  const db = client.db();

  // Leave any active lease in place — close→grantLease will revoke prior holder.
  const activeLease = await db.collection('plate_lease_registry').findOne({
    plateAssetId: PLATE_ASSET_ID,
    isActive: true,
  });

  // Fund wallets
  const objectIds = userIds.map((id) => new ObjectId(id));
  const fundRes = await db.collection('users').updateMany(
    { _id: { $in: objectIds } },
    { $set: { totalRg: STARTING_RG, updatedAt: new Date() } },
  );

  // Create live auction (demo-friendly economics)
  const now = new Date();
  const endsAt = new Date(now.getTime() + 2 * 60 * 60 * 1000); // 2h window
  const insert = await db.collection('plate_auctions').insertOne({
    plateAssetId: PLATE_ASSET_ID,
    seasonId: SEASON_ID,
    status: 'live',
    startsAt: now,
    endsAt,
    currency: 'RG',
    minBid: MIN_BID,
    bidIncrement: BID_INCREMENT,
    reservePrice: RESERVE,
    antiSnipeExtensionMs: 2 * 60 * 1000,
    currentHighestBid: 0,
    currentHighestBidderId: null,
    currentLeadingBidId: null,
    bidCount: 0,
    winnerUserId: null,
    finalPrice: null,
    reserveMet: false,
    closeReason: null,
    createdAt: now,
    updatedAt: now,
  });

  await client.close();
  return {
    auctionId: String(insert.insertedId),
    priorLeaseHolder: activeLease?.holderUserId
      ? String(activeLease.holderUserId)
      : null,
    usersFunded: fundRes.modifiedCount,
    endsAt: endsAt.toISOString(),
  };
}

async function expireAuction(auctionId) {
  const uri = process.env.MONGODB_URI;
  const client = new MongoClient(uri);
  await client.connect();
  const db = client.db();
  const past = new Date(Date.now() - 60_000);
  const result = await db.collection('plate_auctions').updateOne(
    { _id: new ObjectId(auctionId), status: 'live' },
    { $set: { endsAt: past, updatedAt: new Date() } },
  );
  await client.close();
  return { modifiedCount: result.modifiedCount, endsAt: past.toISOString() };
}

async function dumpMongo(auctionId) {
  const uri = process.env.MONGODB_URI;
  const client = new MongoClient(uri);
  await client.connect();
  const db = client.db();
  const auctionDoc = await db
    .collection('plate_auctions')
    .findOne({ _id: new ObjectId(auctionId) });
  const bids = await db
    .collection('plate_bids')
    .find({ auctionId: new ObjectId(auctionId) })
    .sort({ amount: 1 })
    .toArray();
  const lease = await db.collection('plate_lease_registry').findOne({
    plateAssetId: PLATE_ASSET_ID,
    isActive: true,
  });
  await client.close();
  return {
    auction: {
      status: auctionDoc?.status,
      winnerUserId: auctionDoc?.winnerUserId
        ? String(auctionDoc.winnerUserId)
        : null,
      finalPrice: auctionDoc?.finalPrice,
      reserveMet: auctionDoc?.reserveMet,
      closeReason: auctionDoc?.closeReason,
      bidCount: auctionDoc?.bidCount,
      currentHighestBid: auctionDoc?.currentHighestBid,
      currentHighestBidderId: auctionDoc?.currentHighestBidderId
        ? String(auctionDoc.currentHighestBidderId)
        : null,
    },
    bids: bids.map((b) => ({
      id: String(b._id),
      userId: String(b.userId),
      amount: b.amount,
      status: b.status,
    })),
    lease: lease
      ? {
          plateAssetId: lease.plateAssetId,
          holderUserId: String(lease.holderUserId),
          seasonId: lease.seasonId,
          source: lease.source,
          expiresAt: lease.expiresAt,
        }
      : null,
  };
}

async function main() {
  const clients = buildClients(USER_COUNT);
  const report = {
    base: BASE,
    userCount: USER_COUNT,
    economics: { MIN_BID, BID_INCREMENT, RESERVE, STARTING_RG },
    setup: null,
    auctionId: process.env.AUCTION_ID || null,
    logins: [],
    bids: [],
    walletsAfterBids: [],
    walletsAfterClose: [],
    close: null,
    final: null,
    errors: [],
  };

  console.log(`=== MULTI-SIM: ${USER_COUNT} users @ ${BASE} ===`);

  // 1) Guest logins
  const sessions = [];
  for (const c of clients) {
    const login = await req('POST', '/auth/login/guest', {
      body: { auth_id: c.auth_id, primaryPlatform: 0 },
    });
    if (!login.ok) {
      report.errors.push({ step: 'login', client: c.label, ...login });
      console.error('LOGIN FAIL', c.label, login.status, login.json);
      continue;
    }
    const token = pickToken(login.json);
    const user = pickUser(login.json, token);
    sessions.push({ ...c, token, user });
    report.logins.push({
      label: c.label,
      mongoId: user.mongoId,
      totalRg: user.totalRg,
      hasToken: Boolean(token),
    });
    console.log(`login OK ${c.label} id=${user.mongoId} RG=${user.totalRg}`);
  }

  if (sessions.length < 2) {
    console.error('Need at least 2 sessions');
    console.log(JSON.stringify(report, null, 2));
    process.exit(1);
  }

  // 2) Mongo setup: fund + create auction (unless reusing)
  let auctionId = report.auctionId;
  if (!SKIP_SETUP) {
    const userIds = sessions.map((s) => s.user.mongoId).filter(Boolean);
    report.setup = await mongoSetup(userIds);
    auctionId = report.setup.auctionId;
    report.auctionId = auctionId;
    console.log(
      `setup: auction=${auctionId} funded=${report.setup.usersFunded} priorLease=${report.setup.priorLeaseHolder}`,
    );

    // Refresh wallets after funding
    for (const s of sessions) {
      const w = await req('GET', '/wallet', { token: s.token });
      const data = w.json?.data ?? w.json;
      s.user.totalRg = data?.totalRg ?? s.user.totalRg;
    }
  }

  if (!auctionId) {
    console.error('No auctionId — set AUCTION_ID or allow setup');
    process.exit(1);
  }

  // 3) Preflight auction GET
  const auctionRes = await req('GET', `/plate-auction/${auctionId}`, {
    token: sessions[0].token,
  });
  if (!auctionRes.ok) {
    report.errors.push({ step: 'auction_get', ...auctionRes });
    console.error('AUCTION GET FAIL', auctionRes);
    console.log(JSON.stringify(report, null, 2));
    process.exit(1);
  }
  const auction = auctionRes.json?.data ?? auctionRes.json;
  console.log(
    `auction status=${auction.status} plate=${auction.plateAssetId} min=${auction.minBid} inc=${auction.bidIncrement} reserve=${auction.reservePrice}`,
  );
  if (auction.status !== 'live') {
    report.errors.push({ step: 'preflight', message: `status=${auction.status}` });
    console.log(JSON.stringify(report, null, 2));
    process.exit(2);
  }

  const minBid = Number(auction.minBid) || MIN_BID;
  const bidIncrement = Number(auction.bidIncrement) || BID_INCREMENT;
  const reserve = Number(auction.reservePrice) || RESERVE;
  const bidPlan = buildBidPlan(sessions, { minBid, bidIncrement, reserve });

  // 4) Place bids sequentially (realistic outbid chain)
  console.log(`=== BIDS (${bidPlan.length} steps) ===`);
  for (const step of bidPlan) {
    const idem = `multi-${auctionId}-${step.session.label}-${step.amount}-${Date.now()}`;
    const bidRes = await req('POST', `/plate-auction/${auctionId}/bids`, {
      token: step.session.token,
      body: { amount: step.amount, idempotencyKey: idem },
    });
    const row = {
      label: step.session.label,
      mongoId: step.session.user.mongoId,
      amount: step.amount,
      isFinal: Boolean(step.isFinal),
      httpStatus: bidRes.status,
      ok: bidRes.ok,
      response: bidRes.json?.data ?? bidRes.json,
    };
    report.bids.push(row);
    console.log(
      `${step.session.label} bid ${step.amount} => ${bidRes.status}${step.isFinal ? ' [FINAL]' : ''}`,
    );
    if (!bidRes.ok) {
      report.errors.push({ step: 'bid', ...row });
    }
    await sleep(80);
  }

  // Mid wallets
  for (const s of sessions) {
    const w = await req('GET', '/wallet', { token: s.token });
    report.walletsAfterBids.push({
      label: s.label,
      mongoId: s.user.mongoId,
      wallet: w.json?.data ?? w.json,
    });
  }

  const mid = await req('GET', `/plate-auction/${auctionId}`, {
    token: sessions[0].token,
  });
  report.afterBids = mid.json?.data ?? mid.json;
  console.log(
    `after bids: highest=${report.afterBids?.currentHighestBid} bidder=${report.afterBids?.currentHighestBidderId} count=${report.afterBids?.bidCount}`,
  );

  // 5) Force close + poll cron
  if (FORCE_CLOSE) {
    report.close = { expire: await expireAuction(auctionId) };
    console.log('expired endsAt -> past; waiting for minute cron...');

    let closed = null;
    const deadline = Date.now() + POLL_SECONDS * 1000;
    let i = 0;
    while (Date.now() < deadline) {
      const a = await req('GET', `/plate-auction/${auctionId}`, {
        token: sessions[0].token,
      });
      const data = a.json?.data ?? a.json;
      console.log(
        `[poll ${i}] status=${data?.status} winner=${data?.winnerUserId} final=${data?.finalPrice} reserveMet=${data?.reserveMet}`,
      );
      if (data?.status === 'closed') {
        closed = data;
        break;
      }
      i++;
      await sleep(5000);
    }
    report.close.auctionApi = closed;
  }

  // 6) Final wallets + mongo dump
  for (const s of sessions) {
    const w = await req('GET', '/wallet', { token: s.token });
    report.walletsAfterClose.push({
      label: s.label,
      mongoId: s.user.mongoId,
      wallet: w.json?.data ?? w.json,
    });
  }
  report.final = await dumpMongo(auctionId);

  // Verdict helpers
  const winnerId = report.final?.auction?.winnerUserId;
  const winnerSession = sessions.find((s) => s.user.mongoId === winnerId);
  const finalPrice = report.final?.auction?.finalPrice;
  const losersOk = report.walletsAfterClose
    .filter((w) => w.mongoId !== winnerId)
    .every((w) => Number(w.wallet?.totalRg) === STARTING_RG);
  const winnerOk =
    winnerSession &&
    Number(
      report.walletsAfterClose.find((w) => w.mongoId === winnerId)?.wallet
        ?.totalRg,
    ) ===
      STARTING_RG - Number(finalPrice);

  report.verdict = {
    closed: report.final?.auction?.status === 'closed',
    reserveMet: report.final?.auction?.reserveMet === true,
    winnerLabel: winnerSession?.label ?? null,
    winnerUserId: winnerId,
    finalPrice,
    leaseHolder: report.final?.lease?.holderUserId ?? null,
    leaseMatchesWinner:
      report.final?.lease?.holderUserId === winnerId &&
      report.final?.lease?.plateAssetId === PLATE_ASSET_ID,
    losersRefundedToStartingRg: losersOk,
    winnerDebitedFinalPrice: winnerOk,
    bidStepsOk: report.bids.every((b) => b.ok),
    bidCountMongo: report.final?.auction?.bidCount,
    uniqueBidders: new Set(report.bids.filter((b) => b.ok).map((b) => b.label))
      .size,
  };

  console.log('=== VERDICT ===');
  console.log(JSON.stringify(report.verdict, null, 2));
  console.log(JSON.stringify(report, null, 2));

  const pass =
    report.verdict.closed &&
    report.verdict.reserveMet &&
    report.verdict.leaseMatchesWinner &&
    report.verdict.losersRefundedToStartingRg &&
    report.verdict.winnerDebitedFinalPrice &&
    report.verdict.bidStepsOk;

  process.exit(pass ? 0 : 3);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
