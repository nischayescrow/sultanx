/**
 * Multi-player Eliminate scoreboard flow simulation (local e2e harness).
 *
 * Simulates: 3 guests join one match → mid-match overwrite settles → final settle → GET scoreboard.
 * Run: npx jest --config ./test/jest-e2e.json --runInBand --testPathPatterns=match-scoreboard-flow.sim
 */
import request from 'supertest';
import { Types } from 'mongoose';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';
import { RoomType } from '../src/modules/match-player-data/schemas/match-players-data.schema';

type BoardRow = {
  position: number;
  playerId: string;
  first_name: string;
  drift_score: number;
  peak_drift_speed: number;
  longest_drift_time: number;
  equipped_avatar: number;
  equipped_avatarFrame: number;
  status: string;
};

function mongoIdFromToken(accessToken: string): string {
  const payload = JSON.parse(
    Buffer.from(accessToken.split('.')[1], 'base64url').toString('utf8'),
  );
  return String(payload.user_id);
}

describe('Scoreboard multi-player flow simulation (e2e)', () => {
  let h: E2eHarness;
  let p1: GuestSession;
  let p2: GuestSession;
  let p3: GuestSession;
  let n1: string;
  let n2: string;
  let n3: string;
  let id1: string;
  let id2: string;
  let id3: string;
  let eliminateModeId: string;

  beforeAll(async () => {
    h = await createE2eHarness();
    const run = `sbflow-${Date.now()}`;
    p1 = await h.auth(`${run}-a`);
    p2 = await h.auth(`${run}-b`);
    p3 = await h.auth(`${run}-c`);

    const profiles = await Promise.all(
      [p1, p2, p3].map(async (s) => {
        const id = mongoIdFromToken(s.accessToken);
        const u = await h.connection.collection('users').findOne(
          { _id: new Types.ObjectId(id) },
          { projection: { firstName: 1, playerId: 1 } },
        );
        return {
          name: String(u?.firstName ?? ''),
          playerId: String(u?.playerId ?? ''),
        };
      }),
    );
    [n1, n2, n3] = profiles.map((p) => p.name);
    [id1, id2, id3] = profiles.map((p) => p.playerId);
    expect(n1 && n2 && n3).toBeTruthy();
    expect(id1 && id2 && id3).toBeTruthy();

    const mode = await h.connection
      .collection('gameModes')
      .findOne({ identity: 'Eliminate' }, { projection: { _id: 1 } });
    expect(mode?._id).toBeTruthy();
    eliminateModeId = String(mode!._id);
  }, 120000);

  afterAll(async () => {
    await closeHarness(h);
  }, 60000);

  function lobbyRows(
    rows: Array<{
      name: string;
      playerId: string;
      dp: number;
      peak: number;
      longest: number;
      avatar: number;
      frame: number;
    }>,
  ) {
    return rows.map((r) => ({
      player_name: r.name,
      playerId: r.playerId,
      drift_score: r.dp,
      peak_drift_speed: r.peak,
      longest_drift_time: r.longest,
      equipped_avatar: r.avatar,
      equipped_avatarFrame: r.frame,
    }));
  }

  async function joinMatch(token: string, roomId: string) {
    const res = await request(h.server)
      .post('/match-history/create')
      .set(h.authHeader(token))
      .send({
        room_id: roomId,
        game_mode: eliminateModeId,
        started_at: new Date().toISOString(),
        room_type: RoomType.ONLINE_ROOM,
        isPrivateRoom: false,
      });
    expect([200, 201]).toContain(res.status);
    const matchId = String(res.body.match_id);
    h.cleanup.trackMatch(matchId);
    return matchId;
  }

  async function settle(
    token: string,
    matchId: string,
    body: Record<string, unknown>,
  ) {
    const res = await request(h.server)
      .patch('/match-player-data/update')
      .set(h.authHeader(token))
      .send({ match_id: matchId, ...body });
    return res;
  }

  async function getBoard(token: string, matchId: string) {
    const res = await request(h.server)
      .get('/match-player-data/scoreboard')
      .query({ match_id: matchId })
      .set(h.authHeader(token));
    expect(res.status).toBe(200);
    return (res.body?.data ?? []) as BoardRow[];
  }

  it('Eliminate 3-player: mid overwrite → final board sort/status/positions', async () => {
    const roomId = h.cleanup.makeRoomId(`elim-3p-${Date.now()}`);

    // All three join same room/match
    const matchId = await joinMatch(p1.accessToken, roomId);
    expect(await joinMatch(p2.accessToken, roomId)).toBe(matchId);
    expect(await joinMatch(p3.accessToken, roomId)).toBe(matchId);

    // Before any settle → empty scoreboard
    const empty = await getBoard(p1.accessToken, matchId);
    expect(empty).toEqual([]);

    // --- Mid-match: P3 eliminated first (lowest DP), others still "playing" ---
    const midLobby = lobbyRows([
      { name: n1, playerId: id1, dp: 3200, peak: 110, longest: 8, avatar: 1, frame: 10 },
      { name: n2, playerId: id2, dp: 4100, peak: 125, longest: 9, avatar: 2, frame: 11 },
      { name: n3, playerId: id3, dp: 1800, peak: 90, longest: 5.2, avatar: 3, frame: 12 },
    ]);

    const midSettle = await settle(p3.accessToken, matchId, {
      position: 3,
      finish_time: 60,
      dnf_reason: 0,
      drift_score: 1800,
      peak_drift_speed: 90,
      longest_drift_time: 5.2,
      players: midLobby,
    });
    expect(midSettle.status).toBe(200);
    expect(midSettle.body.message).toBe('Match settled successfully');
    expect(midSettle.body.players).toHaveLength(3);
    expect(midSettle.body.players[2]).toMatchObject({
      player_name: n3,
      playerId: id3,
      equipped_avatar: 3,
      equipped_avatarFrame: 12,
    });

    const midBoardP3 = await getBoard(p3.accessToken, matchId);
    expect(midBoardP3.map((r) => r.position)).toEqual([1, 2, 3]);
    expect(midBoardP3.map((r) => r.playerId)).toEqual([id2, id1, id3]);
    expect(midBoardP3.map((r) => r.first_name)).toEqual([n2, n1, n3]); // DP desc
    expect(midBoardP3[0].status).toBe('');
    expect(midBoardP3[1].status).toBe('');
    expect(midBoardP3[2].status).toBe('ELIMINATED'); // finished, place 3

    // P1 viewing mid board — matched by playerId
    const midBoardP1 = await getBoard(p1.accessToken, matchId);
    const p1RowMid = midBoardP1.find((r) => r.playerId === id1)!;
    expect(p1RowMid.position).toBe(2);
    // Edge: viewer not yet settled still gets status from join stub dnf=0 + sorted place
    expect(p1RowMid.status).toBe('ELIMINATED');

    // --- P2 quits while match continues (dnf=2) → overwrite with updated lobby ---
    const afterQuitLobby = lobbyRows([
      { name: n1, playerId: id1, dp: 4500, peak: 130, longest: 10, avatar: 1, frame: 10 },
      { name: n2, playerId: id2, dp: 4100, peak: 125, longest: 9, avatar: 2, frame: 11 },
      { name: n3, playerId: id3, dp: 1800, peak: 90, longest: 5.2, avatar: 3, frame: 12 },
    ]);

    const quitSettle = await settle(p2.accessToken, matchId, {
      position: 2,
      finish_time: 45,
      dnf_reason: 2,
      drift_score: 4100,
      peak_drift_speed: 125,
      longest_drift_time: 9,
      players: afterQuitLobby,
    });
    expect(quitSettle.status).toBe(200);

    const boardAfterQuit = await getBoard(p2.accessToken, matchId);
    expect(boardAfterQuit.map((r) => r.first_name)).toEqual([n1, n2, n3]);
    expect(boardAfterQuit.find((r) => r.playerId === id2)?.status).toBe(
      'LOSS',
    ); // dnf>0
    expect(boardAfterQuit.find((r) => r.playerId === id1)?.status).toBe('');
    expect(boardAfterQuit.find((r) => r.playerId === id3)?.status).toBe('');

    // --- Final: P1 finishes as winner (highest DP) ---
    const finalLobby = lobbyRows([
      { name: n1, playerId: id1, dp: 5200, peak: 140, longest: 11, avatar: 1, frame: 10 },
      { name: n2, playerId: id2, dp: 4100, peak: 125, longest: 9, avatar: 2, frame: 11 },
      { name: n3, playerId: id3, dp: 1800, peak: 90, longest: 5.2, avatar: 3, frame: 12 },
    ]);

    const finalSettle = await settle(p1.accessToken, matchId, {
      position: 1,
      finish_time: 120,
      dnf_reason: 0,
      drift_score: 5200,
      peak_drift_speed: 140,
      longest_drift_time: 11,
      players: finalLobby,
    });
    expect(finalSettle.status).toBe(200);
    expect(finalSettle.body.players[0].drift_score).toBe(5200);
    expect(finalSettle.body.players[0].playerId).toBe(id1);

    // Final board from each perspective
    const finalP1 = await getBoard(p1.accessToken, matchId);
    const finalP2 = await getBoard(p2.accessToken, matchId);
    const finalP3 = await getBoard(p3.accessToken, matchId);

    expect(finalP1.map((r) => r.position)).toEqual([1, 2, 3]);
    expect(finalP1.map((r) => r.playerId)).toEqual([id1, id2, id3]);
    expect(finalP1.map((r) => r.first_name)).toEqual([n1, n2, n3]);
    expect(finalP1.map((r) => r.drift_score)).toEqual([5200, 4100, 1800]);

    expect(finalP1.find((r) => r.playerId === id1)?.status).toBe('WIN');
    expect(finalP1.find((r) => r.playerId === id2)?.status).toBe('');
    expect(finalP1.find((r) => r.playerId === id3)?.status).toBe('');

    expect(finalP2.find((r) => r.playerId === id2)?.status).toBe('LOSS');
    expect(finalP3.find((r) => r.playerId === id3)?.status).toBe(
      'ELIMINATED',
    );

    // Tie-break: same DP → higher peak wins place
    const tieRoom = h.cleanup.makeRoomId(`elim-tie-${Date.now()}`);
    const tieMatch = await joinMatch(p1.accessToken, tieRoom);
    await joinMatch(p2.accessToken, tieRoom);

    const tieLobby = lobbyRows([
      { name: n1, playerId: id1, dp: 3000, peak: 100, longest: 5, avatar: 1, frame: 1 },
      { name: n2, playerId: id2, dp: 3000, peak: 150, longest: 5, avatar: 2, frame: 2 },
    ]);
    await settle(p1.accessToken, tieMatch, {
      position: 2,
      finish_time: 60,
      dnf_reason: 0,
      drift_score: 3000,
      peak_drift_speed: 100,
      players: tieLobby,
    });
    await settle(p2.accessToken, tieMatch, {
      position: 1,
      finish_time: 60,
      dnf_reason: 0,
      drift_score: 3000,
      peak_drift_speed: 150,
      players: tieLobby,
    });

    const tieBoard = await getBoard(p2.accessToken, tieMatch);
    expect(tieBoard[0].playerId).toBe(id2); // higher peak
    expect(tieBoard[0].first_name).toBe(n2);
    expect(tieBoard[0].position).toBe(1);
    expect(tieBoard[1].playerId).toBe(id1);
    expect(tieBoard[1].first_name).toBe(n1);
    expect(tieBoard[1].position).toBe(2);
    expect(tieBoard[0].status).toBe('WIN');

    // DriftDual without players rejected
    const dd = await h.connection
      .collection('gameModes')
      .findOne({ identity: 'DriftDual' }, { projection: { _id: 1 } });
    if (dd?._id) {
      const ddRoom = h.cleanup.makeRoomId(`dd-req-${Date.now()}`);
      const ddCreate = await request(h.server)
        .post('/match-history/create')
        .set(h.authHeader(p1.accessToken))
        .send({
          room_id: ddRoom,
          game_mode: String(dd._id),
          started_at: new Date().toISOString(),
          room_type: RoomType.ONLINE_ROOM,
          isPrivateRoom: false,
        });
      const ddMatch = String(ddCreate.body.match_id);
      h.cleanup.trackMatch(ddMatch);
      const rejected = await settle(p1.accessToken, ddMatch, {
        position: 1,
        dnf_reason: 0,
        drift_score: 100,
      });
      expect(rejected.status).toBe(400);
    }
  }, 180000);
});
