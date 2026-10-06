/**
 * Pre-deployment audit: several crews, several members, score and leaderboard.
 * Local in-process harness only.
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

type Player = GuestSession & { mongoId: string; label: string };

type CrewBody = {
  id: string;
  score: number;
  seasonRank: number | null;
  contributors: { score: number; isMe: boolean; role: string }[];
};

type Check = { name: string; pass: boolean; detail: string };

function mongoIdFromJwt(token: string): string {
  const payload = JSON.parse(
    Buffer.from(token.split('.')[1], 'base64url').toString('utf8'),
  ) as { user_id?: string };
  return String(payload.user_id ?? '');
}

describe('Crew score audit (local, multi-crew)', () => {
  let h: E2eHarness;
  let gameModeId: string;
  let originalCap = 0;
  const crewIds: string[] = [];
  const checks: Check[] = [];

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

  function check(name: string, pass: boolean, detail: string): void {
    checks.push({ name, pass, detail });
  }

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
      h.connection.collection('crew-members').deleteMany({ crewId: { $in: ids } }),
      h.connection
        .collection('crew-join-requests')
        .deleteMany({ crewId: { $in: ids } }),
      h.connection
        .collection('crew-season-scores')
        .deleteMany({ crewId: { $in: ids } }),
    ]);
  }

  async function login(label: string): Promise<Player> {
    const session = await h.auth(label);
    const mongoId = mongoIdFromJwt(session.accessToken);
    h.cleanup.trackUser(mongoId);
    return { ...session, mongoId, label };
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
        .send({ name: `Audit ${tag}`, tag, emblemId: 1, visibility: 0 });
      if (res.status === 201) {
        const id = String(res.body.data.id);
        crewIds.push(id);
        return id;
      }
    }
    throw new Error('Could not create a crew with a free tag');
  }

  async function addMember(
    crewId: string,
    player: Player,
    role: number,
  ): Promise<void> {
    await h.connection.collection('crew-members').insertOne({
      crewId: new Types.ObjectId(crewId),
      userId: new Types.ObjectId(player.mongoId),
      role,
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
    options: {
      position?: number;
      dnfReason?: number;
      roomType?: RoomType;
      isPrivateRoom?: boolean;
    } = {},
  ): Promise<number> {
    const created = await request(h.server)
      .post('/match-history/create')
      .set(h.authHeader(player.accessToken))
      .send({
        room_id: h.cleanup.makeRoomId(Math.random().toString(36).slice(2, 10)),
        game_mode: gameModeId,
        started_at: new Date().toISOString(),
        room_type: options.roomType ?? RoomType.ONLINE_ROOM,
        isPrivateRoom: options.isPrivateRoom === true,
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
        position: options.position ?? 1,
        finish_time: 90,
        drift_score: 4000,
        peak_drift_speed: 160,
        longest_drift_time: 8,
        highest_single_drift_score: 8000,
        dnf_reason: options.dnfReason ?? 0,
        players: [
          {
            player_name: player.label,
            playerId: player.userId,
            drift_score: 4000,
            peak_drift_speed: 160,
            longest_drift_time: 8,
            equipped_avatar: 1,
            equipped_avatarFrame: 1,
          },
        ],
      });
    if (settled.status !== 200) {
      throw new Error(
        `Settle failed: ${settled.status} ${JSON.stringify(settled.body)}`,
      );
    }
    return settled.status;
  }

  async function crewOf(player: Player, crewId: string): Promise<CrewBody> {
    const res = await request(h.server)
      .get(`/crew/${crewId}`)
      .set(h.authHeader(player.accessToken));
    if (res.status !== 200) {
      throw new Error(`GET crew failed: ${res.status} ${JSON.stringify(res.body)}`);
    }
    return res.body.data as CrewBody;
  }

  async function boardRow(
    player: Player,
    crewId: string,
    rank: number,
  ): Promise<{ id: string; score: number; rank: number; isMine: boolean } | undefined> {
    const limit = 100;
    const page = Math.floor((rank - 1) / limit);
    const res = await request(h.server)
      .get('/crew/leaderboard')
      .query({ limit, page })
      .set(h.authHeader(player.accessToken));
    if (res.status !== 200) {
      throw new Error(
        `Leaderboard failed: ${res.status} ${JSON.stringify(res.body)}`,
      );
    }
    const rows = res.body.data.rows as {
      id: string;
      score: number;
      rank: number;
      isMine: boolean;
    }[];
    for (let i = 1; i < rows.length; i += 1) {
      if (rows[i - 1].score < rows[i].score) {
        check(
          'leaderboard page is score-desc',
          false,
          `page ${page} row ${i} score ${rows[i].score} above ${rows[i - 1].score}`,
        );
      }
    }
    return rows.find((row) => row.id === crewId);
  }

  function myScore(crew: CrewBody): number {
    return crew.contributors.find((row) => row.isMe)?.score ?? -1;
  }

  it('scores three crews from their members and ranks the leaderboard', async () => {
    await setCap(0);

    const aLeader = await login('alpha-leader');
    const aOfficer = await login('alpha-officer');
    const aMember = await login('alpha-member');
    const bLeader = await login('beta-leader');
    const bMember = await login('beta-member');
    const cLeader = await login('gamma-leader');
    const outsider = await login('outsider');

    const alpha = await createCrew(aLeader);
    const beta = await createCrew(bLeader);
    const gamma = await createCrew(cLeader);
    await addMember(alpha, aOfficer, 1);
    await addMember(alpha, aMember, 2);
    await addMember(beta, bMember, 2);

    await settle(aLeader);
    await settle(aOfficer);
    await settle(aMember);
    await settle(bLeader);
    await settle(bLeader);
    await settle(bMember);
    await settle(cLeader);

    const alphaAsLeader = await crewOf(aLeader, alpha);
    const alphaAsMember = await crewOf(aMember, alpha);
    const betaView = await crewOf(bLeader, beta);
    const gammaView = await crewOf(cLeader, gamma);

    const alphaSum = alphaAsLeader.contributors.reduce((sum, row) => sum + row.score, 0);
    const betaSum = betaView.contributors.reduce((sum, row) => sum + row.score, 0);
    const gammaSum = gammaView.contributors.reduce((sum, row) => sum + row.score, 0);

    check(
      'alpha score is the sum of 3 members',
      alphaAsLeader.score === alphaSum && alphaAsLeader.contributors.length === 3,
      `score ${alphaAsLeader.score} sum ${alphaSum} contributors ${alphaAsLeader.contributors.length}`,
    );
    check(
      'beta score is the sum of 2 members',
      betaView.score === betaSum && betaView.contributors.length === 2,
      `score ${betaView.score} sum ${betaSum} contributors ${betaView.contributors.length}`,
    );
    check(
      'gamma score is the leader only',
      gammaView.score === gammaSum && gammaView.contributors.length === 1 && gammaView.score > 0,
      `score ${gammaView.score} contributors ${gammaView.contributors.length}`,
    );
    check(
      'each crew score is positive before roster changes',
      alphaAsLeader.score > 0 && betaView.score > 0 && gammaView.score > 0,
      `alpha ${alphaAsLeader.score} beta ${betaView.score} gamma ${gammaView.score}`,
    );
    check(
      'both viewers see the same alpha score and contributor totals',
      alphaAsLeader.score === alphaAsMember.score &&
        alphaAsLeader.contributors.map((row) => row.score).join() ===
          alphaAsMember.contributors.map((row) => row.score).join(),
      `leader view ${alphaAsLeader.score} member view ${alphaAsMember.score}`,
    );
    const leaderMe = alphaAsLeader.contributors.find((row) => row.isMe);
    const memberMe = alphaAsMember.contributors.find((row) => row.isMe);
    check(
      'isMe marks only the viewer, with that viewer role',
      alphaAsLeader.contributors.filter((row) => row.isMe).length === 1 &&
        alphaAsMember.contributors.filter((row) => row.isMe).length === 1 &&
        leaderMe?.role === 'Leader' &&
        memberMe?.role === 'Member',
      `leader role ${leaderMe?.role} score ${leaderMe?.score}; member role ${memberMe?.role} score ${memberMe?.score}`,
    );

    for (const [label, view, id, viewer] of [
      ['alpha', alphaAsLeader, alpha, aLeader],
      ['beta', betaView, beta, bLeader],
      ['gamma', gammaView, gamma, cLeader],
    ] as const) {
      const row = await boardRow(viewer, id, view.seasonRank ?? 1);
      check(
        `${label} leaderboard row matches crew detail`,
        !!row &&
          row.score === view.score &&
          row.rank === view.seasonRank &&
          row.isMine === true,
        `detail score ${view.score} rank ${view.seasonRank} board ${JSON.stringify(row)}`,
      );
    }

    const ranks = [alphaAsLeader, betaView, gammaView].map((view) => ({
      score: view.score,
      rank: view.seasonRank ?? 0,
    }));
    const byScore = [...ranks].sort((a, b) => b.score - a.score);
    check(
      'higher crew score has the better rank',
      byScore.every((row, index) =>
        index === 0 ? true : row.rank > byScore[index - 1].rank,
      ),
      JSON.stringify(byScore),
    );

    const beforeJoin = alphaAsLeader.score;
    await settle(outsider);
    check(
      'a win outside a crew does not change alpha',
      (await crewOf(aLeader, alpha)).score === beforeJoin,
      `before ${beforeJoin} after ${(await crewOf(aLeader, alpha)).score}`,
    );

    await addMember(alpha, outsider, 2);
    check(
      'joining does not import past RankXP',
      (await crewOf(aLeader, alpha)).score === beforeJoin,
      `score stayed ${beforeJoin}`,
    );

    await settle(outsider);
    const afterJoinWin = await crewOf(outsider, alpha);
    const outsiderPart = myScore(afterJoinWin);
    check(
      'RankXP earned after joining is added',
      afterJoinWin.score === beforeJoin + outsiderPart && outsiderPart > 0,
      `before ${beforeJoin} after ${afterJoinWin.score} new member ${outsiderPart}`,
    );

    const removed = await request(h.server)
      .patch(`/crew/${alpha}`)
      .set(h.authHeader(aLeader.accessToken))
      .send({ playerId: outsider.userId, memberAction: 2 });
    const afterLeave = await crewOf(aLeader, alpha);
    check(
      'removing a member does not change the crew score',
      removed.status === 200 && afterLeave.score === afterJoinWin.score,
      `remove ${removed.status} score ${afterLeave.score}`,
    );

    const memberBeforeLoss = myScore(await crewOf(aMember, alpha));
    const crewBeforeLoss = (await crewOf(aMember, alpha)).score;
    await settle(aMember, { position: 2, dnfReason: 2 });
    const afterQuit = await crewOf(aMember, alpha);
    const memberAfterLoss = myScore(afterQuit);
    check(
      'a quit reduces that member and the crew by the same amount, not below 0',
      memberAfterLoss >= 0 &&
        afterQuit.score >= 0 &&
        afterQuit.score < crewBeforeLoss &&
        crewBeforeLoss - afterQuit.score === memberBeforeLoss - memberAfterLoss,
      `crew ${crewBeforeLoss} -> ${afterQuit.score}, member ${memberBeforeLoss} -> ${memberAfterLoss}`,
    );

    const capTarget = memberAfterLoss;
    await setCap(capTarget);
    await settle(aMember);
    const atCap = await crewOf(aMember, alpha);
    check(
      'a win at the member cap does not raise the crew',
      myScore(atCap) === capTarget && atCap.score === afterQuit.score,
      `cap ${capTarget} member ${myScore(atCap)} crew ${atCap.score}`,
    );
    await setCap(0);

    const beforePrivate = (await crewOf(aLeader, alpha)).score;
    await settle(aLeader, { isPrivateRoom: true });
    await settle(aOfficer, { roomType: RoomType.TRAINING });
    const afterUnranked = (await crewOf(aLeader, alpha)).score;
    check(
      'private and training settles do not change the crew score',
      afterUnranked === beforePrivate,
      `before ${beforePrivate} after ${afterUnranked}`,
    );

    let floored = await crewOf(aMember, alpha);
    let guard = 0;
    let stayedNonNegative = true;
    while (myScore(floored) > 0 && guard < 20) {
      await settle(aMember, { position: 2, dnfReason: 2 });
      const next = await crewOf(aMember, alpha);
      if (next.score < 0 || next.score > floored.score) stayedNonNegative = false;
      floored = next;
      guard += 1;
    }
    const zeroedMember = myScore(floored);
    const crewAtFloor = floored.score;
    await settle(aMember, { position: 2, dnfReason: 2 });
    const still = await crewOf(aMember, alpha);
    check(
      'further losses after that member is at 0 do not change the crew',
      stayedNonNegative &&
        zeroedMember === 0 &&
        myScore(still) === 0 &&
        still.score === crewAtFloor &&
        still.score >= 0,
      `quits ${guard} member ${zeroedMember} crew ${crewAtFloor} after extra quit ${still.score}`,
    );

    const finalAlpha = await crewOf(aLeader, alpha);
    const finalBeta = await crewOf(bLeader, beta);
    const finalGamma = await crewOf(cLeader, gamma);
    // eslint-disable-next-line no-console
    console.log(
      JSON.stringify(
        {
          crews: {
            alpha: {
              score: finalAlpha.score,
              rank: finalAlpha.seasonRank,
              contributors: finalAlpha.contributors.length,
            },
            beta: {
              score: finalBeta.score,
              rank: finalBeta.seasonRank,
              contributors: finalBeta.contributors.length,
            },
            gamma: {
              score: finalGamma.score,
              rank: finalGamma.seasonRank,
              contributors: finalGamma.contributors.length,
            },
          },
          checks,
        },
        null,
        2,
      ),
    );

    const failed = checks.filter((row) => !row.pass);
    expect(failed).toEqual([]);
  }, 180000);
});
