/**
 * Seed 20 match-history + match-player-data docs for user-stats API testing.
 *
 * Usage (from backend/):
 *   node scripts/seed-user-stats-matches.js
 *   node scripts/seed-user-stats-matches.js --userId=6a7483166e15e0f7dfdb4ae4
 *   node scripts/seed-user-stats-matches.js --clean   // delete previous seed-userstats-* docs first
 */
const { MongoClient, ObjectId } = require('mongodb');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const DRIFT_DUAL_MODE_ID = '69b8df035d30e6137b6a32de';
const DEFAULT_USER_ID = '6a7483166e15e0f7dfdb4ae4';
const DEFAULT_CAR_ID = '6a436dcec7012d09ce7424ba';
const SEED_PREFIX = 'seed-userstats-';

// 20 matches → clear expected user-stats for DriftDual
const POSITIONS = [
  1, 1, 1, 1, 1, 1, 1, 1, // 8 wins
  2, 2, 2, 2, 2, // 5 × 2nd
  3, 3, 3, 3, // 4 × 3rd
  4, 4, // 2 × 4th
  5, // 1 × 5th
];

function parseArgs() {
  const args = process.argv.slice(2);
  const out = {
    userId: DEFAULT_USER_ID,
    clean: false,
  };
  for (const a of args) {
    if (a === '--clean') out.clean = true;
    if (a.startsWith('--userId=')) out.userId = a.slice('--userId='.length);
  }
  return out;
}

function expectedStats(positions) {
  const totalMatches = positions.length;
  const totalWins = positions.filter((p) => p === 1).length;
  const placeDistribution = {};
  for (const p of positions) {
    placeDistribution[p] = (placeDistribution[p] || 0) + 1;
  }
  const winRate =
    Math.round((totalWins / totalMatches) * 10000) / 100;
  return { totalMatches, totalWins, winRate, placeDistribution };
}

async function main() {
  const { userId, clean } = parseArgs();
  if (!process.env.MONGODB_URI) {
    throw new Error('MONGODB_URI missing in backend/.env');
  }
  if (!ObjectId.isValid(userId)) {
    throw new Error(`Invalid userId: ${userId}`);
  }

  const client = new MongoClient(process.env.MONGODB_URI);
  await client.connect();
  const db = client.db();

  const userOid = new ObjectId(userId);
  const modeOid = new ObjectId(DRIFT_DUAL_MODE_ID);
  const carOid = new ObjectId(DEFAULT_CAR_ID);

  const user = await db.collection('users').findOne(
    { _id: userOid },
    { projection: { _id: 1 } },
  );
  if (!user) {
    throw new Error(`User not found: ${userId}`);
  }

  if (clean) {
    const oldMh = await db
      .collection('match-history')
      .find({ roomId: { $regex: `^${SEED_PREFIX}` } }, { projection: { _id: 1 } })
      .toArray();
    const oldIds = oldMh.map((d) => d._id);
    if (oldIds.length) {
      await db.collection('match-player-data').deleteMany({
        userId: userOid,
        matchId: { $in: oldIds },
      });
      await db.collection('match-history').deleteMany({ _id: { $in: oldIds } });
      console.log(`Cleaned ${oldIds.length} previous seed matches`);
    }
  }

  const now = Date.now();
  const matchHistoryDocs = [];
  const matchPlayerDocs = [];

  for (let i = 0; i < POSITIONS.length; i++) {
    const matchId = new ObjectId();
    const playerId = new ObjectId();
    const position = POSITIONS[i];
    const startedAt = new Date(now - (POSITIONS.length - i) * 3600_000);
    const endedAt = new Date(startedAt.getTime() + 90_000 + i * 1000);

    matchHistoryDocs.push({
      _id: matchId,
      roomId: `${SEED_PREFIX}drift-dual-${String(i + 1).padStart(2, '0')}`,
      gameMode: modeOid,
      status: 1,
      startedAt,
      endedAt,
      createdAt: startedAt,
      updatedAt: endedAt,
    });

    matchPlayerDocs.push({
      _id: playerId,
      userId: userOid,
      matchId,
      roomType: i % 3 === 0 ? 1 : 0, // mix ONLINE / CREATED for history UI too
      isPrivateRoom: false,
      isMaster: position === 1,
      carId: carOid,
      position,
      stayTop2: position <= 2,
      photoSnaps: false,
      microChlWon: 0,
      finished: true,
      finishTimeSec: 80 + i * 3,
      dnfReason: 0,
      xp: 30 + position * 5,
      coins: 100 + i * 10,
      driftScore: 12000 + i * 500,
      topSpeed: 160 + i * 2,
      activeDriftTimeSec: 40 + i,
      highestOneDriftScore: 800 + i * 40,
      nitroUsage: 2 + (i % 5),
      crashes: i % 3,
      createdAt: startedAt,
      updatedAt: endedAt,
    });
  }

  await db.collection('match-history').insertMany(matchHistoryDocs);
  await db.collection('match-player-data').insertMany(matchPlayerDocs);

  const expected = expectedStats(POSITIONS);

  console.log('\nSeed complete');
  console.log('userId:', userId);
  console.log('gameMode (DriftDual):', DRIFT_DUAL_MODE_ID);
  console.log('inserted match-history:', matchHistoryDocs.length);
  console.log('inserted match-player-data:', matchPlayerDocs.length);
  console.log('\nCall:');
  console.log(
    `GET /match-player-data/user-stats?game_mode=${DRIFT_DUAL_MODE_ID}&season=0`,
  );
  console.log('\nExpected response for THESE 20 seeded matches only:');
  console.log(JSON.stringify(expected, null, 2));
  console.log(
    '\nNote: if this user already had DriftDual matches, totals will be higher.',
  );
  console.log('RoomIds prefix for cleanup:', SEED_PREFIX);

  // Write export JSON next to script for inspection / mongoimport
  const fs = require('fs');
  const outDir = path.join(__dirname, 'seed-output');
  fs.mkdirSync(outDir, { recursive: true });
  const toJson = (docs) =>
    docs.map((d) => {
      const copy = { ...d };
      for (const k of Object.keys(copy)) {
        if (copy[k] instanceof ObjectId) {
          copy[k] = { $oid: copy[k].toString() };
        } else if (copy[k] instanceof Date) {
          copy[k] = { $date: copy[k].toISOString() };
        }
      }
      return copy;
    });
  fs.writeFileSync(
    path.join(outDir, 'match-history.seed-userstats.json'),
    JSON.stringify(toJson(matchHistoryDocs), null, 2),
  );
  fs.writeFileSync(
    path.join(outDir, 'match-player-data.seed-userstats.json'),
    JSON.stringify(toJson(matchPlayerDocs), null, 2),
  );
  console.log('\nJSON written to backend/scripts/seed-output/');

  await client.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
