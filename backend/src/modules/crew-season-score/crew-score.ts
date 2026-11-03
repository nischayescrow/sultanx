import { PlayerRankNo } from '@/modules/user/schemas/user.schema';

/** A Crew needs this many qualified members to be scored and listed (Crew System R11). */
export const CREW_MIN_QUALIFIED_MEMBERS = 3;

/** Season-end places that get the Top 10 finisher stamp (Crew System R15). */
export const CREW_TOP_STAMP_PLACES = 10;

export type CrewLadderTier = {
  rank: number;
  subTierCount: number;
  xpPerSubTier: number;
};

export type CrewRankPosition = {
  rank: PlayerRankNo;
  subTier: number;
  rankXp: number;
};

/**
 * Season RXP on the ladder: every step below the player's current one, plus
 * the RXP inside it (Leaderboards R2: Saqr I 200 · Fursan I 1,700 ·
 * Ameer I 3,950 · Malik I 6,950 · Sultan X 12,950).
 */
export function seasonLadderRxp(
  position: CrewRankPosition,
  ladder: readonly CrewLadderTier[],
): number {
  const steps = (tier: CrewLadderTier) =>
    tier.subTierCount >= 3 ? tier.subTierCount : 1;
  const positionRank = Number(position.rank);
  let total = 0;
  for (let rank = Number(PlayerRankNo.SALIK); rank > positionRank; rank -= 1) {
    const tier = ladder.find((t) => t.rank === rank);
    if (tier) total += steps(tier) * tier.xpPerSubTier;
  }
  const current = ladder.find((t) => t.rank === positionRank);
  if (current && current.subTierCount >= 3 && position.subTier > 1) {
    total += (position.subTier - 1) * current.xpPerSubTier;
  }
  return total + Math.max(0, position.rankXp);
}

export type CrewMemberSeason = {
  userId: string;
  rxp: number;
  matches: number;
};

export type CrewScoreResult = {
  score: number;
  qualifiedCount: number;
  listed: boolean;
  members: (CrewMemberSeason & { qualified: boolean })[];
};

/**
 * Crew score = average season RXP of qualified members (Crew System R11),
 * rounded down. Below 3 qualified members the Crew is not scored (0, unlisted).
 */
export function crewSeasonScore(
  members: readonly CrewMemberSeason[],
  minMemberMatches: number,
): CrewScoreResult {
  const rows = members.map((m) => ({
    ...m,
    qualified: m.matches >= minMemberMatches,
  }));
  const qualified = rows.filter((m) => m.qualified);
  const listed = qualified.length >= CREW_MIN_QUALIFIED_MEMBERS;
  const sum = qualified.reduce((acc, m) => acc + m.rxp, 0);
  return {
    score: listed ? Math.floor(sum / qualified.length) : 0,
    qualifiedCount: qualified.length,
    listed,
    members: rows,
  };
}

/** Tier reached by a season score: 0 = none, 1–5 = Tier I–V. */
export function crewTierReached(
  score: number,
  thresholds: readonly number[],
): number {
  return thresholds.filter((t) => score >= t).length;
}
