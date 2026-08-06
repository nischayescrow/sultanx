import { writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));

/** Replace this with your logged-in `users._id` before importing. */
const USER_ID = 'aaaaaaaaaaaaaaaaaaaaaaaa';
/** Optional real car id; user-stats does not require it. */
const CAR_ID = 'bbbbbbbbbbbbbbbbbbbbbbbb';

const DRIFT_DUAL = '69b8df035d30e6137b6a32de';
const ELIMINATION = '69c791ee929edb39430c7d88';

const modes = [
  { name: 'DriftDual', id: DRIFT_DUAL, count: 12 },
  { name: 'Eliminate', id: ELIMINATION, count: 12 },
];

function oidHex() {
  return randomBytes(12).toString('hex');
}

function oid() {
  return { $oid: oidHex() };
}

function randInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function pick(arr) {
  return arr[randInt(0, arr.length - 1)];
}

function dateOffset(daysAgo) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - daysAgo);
  d.setUTCHours(randInt(0, 23), randInt(0, 59), randInt(0, 59), 0);
  return { $date: d.toISOString() };
}

const matchHistory = [];
const matchPlayerData = [];

for (const mode of modes) {
  for (let i = 0; i < mode.count; i++) {
    const matchId = oid();
    const started = dateOffset(mode.count - i);
    const durationSec = randInt(90, 420);
    const ended = {
      $date: new Date(
        new Date(started.$date).getTime() + durationSec * 1000,
      ).toISOString(),
    };
    const finished = Math.random() > 0.12;
    const position = finished
      ? Math.random() < 0.35
        ? 1
        : randInt(2, 4)
      : randInt(2, 4);
    const roomType = pick([0, 1, 2]);
    const dnfReason = finished ? 0 : pick([1, 2]);
    const finishTimeSec = finished
      ? Math.max(0, durationSec + randInt(-20, 40))
      : 0;

    matchHistory.push({
      _id: matchId,
      roomId: `seed-room-${mode.name.toLowerCase()}-${String(i + 1).padStart(2, '0')}`,
      gameMode: { $oid: mode.id },
      status: 1,
      startedAt: started,
      endedAt: ended,
      createdAt: started,
      updatedAt: ended,
    });

    matchPlayerData.push({
      _id: oid(),
      userId: { $oid: USER_ID },
      matchId,
      roomType,
      isPrivateRoom: roomType !== 0,
      isMaster: Math.random() < 0.4,
      carId: { $oid: CAR_ID },
      position,
      stayTop2: position <= 2,
      photoSnaps: Math.random() < 0.3,
      microChlWon: randInt(0, 3),
      finished,
      finishTimeSec,
      dnfReason,
      xp: randInt(50, 450),
      coins: randInt(20, 300),
      driftScore: randInt(500, 25000),
      topSpeed: randInt(120, 280),
      activeDriftTimeSec: randInt(10, 180),
      highestOneDriftScore: randInt(200, 8000),
      nitroUsage: randInt(0, 12),
      crashes: randInt(0, 8),
      settled: true,
      settledAt: ended,
      createdAt: started,
      updatedAt: ended,
    });
  }
}

const out = {
  _instructions: [
    '1. Replace every occurrence of aaaaaaaaaaaaaaaaaaaaaaaa with your logged-in users._id (24 hex chars).',
    '2. Optionally replace bbbbbbbbbbbbbbbbbbbbbbbb with a real cars._id (not required for user-stats).',
    '3. MongoDB Compass: import matchHistory into collection "match-history".',
    '4. Then import matchPlayerData into collection "match-player-data".',
    '5. GET /match-player-data/user-stats?game_mode=69b8df035d30e6137b6a32de&season=0 (DriftDual)',
    '6. GET /match-player-data/user-stats?game_mode=69c791ee929edb39430c7d88&season=0 (Eliminate)',
    'NOTE: user-stats $lookup joins match-player-data.matchId -> match-history._id and filters mt.gameMode.',
  ],
  gameModes: {
    driftDual: DRIFT_DUAL,
    elimination: ELIMINATION,
  },
  placeholderUserId: USER_ID,
  placeholderCarId: CAR_ID,
  summary: {
    matchHistoryCount: matchHistory.length,
    matchPlayerDataCount: matchPlayerData.length,
    perGameMode: Object.fromEntries(modes.map((m) => [m.name, m.count])),
  },
  matchHistory,
  matchPlayerData,
};

const outPath = join(__dirname, 'match-player-data-user-stats-seed.json');
writeFileSync(outPath, JSON.stringify(out, null, 2));
console.log('Wrote', outPath);
console.log(JSON.stringify(out.summary, null, 2));
console.log(
  'DriftDual positions:',
  matchPlayerData.slice(0, 12).map((d) => d.position).join(','),
);
console.log(
  'Eliminate positions:',
  matchPlayerData.slice(12).map((d) => d.position).join(','),
);
