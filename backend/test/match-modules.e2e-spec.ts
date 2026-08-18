/**
 * Match history + match player data — focused e2e suite with response-time metrics.
 *
 * Run: npm run test:e2e:match-modules
 * Requires backend/.env with MongoDB + Redis.
 */
import request from 'supertest';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';

type TimingRow = {
  case: string;
  method: string;
  path: string;
  status: number;
  ms: number;
  ok: boolean;
};

const timings: TimingRow[] = [];
let seedReady = false;

function okStatus(status: number, allowed: number[]): boolean {
  return allowed.includes(status);
}

async function resolveGameModeId(
  h: E2eHarness,
  token: string,
): Promise<string | undefined> {
  const res = await request(h.server)
    .get('/gamemode/findall')
    .query({ limit: 10, page: 1 })
    .set(h.authHeader(token));

  const list = res.body?.data ?? [];
  const first = Array.isArray(list) ? list[0] : undefined;
  if (first?.id) return String(first.id);
  if (first?._id) return String(first._id);

  const doc = await h.connection.collection('gameModes').findOne({});
  return doc?._id ? String(doc._id) : undefined;
}

function skipCase(name: string, method: TimingRow['method'], path: string): void {
  timings.push({
    case: name,
    method,
    path,
    status: 0,
    ms: 0,
    ok: true,
  });
}

async function timed(
  caseName: string,
  method: 'GET' | 'POST' | 'PATCH',
  path: string,
  fn: () => request.Test,
  allowed: number[],
): Promise<request.Response> {
  const start = performance.now();
  const res = await fn();
  const ms = Math.round(performance.now() - start);

  timings.push({
    case: caseName,
    method,
    path,
    status: res.status,
    ms,
    ok: okStatus(res.status, allowed),
  });

  return res;
}

function printTimingReport(): void {
  // eslint-disable-next-line no-console
  console.log('\n========== MATCH MODULES E2E TIMING ==========');
  for (const row of timings) {
    // eslint-disable-next-line no-console
    console.log(
      `${row.ok ? 'PASS' : 'FAIL'} ${row.method.padEnd(6)} ${row.path.padEnd(42)} ` +
        `${String(row.status).padEnd(4)} ${String(row.ms).padStart(5)}ms  ${row.case}`,
    );
  }

  const passed = timings.filter((t) => t.ok);
  const failed = timings.filter((t) => !t.ok);
  const avg =
    passed.length > 0
      ? Math.round(passed.reduce((sum, t) => sum + t.ms, 0) / passed.length)
      : 0;
  const max = passed.length > 0 ? Math.max(...passed.map((t) => t.ms)) : 0;

  // eslint-disable-next-line no-console
  console.log(
    `\nTOTAL ${timings.length} | pass=${passed.length} fail=${failed.length} | avg=${avg}ms max=${max}ms`,
  );
  // eslint-disable-next-line no-console
  console.log('==============================================\n');
}

describe('MatchHistory + MatchPlayerData modules (e2e)', () => {
  let h: E2eHarness;
  let primary: GuestSession;
  let secondary: GuestSession;

  let gameModeId: string | undefined;
  let matchId: string | undefined;
  let roomId: string | undefined;

  beforeAll(async () => {
    h = await createE2eHarness();
    primary = await h.auth('match-primary');
    secondary = await h.auth('match-secondary');
  }, 120000);

  afterAll(async () => {
    printTimingReport();
    await closeHarness(h);
  }, 120000);

  describe('Setup', () => {
    it('resolves a game mode id', async () => {
      const res = await timed(
        'resolve gamemode',
        'GET',
        '/gamemode/findall',
        () =>
          request(h.server)
            .get('/gamemode/findall')
            .query({ limit: 10, page: 1 })
            .set(h.authHeader(primary.accessToken)),
        [200],
      );

      expect(res.status).toBe(200);
      gameModeId = await resolveGameModeId(h, primary.accessToken);
      seedReady = Boolean(gameModeId);

      if (!seedReady) {
        // eslint-disable-next-line no-console
        console.warn(
          '[match-modules e2e] No gameModes seed found — match-create flow tests will be skipped.',
        );
      } else {
        expect(gameModeId).toBeDefined();
      }
    });
  });

  describe('MatchHistory APIs', () => {
    it('POST /match-history/create — success (join stub created)', async () => {
      if (!seedReady) {
        skipCase('create match (skipped — no gamemode seed)', 'POST', '/match-history/create');
        return;
      }
      roomId = h.cleanup.makeRoomId('mh-create');

      const res = await timed(
        'create match',
        'POST',
        '/match-history/create',
        () =>
          request(h.server)
            .post('/match-history/create')
            .set(h.authHeader(primary.accessToken))
            .send({
              room_id: roomId,
              game_mode: gameModeId,
              started_at: new Date().toISOString(),
              room_type: 0,
              isPrivateRoom: false,
            }),
        [200, 201],
      );

      matchId = res.body?.match_id ? String(res.body.match_id) : undefined;
      if (matchId) h.cleanup.trackMatch(matchId);

      expect(matchId).toBeDefined();
      expect(res.body?.message).toContain('created');
    });

    it('POST /match-history/create — unauthorized', async () => {
      const res = await timed(
        'create unauthorized',
        'POST',
        '/match-history/create',
        () =>
          request(h.server)
            .post('/match-history/create')
            .send({
              room_id: h.cleanup.makeRoomId('no-auth'),
              game_mode: gameModeId,
              started_at: new Date().toISOString(),
            }),
        [401],
      );

      expect(res.status).toBe(401);
    });

    it('POST /match-history/create — invalid body', async () => {
      const res = await timed(
        'create invalid body',
        'POST',
        '/match-history/create',
        () =>
          request(h.server)
            .post('/match-history/create')
            .set(h.authHeader(primary.accessToken))
            .send({ room_id: 'x' }),
        [400],
      );

      expect(res.status).toBe(400);
    });

    it('GET /match-history/find/:id — success', async () => {
      if (!matchId) {
        skipCase('find by id (skipped — no match)', 'GET', '/match-history/find/:id');
        return;
      }

      const res = await timed(
        'find by id',
        'GET',
        `/match-history/find/${matchId}`,
        () =>
          request(h.server)
            .get(`/match-history/find/${matchId}`)
            .set(h.authHeader(primary.accessToken)),
        [200],
      );

      expect(res.status).toBe(200);
    });

    it('GET /match-history/find/:id — invalid mongo id', async () => {
      const res = await timed(
        'find invalid id',
        'GET',
        '/match-history/find/not-a-mongo-id',
        () =>
          request(h.server)
            .get('/match-history/find/not-a-mongo-id')
            .set(h.authHeader(primary.accessToken)),
        [400],
      );

      expect(res.status).toBe(400);
    });

    it('GET /match-history/room/:id — success', async () => {
      if (!roomId) {
        skipCase('find by room (skipped — no match)', 'GET', '/match-history/room/:id');
        return;
      }

      const res = await timed(
        'find by room',
        'GET',
        `/match-history/room/${roomId}`,
        () =>
          request(h.server)
            .get(`/match-history/room/${roomId}`)
            .set(h.authHeader(primary.accessToken)),
        [200],
      );

      expect(res.status).toBe(200);
    });

    it('GET /match-history/room/:id — not found', async () => {
      const res = await timed(
        'room not found',
        'GET',
        '/match-history/room/does-not-exist-room',
        () =>
          request(h.server)
            .get('/match-history/room/does-not-exist-room')
            .set(h.authHeader(primary.accessToken)),
        [404],
      );

      expect(res.status).toBe(404);
    });

    it('PATCH /match-history/update/:id — success', async () => {
      if (!matchId) {
        skipCase('update match (skipped — no match)', 'PATCH', '/match-history/update/:id');
        return;
      }

      const res = await timed(
        'update match',
        'PATCH',
        `/match-history/update/${matchId}`,
        () =>
          request(h.server)
            .patch(`/match-history/update/${matchId}`)
            .set(h.authHeader(primary.accessToken))
            .send({ status: 1, ended_at: new Date().toISOString() }),
        [200],
      );

      expect(res.body?.status).toBe(true);
    });

    it('PATCH /match-history/update/:id — invalid mongo id', async () => {
      const res = await timed(
        'update invalid id',
        'PATCH',
        '/match-history/update/bad-id',
        () =>
          request(h.server)
            .patch('/match-history/update/bad-id')
            .set(h.authHeader(primary.accessToken))
            .send({ status: 1 }),
        [400],
      );

      expect(res.status).toBe(400);
    });
  });

  describe('MatchPlayerData APIs', () => {
    it('PATCH /match-player-data/update — settle success', async () => {
      if (!matchId) {
        skipCase('settle match (skipped — no match)', 'PATCH', '/match-player-data/update');
        return;
      }

      const res = await timed(
        'settle match',
        'PATCH',
        '/match-player-data/update',
        () =>
          request(h.server)
            .patch('/match-player-data/update')
            .set(h.authHeader(primary.accessToken))
            .send({
              match_id: matchId,
              is_master: true,
              position: 1,
              finished: true,
              finish_time_ms: 15000,
              xp: 10,
              coins: 5,
              drift_score: 200,
              top_speed: 180,
              nitro_usage: 1,
              crashes: 0,
              room_type: 0,
            }),
        [200],
      );

      expect(res.body?.status).toBe(true);
      expect(res.body?.already_settled).toBe(false);
      expect(res.body?.match_player_data_id).toBeDefined();
    });

    it('PATCH /match-player-data/update — idempotent second settle', async () => {
      if (!matchId) {
        skipCase('settle again (skipped — no match)', 'PATCH', '/match-player-data/update');
        return;
      }

      const res = await timed(
        'settle again',
        'PATCH',
        '/match-player-data/update',
        () =>
          request(h.server)
            .patch('/match-player-data/update')
            .set(h.authHeader(primary.accessToken))
            .send({
              match_id: matchId,
              position: 1,
              finished: true,
              finish_time_ms: 15000,
              xp: 10,
              coins: 5,
              drift_score: 200,
              top_speed: 180,
              nitro_usage: 1,
              crashes: 0,
            }),
        [200],
      );

      expect(res.body?.status).toBe(true);
      expect(res.body?.already_settled).toBe(true);
    });

    it('PATCH /match-player-data/update — settle without join stub', async () => {
      if (!seedReady) {
        skipCase(
          'settle without join (skipped — no gamemode seed)',
          'PATCH',
          '/match-player-data/update',
        );
        return;
      }

      const orphanRoom = h.cleanup.makeRoomId('orphan');
      const createRes = await timed(
        'create orphan match',
        'POST',
        '/match-history/create',
        () =>
          request(h.server)
            .post('/match-history/create')
            .set(h.authHeader(secondary.accessToken))
            .send({
              room_id: orphanRoom,
              game_mode: gameModeId,
              started_at: new Date().toISOString(),
              room_type: 0,
            }),
        [200, 201],
      );

      const orphanMatchId = createRes.body?.match_id
        ? String(createRes.body.match_id)
        : undefined;
      if (orphanMatchId) h.cleanup.trackMatch(orphanMatchId);
      expect(orphanMatchId).toBeDefined();

      const res = await timed(
        'settle without join',
        'PATCH',
        '/match-player-data/update',
        () =>
          request(h.server)
            .patch('/match-player-data/update')
            .set(h.authHeader(primary.accessToken))
            .send({
              match_id: orphanMatchId,
              position: 1,
              finished: true,
              finish_time_ms: 1000,
              xp: 1,
              coins: 1,
              drift_score: 1,
              top_speed: 100,
              nitro_usage: 0,
              crashes: 0,
            }),
        [404],
      );

      expect(res.status).toBe(404);
    });

    it('PATCH /match-player-data/update — missing match_id', async () => {
      const res = await timed(
        'settle missing match_id',
        'PATCH',
        '/match-player-data/update',
        () =>
          request(h.server)
            .patch('/match-player-data/update')
            .set(h.authHeader(primary.accessToken))
            .send({ position: 1 }),
        [400],
      );

      expect(res.status).toBe(400);
    });

    it('PATCH /match-player-data/update — unauthorized', async () => {
      const res = await timed(
        'settle unauthorized',
        'PATCH',
        '/match-player-data/update',
        () =>
          request(h.server)
            .patch('/match-player-data/update')
            .send({ match_id: matchId, position: 1 }),
        [401],
      );

      expect(res.status).toBe(401);
    });

    it('GET /match-player-data/user — success', async () => {
      const res = await timed(
        'list user matches',
        'GET',
        '/match-player-data/user',
        () =>
          request(h.server)
            .get('/match-player-data/user')
            .query({ room_type: 0, game_mode: 1 })
            .set(h.authHeader(primary.accessToken)),
        [200],
      );

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body?.data)).toBe(true);
    });

    it('GET /match-player-data/user — missing required query', async () => {
      const res = await timed(
        'user missing query',
        'GET',
        '/match-player-data/user',
        () =>
          request(h.server)
            .get('/match-player-data/user')
            .set(h.authHeader(primary.accessToken)),
        [400],
      );

      expect(res.status).toBe(400);
    });

    it('GET /match-player-data/user-stats — success', async () => {
      const res = await timed(
        'user stats',
        'GET',
        '/match-player-data/user-stats',
        () =>
          request(h.server)
            .get('/match-player-data/user-stats')
            .query({ game_mode: 1, season: 0 })
            .set(h.authHeader(primary.accessToken)),
        [200],
      );

      expect(res.status).toBe(200);
      expect(res.body?.totalMatches).toBeDefined();
    });

    it('POST /match-player-data/generate-scoreboard — via match_id', async () => {
      if (!matchId) {
        skipCase(
          'generate scoreboard (skipped — no match)',
          'POST',
          '/match-player-data/generate-scoreboard',
        );
        return;
      }

      const res = await timed(
        'generate scoreboard',
        'POST',
        '/match-player-data/generate-scoreboard',
        () =>
          request(h.server)
            .post('/match-player-data/generate-scoreboard')
            .set(h.authHeader(primary.accessToken))
            .send({
              match_id: matchId,
              drift_score: 250,
              longest_drift_sec: 4,
              peak_speed: 190,
              win_streak: 0,
              is_first_match_of_day: false,
            }),
        [200, 404],
      );

      expect(okStatus(res.status, [200, 404])).toBe(true);
    });

    it('POST /match-player-data/generate-scoreboard — invalid body', async () => {
      const res = await timed(
        'scoreboard invalid body',
        'POST',
        '/match-player-data/generate-scoreboard',
        () =>
          request(h.server)
            .post('/match-player-data/generate-scoreboard')
            .set(h.authHeader(primary.accessToken))
            .send({ drift_score: -1 }),
        [400],
      );

      expect(res.status).toBe(400);
    });
  });
});
