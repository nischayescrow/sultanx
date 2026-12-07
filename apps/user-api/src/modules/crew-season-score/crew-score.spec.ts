import { PlayerRankNo } from '../user/schemas/user.schema';
import { DEFAULT_RANK_LADDER } from '../rank-config/defaults/default-rank-config';
import {
  crewSeasonScore,
  crewTierReached,
  seasonLadderRxp,
} from './crew-score';

describe('seasonLadderRxp (Leaderboards R2 entry points)', () => {
  const at = (rank: PlayerRankNo, subTier: number, rankXp: number) =>
    seasonLadderRxp({ rank, subTier, rankXp }, DEFAULT_RANK_LADDER);

  it.each([
    ['Salik', PlayerRankNo.SALIK, 0],
    ['Saqr I', PlayerRankNo.SAQR, 200],
    ['Fursan I', PlayerRankNo.FURSAN, 1700],
    ['Ameer I', PlayerRankNo.AMEER, 3950],
    ['Malik I', PlayerRankNo.MALIK, 6950],
    ['Sultan X', PlayerRankNo.SULTAN_X, 12950],
  ])('%s starts at %s RXP', (_label, rank, base) => {
    expect(at(rank, 1, 0)).toBe(base);
  });

  it('adds cleared sub-tiers and the RXP inside the current one', () => {
    // Fursan III with 120: 1,700 + 2 x 750 + 120.
    expect(at(PlayerRankNo.FURSAN, 3, 120)).toBe(3320);
    expect(at(PlayerRankNo.SALIK, 1, 150)).toBe(150);
  });

  it('never counts negative in-tier RXP', () => {
    expect(at(PlayerRankNo.SAQR, 1, -40)).toBe(200);
  });
});

describe('crewSeasonScore (Crew System R11)', () => {
  const member = (userId: string, rxp: number, matches: number) => ({
    userId,
    rxp,
    matches,
  });

  it('averages qualified members only, rounded down', () => {
    const result = crewSeasonScore(
      [
        member('a', 3000, 5),
        member('b', 2000, 9),
        member('c', 1001, 12),
        member('d', 9000, 4),
      ],
      5,
    );
    expect(result).toMatchObject({
      score: 2000,
      qualifiedCount: 3,
      listed: true,
    });
    expect(result.members.map((m) => m.qualified)).toEqual([
      true,
      true,
      true,
      false,
    ]);
  });

  it('is unlisted with score 0 below 3 qualified members', () => {
    const result = crewSeasonScore(
      [member('a', 5000, 20), member('b', 4000, 20), member('c', 9000, 2)],
      5,
    );
    expect(result).toMatchObject({
      score: 0,
      qualifiedCount: 2,
      listed: false,
    });
  });

  it('uses the configured qualified-member match count', () => {
    const members = [
      member('a', 300, 3),
      member('b', 300, 3),
      member('c', 300, 3),
    ];
    expect(crewSeasonScore(members, 5).listed).toBe(false);
    expect(crewSeasonScore(members, 3).listed).toBe(true);
  });
});

describe('crewTierReached', () => {
  const thresholds = [500, 1500, 3000, 5000, 7500];

  it.each([
    [0, 0],
    [499, 0],
    [500, 1],
    [2999, 2],
    [7500, 5],
    [20000, 5],
  ])('score %s reaches Tier %s', (score, tier) => {
    expect(crewTierReached(score, thresholds)).toBe(tier);
  });
});
