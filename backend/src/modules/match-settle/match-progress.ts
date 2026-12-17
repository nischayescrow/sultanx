import { LEVEL_CAP, levelProgress } from '@/modules/playerlevel/level-curve';
import type {
  LevelSnapView,
  MatchProgressView,
} from '@/modules/match/types/match.types';
import type { AchDef } from '@/modules/config/keys/ach-defs.schema';
import { tiersReached } from '@/modules/reward-grant/achievement-reward.service';
import type { RewardGrantRow } from '@/modules/reward-grant/repositories/reward-grant.repository';

/**
 * G06 post-match progress block (PST-05/06/07/09/19/22): pure builders, so the
 * settle only reads state before and after the match and the GDD worked
 * examples are unit-tested here.
 */

/** Captain Level bar for a level and a lifetime LXP total (Level Rewards R1, R8). */
export function levelSnap(level: number, totalXp: number): LevelSnapView {
  const p = levelProgress(level, totalXp);
  const xp = Math.max(0, Math.floor(totalXp) - p.currentBaseXp);
  return {
    level: p.level,
    xp: p.isMaxLevel ? 0 : xp,
    need: p.isMaxLevel ? 0 : p.levelTarget - p.currentBaseXp,
    total_xp: Math.max(0, Math.floor(totalXp)),
    is_max: p.isMaxLevel,
  };
}

/** Levels first reached between two snapshots (L2–L50). */
export function levelsReached(
  before: LevelSnapView,
  after: LevelSnapView,
): number[] {
  const out: number[] = [];
  for (let l = before.level + 1; l <= Math.min(after.level, LEVEL_CAP); l++) {
    out.push(l);
  }
  return out;
}

type AchRow = MatchProgressView['achievements'][number];

/**
 * One row per achievement counter the match moved (Achievements R1–R3):
 * the tier before / after from the thresholds, and the tiers first reached
 * now with their title + RC grant.
 *
 * BF70 · TC-277: an earned tier stays earned. ACH-002 Win in a row drops to 0
 * on a loss, so the tiers the Captain already owns (`earned`, by task key)
 * count too: the next step is the one after them, never Bronze again.
 */
export function achievementRows(
  defs: readonly Pick<
    AchDef,
    'id' | 'task_key' | 'mode' | 'thresholds' | 'titles'
  >[],
  mode: string,
  detail: Partial<Record<string, { before: number; after: number }>>,
  grants: Readonly<
    Record<
      string,
      { tier: number; tier_name: string; title_id: string; rc: number | null }[]
    >
  >,
  earned: Readonly<Partial<Record<string, number>>> = {},
): AchRow[] {
  const rows: AchRow[] = [];
  for (const def of defs) {
    const d = detail[def.task_key];
    if (!d || def.mode !== mode || d.after === d.before) continue;
    const reachedBefore = tiersReached(def, d.before).length;
    const tierBefore = Math.max(earned[def.task_key] ?? 0, reachedBefore);
    const tierAfter = Math.max(tierBefore, tiersReached(def, d.after).length);
    rows.push({
      id: def.id,
      task_key: def.task_key,
      before: d.before,
      after: d.after,
      thresholds: [...def.thresholds],
      titles: [...def.titles],
      tier_before: tierBefore,
      tier_after: tierAfter,
      grants: (grants[def.id] ?? []).filter((g) => g.tier > reachedBefore),
    });
  }
  return rows;
}

type GrantLike = Pick<RewardGrantRow, 'rc' | 'item' | 'meta'> | null;

/**
 * Full-rank promotion payout of this match (Rank Rewards R1/R3). The RC is
 * paid once per (player, season, rank) and the item once ever, so a grant
 * row can belong to an earlier match (a re-climb after a demotion): only
 * the parts this match paid are shown; null when it paid neither.
 */
export function rankRewardOf(
  rank: string,
  matchId: string,
  rc: GrantLike,
  item: GrantLike,
): MatchProgressView['rank_reward'] {
  const paidHere = (g: GrantLike) =>
    !!g && (g.meta as { matchId?: string | null })?.matchId === matchId;
  const rcNow = paidHere(rc) ? (rc!.rc?.granted ?? null) : null;
  const itemNow = paidHere(item) ? (item!.item?.itemCode ?? null) : null;
  if (rcNow === null && itemNow === null) return null;
  return { rank, rc: rcNow, item_code: itemNow };
}

/**
 * BPXP the match put on the Battle Pass (PST-10): the sum of the completed
 * missions' BPXP (missions are the only BPXP source); null when none, so the
 * Pass step stays hidden (UIX-353).
 */
export function bpxpOfMissions(
  missions: readonly { bpxp?: number | null }[],
): number | null {
  const n = missions.reduce((s, m) => s + Math.max(0, m.bpxp ?? 0), 0);
  return n > 0 ? n : null;
}

/** An empty block: no system changed (unpaid, held, voided, unranked rooms). */
export function emptyProgress(): MatchProgressView {
  return {
    level: null,
    achievements: [],
    missions: [],
    rank_reward: null,
    bpxp: null,
  };
}
