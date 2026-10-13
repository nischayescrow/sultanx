/**
 * Set auction endsAt to the past so the live cron closes it.
 * Usage: node --env-file=.env scripts/expire-plate-auction.js
 */
const { MongoClient, ObjectId } = require('mongodb');

const AUCTION_ID = process.env.AUCTION_ID || '6a99339000111c21274bd75e';
const uri = process.env.MONGODB_URI;
if (!uri) {
  console.error('MONGODB_URI missing');
  process.exit(1);
}

async function main() {
  const client = new MongoClient(uri);
  await client.connect();
  const db = client.db();
  const coll = db.collection('plate_auctions');
  const before = await coll.findOne({ _id: new ObjectId(AUCTION_ID) });
  console.log(
    'BEFORE',
    JSON.stringify(
      {
        status: before?.status,
        endsAt: before?.endsAt,
        currentHighestBid: before?.currentHighestBid,
        currentHighestBidderId: before?.currentHighestBidderId,
        bidCount: before?.bidCount,
      },
      null,
      2,
    ),
  );

  const past = new Date(Date.now() - 60_000);
  const result = await coll.updateOne(
    { _id: new ObjectId(AUCTION_ID), status: 'live' },
    { $set: { endsAt: past, updatedAt: new Date() } },
  );
  console.log('UPDATE', result.modifiedCount, 'endsAt=', past.toISOString());

  await client.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
