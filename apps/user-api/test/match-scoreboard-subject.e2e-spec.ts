/**
 * GET /match-player-data/scoreboard — subject playerId status highlight.
 *
 * Run: npx jest --config ./test/jest-e2e.json --runInBand --testPathPatterns=match-scoreboard-subject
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
  status: string;
  drift_score: number;
};

function mongoIdFromToken(accessToken: string): string {
  const payload = JSON.parse(
    Buffer.from(accessToken.split('.')[1], 'base64url').toString('utf8'),
  );
  return String(payload.user_id);
}

describe('Scoreboard subject playerId (e2e)', () => {
  let h: E2eHarness;
  let owner: GuestSession;
  let viewer: GuestSession;
  let third: GuestSession;
  let ownerPlayerId: string;
  let viewerPlayerId: string;
  let thirdPlayerId: string;
  let ownerName: string;
  let viewerName: string;
  let thirdName: string;
  let eliminateModeId: string;

  beforeAll(async () => {
    h = await createE2eHarness();
    const run = `sbsub-${Date.now()}`;
    owner = await h.auth(`${run}-owner`);
    viewer = await h.auth(`${run}-viewer`);
    third = await h.auth(`${run}-third`);

    const profiles = await Promise.all(
      [owner, viewer, third].map(async (s) => {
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
    [ownerName, viewerName, thirdName] = profiles.map((p) => p.name);
    [ownerPlayerId, viewerPlayerId, thirdPlayerId] = profiles.map(
      (p) => p.playerId,
    );
    expect(ownerPlayerId && viewerPlayerId && thirdPlayerId).toBeTruthy();

    const mode = await h.connection
      .collection('gameModes')
      .findOne({ identity: 'Eliminate' }, { projection: { _id: 1 } });
    expect(mode?._id).toBeTruthy();
    eliminateModeId = String(mode!._id);
  }, 120000);

  afterAll(async () => {
    await closeHarness(h);
  }, 60000);

  function statusCount(rows: BoardRow[]) {
    return rows.filter((r) => r.status && r.status !== '').length;
  }

  it('caller without playerId and viewer with owner playerId each get exactly one status', async () => {
    const roomId = h.cleanup.makeRoomId(`subj-${Date.now()}`);

    const create = await request(h.server)
      .post('/match-history/create')
      .set(h.authHeader(owner.accessToken))
      .send({
        room_id: roomId,
        game_mode: eliminateModeId,
        started_at: new Date().toISOString(),
        room_type: RoomType.ONLINE_ROOM,
        isPrivateRoom: false,
      });
    expect([200, 201]).toContain(create.status);
    const matchId = String(create.body.match_id);
    h.cleanup.trackMatch(matchId);

    for (const s of [viewer, third]) {
      const join = await request(h.server)
        .post('/match-history/create')
        .set(h.authHeader(s.accessToken))
        .send({
          room_id: roomId,
          game_mode: eliminateModeId,
          started_at: new Date().toISOString(),
          room_type: RoomType.ONLINE_ROOM,
          isPrivateRoom: false,
        });
      expect(String(join.body.match_id)).toBe(matchId);
    }

    const lobby = [
      {
        player_name: ownerName,
        playerId: ownerPlayerId,
        drift_score: 5200,
        peak_drift_speed: 140,
        longest_drift_time: 11,
        equipped_avatar: 1,
        equipped_avatarFrame: 1,
      },
      {
        player_name: viewerName,
        playerId: viewerPlayerId,
        drift_score: 4100,
        peak_drift_speed: 125,
        longest_drift_time: 9,
        equipped_avatar: 2,
        equipped_avatarFrame: 2,
      },
      {
        player_name: thirdName,
        playerId: thirdPlayerId,
        drift_score: 1800,
        peak_drift_speed: 90,
        longest_drift_time: 5,
        equipped_avatar: 3,
        equipped_avatarFrame: 3,
      },
      {
        player_name: 'BotX',
        playerId: 'AI',
        drift_score: 500,
        peak_drift_speed: 40,
        longest_drift_time: 1,
        equipped_avatar: 0,
        equipped_avatarFrame: 0,
      },
    ];

    // Settle all three so each has dnf/place context
    const settles = [
      {
        token: third.accessToken,
        body: {
          position: 3,
          dnf_reason: 0,
          drift_score: 1800,
          peak_drift_speed: 90,
          longest_drift_time: 5,
          players: lobby,
        },
      },
      {
        token: viewer.accessToken,
        body: {
          position: 2,
          dnf_reason: 0,
          drift_score: 4100,
          peak_drift_speed: 125,
          longest_drift_time: 9,
          players: lobby,
        },
      },
      {
        token: owner.accessToken,
        body: {
          position: 1,
          dnf_reason: 0,
          drift_score: 5200,
          peak_drift_speed: 140,
          longest_drift_time: 11,
          players: lobby,
        },
      },
    ];
    for (const s of settles) {
      const res = await request(h.server)
        .patch('/match-player-data/update')
        .set(h.authHeader(s.token))
        .send({ match_id: matchId, finish_time: 90, ...s.body });
      expect(res.status).toBe(200);
    }

    // 1) Owner calls without playerId → status on owner only (WIN)
    const asOwner = await request(h.server)
      .get('/match-player-data/scoreboard')
      .query({ match_id: matchId })
      .set(h.authHeader(owner.accessToken));
    expect(asOwner.status).toBe(200);
    const ownerBoard = (asOwner.body?.data ?? []) as BoardRow[];
    expect(ownerBoard).toHaveLength(4);
    expect(statusCount(ownerBoard)).toBe(1);
    expect(ownerBoard.find((r) => r.playerId === ownerPlayerId)?.status).toBe(
      'WIN',
    );
    expect(
      ownerBoard.filter((r) => r.playerId !== ownerPlayerId).every((r) => r.status === ''),
    ).toBe(true);

    // 2) Viewer calls without playerId → viewer row only (ELIMINATED place 2)
    const asViewerSelf = await request(h.server)
      .get('/match-player-data/scoreboard')
      .query({ match_id: matchId })
      .set(h.authHeader(viewer.accessToken));
    expect(asViewerSelf.status).toBe(200);
    const viewerSelfBoard = (asViewerSelf.body?.data ?? []) as BoardRow[];
    expect(statusCount(viewerSelfBoard)).toBe(1);
    expect(
      viewerSelfBoard.find((r) => r.playerId === viewerPlayerId)?.status,
    ).toBe('ELIMINATED');
    expect(
      viewerSelfBoard
        .filter((r) => r.playerId !== viewerPlayerId)
        .every((r) => r.status === ''),
    ).toBe(true);

    // 3) Viewer opens owner's history → playerId=owner → owner WIN, not viewer
    const asViewerOfOwner = await request(h.server)
      .get('/match-player-data/scoreboard')
      .query({ match_id: matchId, playerId: ownerPlayerId })
      .set(h.authHeader(viewer.accessToken));
    expect(asViewerOfOwner.status).toBe(200);
    const friendBoard = (asViewerOfOwner.body?.data ?? []) as BoardRow[];
    expect(statusCount(friendBoard)).toBe(1);
    expect(friendBoard.find((r) => r.playerId === ownerPlayerId)?.status).toBe(
      'WIN',
    );
    expect(
      friendBoard.find((r) => r.playerId === viewerPlayerId)?.status,
    ).toBe('');
    expect(friendBoard.find((r) => r.playerId === 'AI')?.status).toBe('');

    // 4) Owner views third's subject → third ELIMINATED only
    const asOwnerOfThird = await request(h.server)
      .get('/match-player-data/scoreboard')
      .query({ match_id: matchId, playerId: thirdPlayerId })
      .set(h.authHeader(owner.accessToken));
    expect(asOwnerOfThird.status).toBe(200);
    const thirdBoard = (asOwnerOfThird.body?.data ?? []) as BoardRow[];
    expect(statusCount(thirdBoard)).toBe(1);
    expect(thirdBoard.find((r) => r.playerId === thirdPlayerId)?.status).toBe(
      'ELIMINATED',
    );
    expect(thirdBoard.find((r) => r.playerId === ownerPlayerId)?.status).toBe(
      '',
    );

    // eslint-disable-next-line no-console
    console.log(
      JSON.stringify(
        {
          matchId,
          ownerPlayerId,
          viewerPlayerId,
          thirdPlayerId,
          asOwner: ownerBoard.map((r) => ({
            playerId: r.playerId,
            status: r.status,
            pos: r.position,
          })),
          viewerSelf: viewerSelfBoard.map((r) => ({
            playerId: r.playerId,
            status: r.status,
          })),
          viewerLookingAtOwner: friendBoard.map((r) => ({
            playerId: r.playerId,
            status: r.status,
          })),
          ownerLookingAtThird: thirdBoard.map((r) => ({
            playerId: r.playerId,
            status: r.status,
          })),
        },
        null,
        2,
      ),
    );
  }, 180000);
});
