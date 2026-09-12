/**
 * GET /match-player-data/scoreboard — multi match / mode / room coverage.
 *
 * Run: npx jest --config ./test/jest-e2e.json --runInBand --testPathPatterns=match-scoreboard
 * Requires backend/.env with MongoDB + Redis.
 */
import request from 'supertest';
import { Types } from 'mongoose';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';
import {
  FindByUserGameMode,
  FindByUserRoomType,
  RoomType,
} from '../src/modules/match-player-data/schemas/match-players-data.schema';

type TimingRow = {
  case: string;
  status: number;
  ms: number;
  ok: boolean;
};

type ScoreboardPlayer = {
  position: number;
  playerId: string;
  equipped_avatar: number;
  equipped_avatarFrame: number;
  first_name: string;
  longest_drift_time: number;
  peak_drift_speed: number;
  drift_score: number;
  status?: 'WIN' | 'Eliminated' | 'Lose';
};

const timings: TimingRow[] = [];

const MODE_CASES: Array<{
  identity: string;
  historyGameMode: FindByUserGameMode;
}> = [
  { identity: 'Eliminate', historyGameMode: FindByUserGameMode.ELIMINATE },
  { identity: 'DriftDual', historyGameMode: FindByUserGameMode.DRIFT_DUAL },
];

const ROOM_CASES: Array<{
  label: string;
  roomType: RoomType;
  historyRoomType: FindByUserRoomType;
  isPrivateRoom: boolean;
}> = [
  {
    label: 'online',
    roomType: RoomType.ONLINE_ROOM,
    historyRoomType: FindByUserRoomType.ONLINE,
    isPrivateRoom: false,
  },
  {
    label: 'custom-created',
    roomType: RoomType.CREATED_ROOM,
    historyRoomType: FindByUserRoomType.CUSTOM,
    isPrivateRoom: false,
  },
  {
    label: 'custom-joined',
    roomType: RoomType.JOINED_ROOM,
    historyRoomType: FindByUserRoomType.CUSTOM,
    isPrivateRoom: false,
  },
];

function mongoIdFromToken(accessToken: string): string {
  const payload = JSON.parse(
    Buffer.from(accessToken.split('.')[1], 'base64url').toString('utf8'),
  );
  return String(payload.user_id);
}

async function resolveModeId(
  h: E2eHarness,
  identity: string,
): Promise<string | undefined> {
  const doc = await h.connection
    .collection('gameModes')
    .findOne({ identity }, { projection: { _id: 1 } });
  return doc?._id ? String(doc._id) : undefined;
}

function assertScoreboardShape(players: ScoreboardPlayer[]) {
  expect(Array.isArray(players)).toBe(true);
  expect(players.length).toBeGreaterThan(0);

  for (const p of players) {
    expect(typeof p.position).toBe('number');
    expect(typeof p.playerId).toBe('string');
    expect(p.playerId.length).toBeGreaterThan(0);
    expect(typeof p.equipped_avatar).toBe('number');
    expect(typeof p.equipped_avatarFrame).toBe('number');
    expect(typeof p.first_name).toBe('string');
    expect(typeof p.longest_drift_time).toBe('number');
    expect(typeof p.peak_drift_speed).toBe('number');
    expect(typeof p.drift_score).toBe('number');

    if (p.status !== undefined) {
      expect(['WIN', 'Eliminated', 'Lose']).toContain(p.status);
    }
  }
}

function printTimingReport(): void {
  // eslint-disable-next-line no-console
  console.log('\n========== MATCH SCOREBOARD E2E ==========');
  for (const row of timings) {
    // eslint-disable-next-line no-console
    console.log(
      `${row.ok ? 'PASS' : 'FAIL'} ${String(row.status).padEnd(4)} ${String(row.ms).padStart(5)}ms  ${row.case}`,
    );
  }
  const failed = timings.filter((t) => !t.ok);
  // eslint-disable-next-line no-console
  console.log(
    `\nTOTAL ${timings.length} | pass=${timings.length - failed.length} fail=${failed.length}`,
  );
  // eslint-disable-next-line no-console
  console.log('=========================================\n');
}

describe('Match scoreboard API (e2e)', () => {
  let h: E2eHarness;
  let primary: GuestSession;
  let secondary: GuestSession;
  let primaryMongoId: string;
  let secondaryMongoId: string;
  let primaryPlayerId: string;
  let secondaryPlayerId: string;

  const modeIds = new Map<string, string>();

  beforeAll(async () => {
    h = await createE2eHarness();
    primary = await h.auth('sb-primary');
    secondary = await h.auth('sb-secondary');
    primaryMongoId = mongoIdFromToken(primary.accessToken);
    secondaryMongoId = mongoIdFromToken(secondary.accessToken);

    const [pUser, sUser] = await Promise.all([
      h.connection.collection('users').findOne(
        { _id: new Types.ObjectId(primaryMongoId) },
        { projection: { playerId: 1, firstName: 1 } },
      ),
      h.connection.collection('users').findOne(
        { _id: new Types.ObjectId(secondaryMongoId) },
        { projection: { playerId: 1, firstName: 1 } },
      ),
    ]);

    primaryPlayerId = String(pUser?.playerId ?? '');
    secondaryPlayerId = String(sUser?.playerId ?? '');
    expect(primaryPlayerId).toBeTruthy();
    expect(secondaryPlayerId).toBeTruthy();

    for (const mode of MODE_CASES) {
      const id = await resolveModeId(h, mode.identity);
      if (id) modeIds.set(mode.identity, id);
    }

    expect(modeIds.size).toBeGreaterThan(0);
  }, 120000);

  afterAll(async () => {
    printTimingReport();
    await closeHarness(h);
  }, 120000);

  it('returns scoreboard for each game mode × room type with correct caller status', async () => {
    const results: Array<{
      case: string;
      matchId: string;
      players: number;
      callerStatus: string | undefined;
      ok: boolean;
    }> = [];

    for (const mode of MODE_CASES) {
      const gameModeId = modeIds.get(mode.identity);
      if (!gameModeId) {
        timings.push({
          case: `skip ${mode.identity} (no seed)`,
          status: 0,
          ms: 0,
          ok: true,
        });
        continue;
      }

      for (const room of ROOM_CASES) {
        const caseName = `${mode.identity}/${room.label}`;
        const roomId = h.cleanup.makeRoomId(
          `sb-${mode.identity}-${room.label}-${Math.random().toString(36).slice(2, 8)}`,
        );

        const create = await request(h.server)
          .post('/match-history/create')
          .set(h.authHeader(primary.accessToken))
          .send({
            room_id: roomId,
            game_mode: gameModeId,
            started_at: new Date().toISOString(),
            room_type: room.roomType,
            isPrivateRoom: room.isPrivateRoom,
          });

        expect([200, 201]).toContain(create.status);
        const matchId = create.body?.match_id
          ? String(create.body.match_id)
          : undefined;
        expect(matchId).toBeDefined();
        if (!matchId) continue;
        h.cleanup.trackMatch(matchId);

        // Primary: finished P2 (Eliminated). Secondary: finished P1 (WIN).
        await h.connection.collection('match-player-data').updateOne(
          {
            userId: new Types.ObjectId(primaryMongoId),
            matchId: new Types.ObjectId(matchId),
          },
          {
            $set: {
              roomType: room.roomType,
              isPrivateRoom: room.isPrivateRoom,
              position: 2,
              stayTop2: false,
              photoSnaps: false,
              microChlWon: [],
              finishTimeSec: 95,
              dnfReason: 0,
              xp: 10,
              coins: 5,
              rankXP: 6,
              driftScore: 1856,
              topSpeed: 84,
              longestDriftTime: 5.2,
              highestSingleDriftScore: 900,
              reachedFinal3: false,
              settled: true,
              settledAt: new Date(),
            },
          },
        );

        await h.connection.collection('match-player-data').insertOne({
          userId: new Types.ObjectId(secondaryMongoId),
          matchId: new Types.ObjectId(matchId),
          roomType: room.roomType,
          isPrivateRoom: room.isPrivateRoom,
          position: 1,
          stayTop2: true,
          photoSnaps: false,
          microChlWon: [],
          finishTimeSec: 80,
          dnfReason: 0,
          xp: 40,
          coins: 20,
          rankXP: 24,
          driftScore: 4588,
          topSpeed: 120,
          longestDriftTime: 9.5,
          highestSingleDriftScore: 2000,
          reachedFinal3: true,
          settled: true,
          settledAt: new Date(),
          createdAt: new Date(),
          updatedAt: new Date(),
        });

        const start = performance.now();
        const res = await request(h.server)
          .get('/match-player-data/scoreboard')
          .query({ match_id: matchId })
          .set(h.authHeader(primary.accessToken));
        const ms = Math.round(performance.now() - start);

        const players = (res.body?.data ?? []) as ScoreboardPlayer[];
        const caller = players.find((p) => p.playerId === primaryPlayerId);
        const opponent = players.find((p) => p.playerId === secondaryPlayerId);

        let ok = res.status === 200;
        try {
          assertScoreboardShape(players);
          expect(players).toHaveLength(2);
          expect(players.map((p) => p.position)).toEqual([1, 2]);
          expect(opponent?.status).toBeUndefined();
          expect(caller?.status).toBe('Eliminated');
          expect(caller?.first_name).toBe('You');
          expect(opponent?.first_name).not.toBe('You');
          expect(caller?.drift_score).toBe(1856);
          expect(opponent?.drift_score).toBe(4588);
          expect(caller?.longest_drift_time).toBe(5.2);
          expect(opponent?.peak_drift_speed).toBe(120);
        } catch {
          ok = false;
        }

        timings.push({ case: `scoreboard ${caseName}`, status: res.status, ms, ok });
        results.push({
          case: caseName,
          matchId,
          players: players.length,
          callerStatus: caller?.status,
          ok,
        });

        // Secondary caller should get WIN status only on their row.
        const secondaryRes = await request(h.server)
          .get('/match-player-data/scoreboard')
          .query({ match_id: matchId })
          .set(h.authHeader(secondary.accessToken));

        expect(secondaryRes.status).toBe(200);
        const secondaryPlayers = (secondaryRes.body?.data ??
          []) as ScoreboardPlayer[];
        const secondaryCaller = secondaryPlayers.find(
          (p) => p.playerId === secondaryPlayerId,
        );
        const primaryAsOpponent = secondaryPlayers.find(
          (p) => p.playerId === primaryPlayerId,
        );
        expect(secondaryCaller?.status).toBe('WIN');
        expect(secondaryCaller?.first_name).toBe('You');
        expect(primaryAsOpponent?.status).toBeUndefined();
        expect(primaryAsOpponent?.first_name).not.toBe('You');

        // History list should expose match_id and scoreboard should resolve it.
        const history = await request(h.server)
          .get('/match-player-data/user')
          .query({
            room_type: room.historyRoomType,
            game_mode: mode.historyGameMode,
          })
          .set(h.authHeader(primary.accessToken));

        expect(history.status).toBe(200);
        const historyRow = (history.body?.data ?? []).find(
          (row: { match_id?: string }) => row.match_id === matchId,
        );
        expect(historyRow).toBeDefined();
        expect(historyRow.match_id).toBe(matchId);
      }
    }

    // eslint-disable-next-line no-console
    console.log(
      '[scoreboard matrix]\n' +
        results
          .map(
            (r) =>
              `${r.ok ? 'PASS' : 'FAIL'} ${r.case} match=${r.matchId} players=${r.players} status=${r.callerStatus}`,
          )
          .join('\n'),
    );

    expect(results.length).toBeGreaterThan(0);
    expect(results.every((r) => r.ok)).toBe(true);
  }, 180000);

  it('maps WIN / Eliminated / Lose status for the authenticated caller', async () => {
    const gameModeId =
      modeIds.get('Eliminate') ?? modeIds.get('DriftDual') ?? [...modeIds.values()][0];
    expect(gameModeId).toBeDefined();

    const cases: Array<{
      label: string;
      position: number;
      dnfReason: number;
      expected: 'WIN' | 'Eliminated' | 'Lose';
    }> = [
      { label: 'WIN', position: 1, dnfReason: 0, expected: 'WIN' },
      { label: 'Eliminated', position: 3, dnfReason: 0, expected: 'Eliminated' },
      { label: 'Lose', position: 2, dnfReason: 2, expected: 'Lose' },
    ];

    for (const c of cases) {
      const roomId = h.cleanup.makeRoomId(
        `sb-status-${c.label}-${Math.random().toString(36).slice(2, 8)}`,
      );

      const create = await request(h.server)
        .post('/match-history/create')
        .set(h.authHeader(primary.accessToken))
        .send({
          room_id: roomId,
          game_mode: gameModeId,
          started_at: new Date().toISOString(),
          room_type: RoomType.ONLINE_ROOM,
          isPrivateRoom: false,
        });

      const matchId = String(create.body.match_id);
      h.cleanup.trackMatch(matchId);

      await h.connection.collection('match-player-data').updateOne(
        {
          userId: new Types.ObjectId(primaryMongoId),
          matchId: new Types.ObjectId(matchId),
        },
        {
          $set: {
            position: c.position,
            dnfReason: c.dnfReason,
            finishTimeSec: 50,
            driftScore: 1000,
            topSpeed: 100,
            longestDriftTime: 8,
            settled: true,
            settledAt: new Date(),
          },
        },
      );

      const start = performance.now();
      const res = await request(h.server)
        .get('/match-player-data/scoreboard')
        .query({ match_id: matchId })
        .set(h.authHeader(primary.accessToken));
      const ms = Math.round(performance.now() - start);

      const players = (res.body?.data ?? []) as ScoreboardPlayer[];
      const ok =
        res.status === 200 &&
        players.length === 1 &&
        players[0].status === c.expected &&
        players[0].playerId === primaryPlayerId;

      timings.push({
        case: `status ${c.label}`,
        status: res.status,
        ms,
        ok,
      });

      expect(res.status).toBe(200);
      expect(players[0].status).toBe(c.expected);
      expect(players[0].playerId).toBe(primaryPlayerId);
      expect(players[0].first_name).toBe('You');
    }
  }, 120000);

  it('rejects missing auth and invalid match_id', async () => {
    const noAuth = await request(h.server)
      .get('/match-player-data/scoreboard')
      .query({ match_id: new Types.ObjectId().toHexString() });
    expect(noAuth.status).toBe(401);
    timings.push({
      case: 'unauthorized',
      status: noAuth.status,
      ms: 0,
      ok: noAuth.status === 401,
    });

    const badId = await request(h.server)
      .get('/match-player-data/scoreboard')
      .query({ match_id: 'not-a-mongo-id' })
      .set(h.authHeader(primary.accessToken));
    expect(badId.status).toBe(400);
    timings.push({
      case: 'invalid match_id',
      status: badId.status,
      ms: 0,
      ok: badId.status === 400,
    });

    const missing = await request(h.server)
      .get('/match-player-data/scoreboard')
      .query({ match_id: new Types.ObjectId().toHexString() })
      .set(h.authHeader(primary.accessToken));
    expect(missing.status).toBe(404);
    timings.push({
      case: 'missing match players',
      status: missing.status,
      ms: 0,
      ok: missing.status === 404,
    });
  });
});
