import type { QueuePool } from './types/matchmaking.types';

/** One ladder rank (PlayerRankNo): sub-tier count (0 = single tier) and RXP per sub-tier. */
export interface LadderTier {
  rank: number;
  subTierCount: number;
  xpPerSubTier: number;
}

/**
 * A Captain's MMR = ladder points on the one ladder (user decision
 * 2026-10-27): the RXP needed to reach their rank and sub-tier plus the RXP
 * in it. Salik 0…200, Saqr 200 (I) / 700 (II) / 1,200 (III), Fursan 1,700,
 * Ameer 3,950, Malik 6,950, Sultan X 12,950+.
 */
export function ladderPoints(
  ladder: readonly LadderTier[],
  rank: number,
  subTier: number,
  rankXp: number,
): number {
  let points = 0;
  // PlayerRankNo counts down the ladder: Salik 6 … Sultan X 1.
  for (const tier of [...ladder].sort((a, b) => b.rank - a.rank)) {
    if (tier.rank > rank) {
      points += Math.max(1, tier.subTierCount) * tier.xpPerSubTier;
    } else if (tier.rank === rank) {
      if (tier.subTierCount > 0 && subTier > 1) {
        points +=
          (Math.min(subTier, tier.subTierCount) - 1) * tier.xpPerSubTier;
      }
      break;
    }
  }
  return points + Math.max(0, rankXp);
}

export interface QueueCandidate {
  userId: string;
  mmr: number;
  pool: QueuePool;
  queuedAt: number;
}

export interface MatcherOptions {
  /** Captains per match (Duel 2, Elimination 5). */
  size: number;
  /** Lobby Config MMR band width; null = no band (user decision 2026-10-27). */
  band: number | null;
  /** Lobby Config bot-fill wait for the mode, in ms. */
  botFillWaitMs: number;
  now: number;
}

export interface QueueGroup {
  /** Humans, longest wait first. */
  userIds: string[];
  /** Empty slots the server fills with bots (Room R28). */
  aiFill: number;
}

/**
 * Forms matches from one mode's searching Captains (Room R1/R3/R27/R28):
 * longest wait first, each anchor takes Captains of the same pool within
 * the MMR band of the anchor. A full group forms at once; after the
 * bot-fill wait the anchor's group forms with whoever is there and bots
 * fill the rest. The queue never times out (LC-R1).
 */
export function formGroups(
  candidates: readonly QueueCandidate[],
  opts: MatcherOptions,
): QueueGroup[] {
  const order = [...candidates].sort(
    (a, b) => a.queuedAt - b.queuedAt || a.userId.localeCompare(b.userId),
  );
  const used = new Set<string>();
  const groups: QueueGroup[] = [];
  for (const anchor of order) {
    if (used.has(anchor.userId)) continue;
    const mates = order.filter(
      (c) =>
        !used.has(c.userId) &&
        c.pool === anchor.pool &&
        (opts.band === null || Math.abs(c.mmr - anchor.mmr) <= opts.band),
    );
    let members: QueueCandidate[];
    if (mates.length >= opts.size) {
      members = mates.slice(0, opts.size);
    } else if (opts.now - anchor.queuedAt >= opts.botFillWaitMs) {
      members = mates;
    } else {
      continue;
    }
    for (const m of members) used.add(m.userId);
    groups.push({
      userIds: members.map((m) => m.userId),
      aiFill: opts.size - members.length,
    });
  }
  return groups;
}
