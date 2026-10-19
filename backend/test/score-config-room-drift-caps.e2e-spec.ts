/**
 * Verify scoreboard drift_score clamping uses inputCaps.maxDriftScoreByRoom
 * per room kind, for every active scoreConfig / game mode.
 *
 * Run: npx jest --config ./test/jest-e2e.json --runInBand --testPathPatterns=score-config-room-drift-caps
 */
import request from 'supertest';
import { Types } from 'mongoose';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';

const ABSURD_DRIFT = 9_999_999;

const ROOM_CASES: Array<{
  label: string;
  room_type: number;
  isPrivateRoom: boolean;
  capKey: 'online' | 'customPublic' | 'customPrivate' | 'training';
}> = [
  {
    label: 'online',
    room_type: 0,
    isPrivateRoom: false,
    capKey: 'online',
  },
  {
    label: 'customPublic(created)',
    room_type: 1,
    isPrivateRoom: false,
    capKey: 'customPublic',
  },
  {
    label: 'customPublic(joined)',
    room_type: 2,
    isPrivateRoom: false,
    capKey: 'customPublic',
  },
  {
    label: 'customPrivate(created)',
    room_type: 1,
    isPrivateRoom: true,
    capKey: 'customPrivate',
  },
  {
    label: 'customPrivate(joined)',
    room_type: 2,
    isPrivateRoom: true,
    capKey: 'customPrivate',
  },
  {
    label: 'training',
    room_type: 3,
    isPrivateRoom: false,
    capKey: 'training',
  },
];

/** Distinct caps so a wrong room key fails the assertion. */
const TEST_CAPS = {
  online: 1111,
  customPublic: 2222,
  customPrivate: 3333,
  training: 4444,
};

describe('ScoreConfig room drift caps (e2e)', () => {
  let h: E2eHarness;
  let session: GuestSession;
  const originals: Array<{
    id: Types.ObjectId;
    inputCaps: Record<string, unknown>;
    gameModeId: string;
  }> = [];

  beforeAll(async () => {
    h = await createE2eHarness();
    session = await h.auth('room-drift-cap');

    const configs = await h.connection
      .collection('scoreConfigs')
      .find({ status: 'active' })
      .toArray();

    expect(configs.length).toBeGreaterThan(0);

    for (const cfg of configs) {
      const gameModeId = String(cfg.gameMode);
      originals.push({
        id: cfg._id as Types.ObjectId,
        inputCaps: { ...(cfg.inputCaps as Record<string, unknown>) },
        gameModeId,
      });

      const prev = (cfg.inputCaps ?? {}) as Record<string, unknown>;
      await h.connection.collection('scoreConfigs').updateOne(
        { _id: cfg._id },
        {
          $set: {
            'inputCaps.maxDriftScoreByRoom': { ...TEST_CAPS },
            // keep legacy fallback different so wrong path is obvious
            'inputCaps.maxDriftScore':
              typeof prev.maxDriftScore === 'number'
                ? prev.maxDriftScore
                : 500000,
            updatedAt: new Date(),
          },
        },
      );

      await h.redis.del(`scoreConfig:active:${gameModeId}`);
    }
  }, 120000);

  afterAll(async () => {
    for (const orig of originals) {
      await h.connection.collection('scoreConfigs').updateOne(
        { _id: orig.id },
        {
          $set: {
            inputCaps: orig.inputCaps,
            updatedAt: new Date(),
          },
        },
      );
      await h.redis.del(`scoreConfig:active:${orig.gameModeId}`);
    }
    await closeHarness(h);
  }, 120000);

  it('clamps absurd drift_score to the correct room cap for every active mode', async () => {
    const results: Array<{
      identity: string;
      room: string;
      expected: number;
      actual: number | undefined;
      storedDrift: number | undefined;
      status: number;
      ok: boolean;
    }> = [];

    for (const orig of originals) {
      const mode = await h.connection.collection('gameModes').findOne(
        { _id: new Types.ObjectId(orig.gameModeId) },
        { projection: { identity: 1 } },
      );
      const identity = String(mode?.identity ?? orig.gameModeId);

      for (const room of ROOM_CASES) {
        const expected = TEST_CAPS[room.capKey];
        const roomId = h.cleanup.makeRoomId(
          `drift-cap-${identity}-${room.label}-${Math.random().toString(36).slice(2, 8)}`,
        );

        const create = await request(h.server)
          .post('/match-history/create')
          .set(h.authHeader(session.accessToken))
          .send({
            room_id: roomId,
            game_mode: orig.gameModeId,
            started_at: new Date().toISOString(),
            room_type: room.room_type,
            isPrivateRoom: room.isPrivateRoom,
          });

        expect([200, 201]).toContain(create.status);
        const matchId = create.body?.match_id
          ? String(create.body.match_id)
          : undefined;
        expect(matchId).toBeDefined();
        if (matchId) h.cleanup.trackMatch(matchId);

        const settle = await request(h.server)
          .patch('/match-player-data/update')
          .set(h.authHeader(session.accessToken))
          .send({
            match_id: matchId,
            position: 1,
            finish_time: 60,
            drift_score: ABSURD_DRIFT,
            peak_drift_speed: 100,
            longest_drift_time: 5,
            dnf_reason: 0,
            players: [
              {
                player_name: 'You',
                playerId: session.userId,
                drift_score: ABSURD_DRIFT,
                peak_drift_speed: 100,
                longest_drift_time: 5,
                equipped_avatar: 0,
                equipped_avatarFrame: 0,
              },
            ],
          });

        const actual = settle.body?.scoreBoard?.drift_score as
          | number
          | undefined;

        const stored = await h.connection.collection('match-player-data').findOne(
          { matchId: new Types.ObjectId(matchId!) },
          { projection: { driftScore: 1, settled: 1 } },
        );
        const storedDrift = stored?.driftScore as number | undefined;

        const ok =
          settle.status === 200 &&
          actual === expected &&
          storedDrift === expected;
        results.push({
          identity,
          room: room.label,
          expected,
          actual,
          status: settle.status,
          ok,
          storedDrift,
        });

        expect(settle.status).toBe(200);
        expect(settle.body?.scoreBoard).toBeDefined();
        expect(actual).toBe(expected);
        expect(stored?.settled).toBe(true);
        expect(storedDrift).toBe(expected);
      }
    }

    // eslint-disable-next-line no-console
    console.log(
      '\n[room-drift-caps] summary (scoreBoard + DB)\n' +
        results
          .map(
            (r) =>
              `${r.ok ? 'PASS' : 'FAIL'}  ${r.identity.padEnd(14)} ${r.room.padEnd(24)} expected=${r.expected} scoreBoard=${r.actual} db.driftScore=${r.storedDrift} status=${r.status}`,
          )
          .join('\n'),
    );
  }, 300000);
});
