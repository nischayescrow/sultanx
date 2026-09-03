/**
 * Poll auction until closed (cron) then dump wallets + lease.
 */
const BASE = process.env.API_BASE_URL || 'http://localhost:5000';
const AUCTION_ID = '6a99339000111c21274bd75e';
const { MongoClient, ObjectId } = require('mongodb');

async function guestLogin(auth_id) {
  const res = await fetch(`${BASE}/auth/login/guest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ auth_id, primaryPlatform: 0 }),
  });
  const json = await res.json();
  return {
    ok: res.ok,
    token: json?.data?.access_token || json?.access_token,
    data: json?.data ?? json,
  };
}

async function getAuction(token) {
  const res = await fetch(`${BASE}/plate-auction/${AUCTION_ID}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const json = await res.json();
  return { status: res.status, data: json?.data ?? json };
}

async function getWallet(token) {
  const res = await fetch(`${BASE}/wallet`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const json = await res.json();
  return json?.data ?? json;
}

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  const login = await guestLogin('testClient3');
  if (!login.ok) throw new Error('login failed');

  let auction = null;
  for (let i = 0; i < 18; i++) {
    auction = await getAuction(login.token);
    console.log(
      `[poll ${i}] http=${auction.status} status=${auction.data?.status} winner=${auction.data?.winnerUserId} final=${auction.data?.finalPrice} reserveMet=${auction.data?.reserveMet}`,
    );
    if (auction.data?.status === 'closed') break;
    await sleep(5000);
  }

  const clients = ['testClient1', 'testClient2', 'testClient3'];
  const wallets = [];
  const meBids = [];
  for (const auth_id of clients) {
    const s = await guestLogin(auth_id);
    wallets.push({ auth_id, wallet: await getWallet(s.token), user: s.data });
    const bidsRes = await fetch(`${BASE}/plate-auction/me/bids`, {
      headers: { Authorization: `Bearer ${s.token}` },
    });
    const bidsJson = await bidsRes.json();
    meBids.push({ auth_id, bids: bidsJson?.data ?? bidsJson });
  }

  const uri = process.env.MONGODB_URI;
  const client = new MongoClient(uri);
  await client.connect();
  const db = client.db();
  const lease = await db.collection('plate_lease_registry').findOne({
    plateAssetId: 0,
    isActive: true,
  });
  const auctionDoc = await db
    .collection('plate_auctions')
    .findOne({ _id: new ObjectId(AUCTION_ID) });
  const bids = await db
    .collection('plate_bids')
    .find({ auctionId: new ObjectId(AUCTION_ID) })
    .sort({ amount: 1 })
    .toArray();
  await client.close();

  const report = {
    auctionApi: auction,
    auctionMongo: {
      status: auctionDoc?.status,
      winnerUserId: auctionDoc?.winnerUserId,
      finalPrice: auctionDoc?.finalPrice,
      reserveMet: auctionDoc?.reserveMet,
      closeReason: auctionDoc?.closeReason,
      currentHighestBidderId: auctionDoc?.currentHighestBidderId,
      bidCount: auctionDoc?.bidCount,
    },
    activeLease: lease,
    wallets,
    meBids,
    bidsMongo: bids.map((b) => ({
      id: String(b._id),
      userId: String(b.userId),
      amount: b.amount,
      status: b.status,
    })),
  };
  console.log(JSON.stringify(report, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
