/**
 * Ranked settles add positive RankXP to the member's crew score and
 * the seasonal crew leaderboard. Local in-process harness only.
 */
import { Types } from 'mongoose';
import request from 'supertest';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';
import { RoomType } from '../src/modules/match-player-data/schemas/match-players-data.schema';
import { RankedMode } from '../src/modules/rank-config/types/rank-xp.types';

const CONFIG_CACHE_KEY = 'crewConfig:active';

type Player = GuestSession & { mongoId: string };

type CrewBody = {
  id: string;
  score: number;
  seasonRank: number | null;
  contributors: { score: number; isMe: boolean; role: string }[];
};

function mongoIdFromJwt(token: string): string {
  const payload = JSON.parse(
    Buffer.from(token.split('.')[1], 'base64url').toString('utf8'),
  ) as { user_id?: string };
  return String(payload.user_id ?? '');
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('Crew score from ranked RankXP (local e2e)', () => {
  let h: E2eHarness;
  let gameModeId: string;
  let originalCap = 0;
  const crewIds: string[] = [];

  beforeAll(async () => {
    h = await createE2eHarness();
    const mode = await h.connection.collection('gameModes').findOne({
      identity: RankedMode.DRIFT_DUEL,
    });
    if (!mode?._id) {
      throw new Error('DriftDual game mode is not seeded in local Mongo');
    }
    gameModeId = String(mode._id);

    const config = await h.connection.collection('crew-configs').findOne({
      status: 'active',
    });
    originalCap =
      typeof config?.memberSeasonRankXpCap === 'number'
        ? config.memberSeasonRankXpCap
        : 0;
  }, 120000);

  afterAll(async () => {
    if (!h) return;
    await setCap(originalCap);
    await deleteCrews();
    await closeHarness(h);
  });

  async function setCap(cap: number): Promise<void> {
    await h.connection.collection('crew-configs').updateOne(
      { status: 'active' },
      { $set: { memberSeasonRankXpCap: cap } },
    );
    await h.redis.del(CONFIG_CACHE_KEY);
  }

  async function deleteCrews(): Promise<void> {
    if (crewIds.length === 0) return;
    const ids = crewIds
      .filter((id) => Types.ObjectId.isValid(id))
      .map((id) => new Types.ObjectId(id));
    await Promise.all([
      h.connection.collection('crews').deleteMany({ _id: { $in: ids } }),
      h.connection.collection('crew-members').deleteMany({
        crewId: { $in: ids },
      }),
      h.connection.collection('crew-join-requests').deleteMany({
        crewId: { $in: ids },
      }),
      h.connection.collection('crew-season-scores').deleteMany({
        crewId: { $in: ids },
      }),
    ]);
  }

  async function login(label: string): Promise<Player> {
    const session = await h.auth(label);
    const mongoId = mongoIdFromJwt(session.accessToken);
    h.cleanup.trackUser(mongoId);
    return { ...session, mongoId };
  }

  async function createCrew(player: Player): Promise<string> {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const tag = Math.random()
        .toString(36)
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '')
        .slice(0, 4)
        .padEnd(4, 'Q');
      const res = await request(h.server)
        .post('/crew')
        .set(h.authHeader(player.accessToken))
        .send({
          name: `Score ${tag}`,
          tag,
          emblemId: 1,
          visibility: 0,
        });
      if (res.status === 201) {
        const id = String(res.body.data.id);
        crewIds.push(id);
        return id;
      }
    }
    throw new Error('Could not create a crew with a free tag');
  }

  async function addMember(crewId: string, player: Player): Promise<void> {
    await h.connection.collection('crew-members').insertOne({
      crewId: new Types.ObjectId(crewId),
      userId: new Types.ObjectId(player.mongoId),
      role: 2,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await h.connection.collection('crews').updateOne(
      { _id: new Types.ObjectId(crewId) },
      { $inc: { memberCount: 1 } },
    );
  }

  async function settle(
    player: Player,
    position: number,
    dnfReason = 0,
  ): Promise<{ status: number; message?: string }> {
    const created = await request(h.server)
      .post('/match-history/create')
      .set(h.authHeader(player.accessToken))
      .send({
        room_id: h.cleanup.makeRoomId(Math.random().toString(36).slice(2, 10)),
        game_mode: gameModeId,
        started_at: new Date().toISOString(),
        room_type: RoomType.ONLINE_ROOM,
      });
    const matchId = created.body?.match_id
      ? String(created.body.match_id)
      : '';
    if (matchId) h.cleanup.trackMatch(matchId);
    if (created.status !== 201 || !matchId) {
      throw new Error(
        `Match create failed: ${created.status} ${JSON.stringify(created.body)}`,
      );
    }

    const settled = await request(h.server)
      .patch('/match-player-data/update')
      .set(h.authHeader(player.accessToken))
      .send({
        match_id: matchId,
        position,
        finish_time: 90,
        drift_score: 4000,
        peak_drift_speed: 160,
        longest_drift_time: 8,
        highest_single_drift_score: 8000,
        dnf_reason: dnfReason,
        players: [
          {
            player_name: 'Racer',
            playerId: player.userId,
            drift_score: 4000,
            peak_drift_speed: 160,
            longest_drift_time: 8,
            equipped_avatar: 1,
            equipped_avatarFrame: 1,
          },
        ],
      });

    return { status: settled.status, message: settled.body?.message };
  }

  async function crewOf(player: Player, crewId: string): Promise<CrewBody> {
    const res = await request(h.server)
      .get(`/crew/${crewId}`)
      .set(h.authHeader(player.accessToken));
    if (res.status !== 200) {
      throw new Error(
        `GET crew failed: ${res.status} ${JSON.stringify(res.body)}`,
      );
    }
    return res.body.data as CrewBody;
  }

  async function waitForCrew(
    player: Player,
    crewId: string,
    ready: (crew: CrewBody) => boolean,
  ): Promise<CrewBody> {
    let last: CrewBody | undefined;
    for (let i = 0; i < 25; i += 1) {
      last = await crewOf(player, crewId);
      if (ready(last)) return last;
      await sleep(200);
    }
    throw new Error(`Crew score did not update: ${JSON.stringify(last)}`);
  }

  it('ranks two crews from member RankXP and honors the per-member cap', async () => {
    await setCap(0);

    const leaderA = await login('leader-a');
    const memberA = await login('member-a');
    const leaderB = await login('leader-b');
    const outsider = await login('outsider');

    const crewA = await createCrew(leaderA);
    const crewB = await createCrew(leaderB);
    await addMember(crewA, memberA);

    for (const player of [leaderA, memberA, leaderB]) {
      const win = await settle(player, 1);
      expect(win.status).toBe(200);
      expect(win.message).toContain('settled');
    }

    const scoredA = await waitForCrew(
      leaderA,
      crewA,
      (crew) => crew.score > 0 && crew.contributors.length >= 2,
    );
    const scoredB = await waitForCrew(leaderB, crewB, (crew) => crew.score > 0);

    expect(scoredA.score).toBeGreaterThan(scoredB.score);
    expect(scoredA.seasonRank).toBeLessThan(scoredB.seasonRank ?? Number.MAX_SAFE_INTEGER);
    expect(scoredA.contributors.reduce((sum, row) => sum + row.score, 0)).toBe(
      scoredA.score,
    );
    expect(scoredA.contributors.some((row) => row.isMe)).toBe(true);

    const asMember = await crewOf(memberA, crewA);
    expect(asMember.score).toBe(scoredA.score);
    expect(asMember.contributors.filter((row) => row.isMe)).toHaveLength(1);
    const memberScore = asMember.contributors.find((row) => row.isMe)?.score ?? 0;
    expect(memberScore).toBeGreaterThan(0);

    const outside = await settle(outsider, 1);
    expect(outside.status).toBe(200);
    expect((await crewOf(leaderA, crewA)).score).toBe(scoredA.score);
    expect((await crewOf(leaderB, crewB)).score).toBe(scoredB.score);

    await addMember(crewA, outsider);
    expect((await crewOf(leaderA, crewA)).score).toBe(scoredA.score);
    const removed = await request(h.server)
      .patch(`/crew/${crewA}`)
      .set(h.authHeader(leaderA.accessToken))
      .send({ playerId: outsider.userId, memberAction: 2 });
    expect(removed.status).toBe(200);
    expect((await crewOf(leaderA, crewA)).score).toBe(scoredA.score);

    const limit = 100;
    const pageA = Math.floor(((scoredA.seasonRank ?? 1) - 1) / limit);
    const board = await request(h.server)
      .get('/crew/leaderboard')
      .query({ limit, page: pageA })
      .set(h.authHeader(leaderA.accessToken));
    expect(board.status).toBe(200);
    expect(board.body.data.season.seasonId).toEqual(expect.any(Number));

    const rows = board.body.data.rows as {
      id: string;
      rank: number;
      score: number;
      isMine: boolean;
    }[];
    for (let i = 1; i < rows.length; i += 1) {
      expect(rows[i - 1].score).toBeGreaterThanOrEqual(rows[i].score);
    }

    const rowA = rows.find((row) => row.id === crewA);
    expect(rowA).toEqual(
      expect.objectContaining({
        isMine: true,
        score: scoredA.score,
        rank: scoredA.seasonRank,
      }),
    );

    const pageB = Math.floor(((scoredB.seasonRank ?? 1) - 1) / limit);
    const boardB = await request(h.server)
      .get('/crew/leaderboard')
      .query({ limit, page: pageB })
      .set(h.authHeader(leaderB.accessToken));
    expect(boardB.status).toBe(200);
    const rowsB = boardB.body.data.rows as {
      id: string;
      score: number;
      rank: number;
      isMine: boolean;
    }[];
    const rowB = rowsB.find((row) => row.id === crewB);
    expect(rowB).toEqual(
      expect.objectContaining({
        isMine: true,
        score: scoredB.score,
        rank: scoredB.seasonRank,
      }),
    );
    expect(rowA!.rank).toBeLessThan(rowB!.rank);

    const loss = await settle(memberA, 2, 2);
    expect(loss.status).toBe(200);
    const afterLoss = await crewOf(memberA, crewA);
    const memberAfterLoss =
      afterLoss.contributors.find((row) => row.isMe)?.score ?? 0;
    expect(afterLoss.score).toBeLessThan(scoredA.score);
    expect(afterLoss.score).toBeGreaterThanOrEqual(0);
    expect(memberAfterLoss).toBeGreaterThanOrEqual(0);
    expect(afterLoss.score - scoredA.score).toBe(memberAfterLoss - memberScore);
    expect(memberAfterLoss).toBeLessThan(memberScore);

    await setCap(memberAfterLoss);
    const capped = await settle(memberA, 1);
    expect(capped.status).toBe(200);
    const atCap = await crewOf(memberA, crewA);
    expect(atCap.contributors.find((row) => row.isMe)?.score).toBe(
      memberAfterLoss,
    );
    expect(atCap.score).toBe(afterLoss.score);

    await setCap(memberAfterLoss + 1);
    const partial = await settle(memberA, 1);
    expect(partial.status).toBe(200);
    const clipped = await waitForCrew(
      memberA,
      crewA,
      (crew) =>
        (crew.contributors.find((row) => row.isMe)?.score ?? 0) ===
        memberAfterLoss + 1,
    );
    expect(clipped.score).toBe(atCap.score + 1);

    let fallen = await crewOf(leaderA, crewA);
    for (let i = 0; i < 60 && fallen.score > 0; i += 1) {
      const who = i % 2 === 0 ? memberA : leaderA;
      const quit = await settle(who, 2, 2);
      expect(quit.status).toBe(200);
      const next = await crewOf(leaderA, crewA);
      expect(next.score).toBeGreaterThanOrEqual(0);
      expect(next.score).toBeLessThanOrEqual(fallen.score);
      fallen = next;
    }
    expect(fallen.score).toBe(0);

    const stuck = await settle(memberA, 2, 2);
    expect(stuck.status).toBe(200);
    const stillZero = await crewOf(leaderA, crewA);
    expect(stillZero.score).toBe(0);

    const liveB = await crewOf(leaderB, crewB);
    expect(liveB.score).toBeGreaterThan(0);
    expect(stillZero.seasonRank ?? 0).toBeGreaterThan(liveB.seasonRank ?? 0);

    const fallenPage = Math.floor(((stillZero.seasonRank ?? 1) - 1) / limit);
    const fallenBoard = await request(h.server)
      .get('/crew/leaderboard')
      .query({ limit, page: fallenPage })
      .set(h.authHeader(leaderA.accessToken));
    expect(fallenBoard.status).toBe(200);
    const fallenRow = (
      fallenBoard.body.data.rows as { id: string; score: number; rank: number }[]
    ).find((row) => row.id === crewA);
    expect(fallenRow).toEqual(
      expect.objectContaining({
        score: 0,
        rank: stillZero.seasonRank,
      }),
    );
    expect(fallenRow!.rank).toBeGreaterThan(liveB.seasonRank ?? 0);
  }, 180000);
});
