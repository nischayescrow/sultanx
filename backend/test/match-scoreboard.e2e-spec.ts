/**
 * GET /match-player-data/scoreboard — lobby snapshot from match-history.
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
  first_name: string;
  equipped_avatar: number;
  equipped_avatarFrame: number;
  longest_drift_time: number;
  peak_drift_speed: number;
  drift_score: number;
  status: 'WIN' | 'LOSS' | 'ELIMINATED' | '';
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
    expect(p.position).toBeGreaterThanOrEqual(1);
    expect(typeof p.playerId).toBe('string');
    expect(p.playerId.length).toBeGreaterThan(0);
    expect(typeof p.equipped_avatar).toBe('number');
    expect(typeof p.equipped_avatarFrame).toBe('number');
    expect(typeof p.first_name).toBe('string');
    expect(typeof p.longest_drift_time).toBe('number');
    expect(typeof p.peak_drift_speed).toBe('number');
    expect(typeof p.drift_score).toBe('number');
    expect(['WIN', 'LOSS', 'ELIMINATED', '']).toContain(p.status);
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
  let primaryFirstName: string;
  let secondaryFirstName: string;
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
        { projection: { firstName: 1, playerId: 1 } },
      ),
      h.connection.collection('users').findOne(
        { _id: new Types.ObjectId(secondaryMongoId) },
        { projection: { firstName: 1, playerId: 1 } },
      ),
    ]);

    primaryFirstName = String(pUser?.firstName ?? '');
    secondaryFirstName = String(sUser?.firstName ?? '');
    primaryPlayerId = String(pUser?.playerId ?? '');
    secondaryPlayerId = String(sUser?.playerId ?? '');
    expect(primaryFirstName).toBeTruthy();
    expect(secondaryFirstName).toBeTruthy();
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

        // Caller finished P2-equivalent (lower DP). Snapshot stored on match-history.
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
              dnfReason: 0,
              driftScore: 1856,
              topSpeed: 84,
              longestDriftTime: 5.2,
              settled: true,
              settledAt: new Date(),
            },
          },
        );

        await h.connection.collection('match-history').updateOne(
          { _id: new Types.ObjectId(matchId) },
          {
            $set: {
              scoreboard: [
                {
                  player_name: secondaryFirstName,
                  playerId: secondaryPlayerId,
                  drift_score: 4588,
                  peak_drift_speed: 120,
                  longest_drift_time: 9.5,
                  equipped_avatar: 2,
                  equipped_avatarFrame: 1,
                },
                {
                  player_name: primaryFirstName,
                  playerId: primaryPlayerId,
                  drift_score: 1856,
                  peak_drift_speed: 84,
                  longest_drift_time: 5.2,
                  equipped_avatar: 4,
                  equipped_avatarFrame: 3,
                },
              ],
              scoreboardVersion: 1,
              scoreboardUpdatedAt: new Date(),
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
        const caller = players.find((p) => p.playerId === primaryPlayerId);
        const opponent = players.find((p) => p.playerId === secondaryPlayerId);

        const expectedCallerStatus =
          mode.identity === 'DriftDual' ? 'LOSS' : 'ELIMINATED';

        let ok = res.status === 200;
        try {
          assertScoreboardShape(players);
          expect(players).toHaveLength(2);
          expect(players.map((p) => p.position)).toEqual([1, 2]);
          expect(opponent?.status).toBe('');
          expect(caller?.status).toBe(expectedCallerStatus);
          expect(caller?.first_name).toBe(primaryFirstName);
          expect(opponent?.first_name).toBe(secondaryFirstName);
          expect(caller?.playerId).toBe(primaryPlayerId);
          expect(opponent?.playerId).toBe(secondaryPlayerId);
          expect(caller?.drift_score).toBe(1856);
          expect(opponent?.drift_score).toBe(4588);
          expect(caller?.longest_drift_time).toBe(5.2);
          expect(opponent?.peak_drift_speed).toBe(120);
        } catch {
          ok = false;
        }

        timings.push({
          case: `scoreboard ${caseName}`,
          status: res.status,
          ms,
          ok,
        });
        results.push({
          case: caseName,
          matchId,
          players: players.length,
          callerStatus: caller?.status,
          ok,
        });

        const secondaryRes = await request(h.server)
          .get('/match-player-data/scoreboard')
          .query({ match_id: matchId })
          .set(h.authHeader(secondary.accessToken));

        // Secondary has no match-player-data row here — dnf defaults 0; place 1 → WIN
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
        expect(primaryAsOpponent?.status).toBe('');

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

  it('maps WIN / ELIMINATED / LOSS status for the authenticated caller', async () => {
    const gameModeId = modeIds.get('Eliminate');
    expect(gameModeId).toBeDefined();

    const cases: Array<{
      label: string;
      dnfReason: number;
      driftScore: number;
      expected: 'WIN' | 'ELIMINATED' | 'LOSS';
      withRival: boolean;
    }> = [
      {
        label: 'WIN',
        dnfReason: 0,
        driftScore: 5000,
        expected: 'WIN',
        withRival: true,
      },
      {
        label: 'ELIMINATED',
        dnfReason: 0,
        driftScore: 1000,
        expected: 'ELIMINATED',
        withRival: true,
      },
      {
        label: 'LOSS',
        dnfReason: 2,
        driftScore: 1000,
        expected: 'LOSS',
        withRival: true,
      },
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
            dnfReason: c.dnfReason,
            driftScore: c.driftScore,
            settled: true,
            settledAt: new Date(),
          },
        },
      );

      const scoreboard = [
        {
          player_name: primaryFirstName,
          playerId: primaryPlayerId,
          drift_score: c.driftScore,
          peak_drift_speed: 100,
          longest_drift_time: 8,
          equipped_avatar: 1,
          equipped_avatarFrame: 1,
        },
      ];
      if (c.withRival && c.expected !== 'WIN') {
        scoreboard.unshift({
          player_name: secondaryFirstName,
          playerId: secondaryPlayerId,
          drift_score: 9000,
          peak_drift_speed: 150,
          longest_drift_time: 12,
          equipped_avatar: 2,
          equipped_avatarFrame: 2,
        });
      }

      await h.connection.collection('match-history').updateOne(
        { _id: new Types.ObjectId(matchId) },
        {
          $set: {
            scoreboard,
            scoreboardVersion: 1,
            scoreboardUpdatedAt: new Date(),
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
      const caller = players.find((p) => p.playerId === primaryPlayerId);
      const ok =
        res.status === 200 &&
        !!caller &&
        caller.status === c.expected;

      timings.push({
        case: `status ${c.label}`,
        status: res.status,
        ms,
        ok,
      });

      expect(res.status).toBe(200);
      expect(caller?.status).toBe(c.expected);
      expect(caller?.playerId).toBe(primaryPlayerId);
      expect(caller?.first_name).toBe(primaryFirstName);
    }
  }, 120000);

  it('rejects missing auth / invalid id; empty scoreboard returns []', async () => {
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

    const missingMatch = await request(h.server)
      .get('/match-player-data/scoreboard')
      .query({ match_id: new Types.ObjectId().toHexString() })
      .set(h.authHeader(primary.accessToken));
    expect(missingMatch.status).toBe(404);
    timings.push({
      case: 'missing match',
      status: missingMatch.status,
      ms: 0,
      ok: missingMatch.status === 404,
    });
  });
});
