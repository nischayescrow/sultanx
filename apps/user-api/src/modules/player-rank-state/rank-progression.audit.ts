import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import { CreateRankProgressDto } from '../rank-progress/dto/create-rank-progress.dto';
import { RankProgressReason } from '../rank-progress/schemas/rank-progress.schema';
import { isHigherPrestige } from './types/player-rank-state.type';
import {
  RankLadderSnapshot,
  RankProgressionEvent,
  RankProgressionEventType,
} from './rank-progression.engine';

export type FullRankPromoteEvent = Extract<
  RankProgressionEvent,
  { type: RankProgressionEventType.FULL_RANK_PROMOTE }
>;

export type RankProgressAuditMeta = {
  userId: string;
  seasonId: number;
  rankXpDelta: number;
  changedAt: Date;
  matchId?: string;
  gameDataTrnxIdByToRank?: Map<PlayerRankNo, string>;
};

/**
 * FULL_RANK_PROMOTE events that raise seasonal peak (first time at that prestige).
 * Only these should grant player-rank catalog rewards — re-climbing after demote does not.
 */
export function newPeakFullRankPromotes(
  previousPeak: PlayerRankNo,
  events: RankProgressionEvent[],
): FullRankPromoteEvent[] {
  return events.filter(
    (e): e is FullRankPromoteEvent =>
      e.type === RankProgressionEventType.FULL_RANK_PROMOTE &&
      isHigherPrestige(e.toRank, previousPeak),
  );
}

/**
 * Maps engine progression events to rank-progress audit DTOs (pure, no DB).
 * Walks events in order so prev/current rank+subTier stay consistent across multi-bar climbs.
 * Attaches gameDataTrnxId on full promotes when a reward trxn was created for that toRank.
 */
export function toRankProgressAudits(
  previous: Pick<RankLadderSnapshot, 'rank' | 'subTier'>,
  events: RankProgressionEvent[],
  meta: RankProgressAuditMeta,
): CreateRankProgressDto[] {
  const rows: CreateRankProgressDto[] = [];
  let rank = previous.rank;
  let subTier = previous.subTier;

  for (const event of events) {
    const prevRank = rank;
    const prevSubTier = subTier;
    let currentRank = rank;
    let currentSubTier = subTier;
    let reason: RankProgressReason;

    switch (event.type) {
      case RankProgressionEventType.FULL_RANK_PROMOTE:
        currentRank = event.toRank;
        currentSubTier = event.toSubTier;
        reason = RankProgressReason.PROMOTE;
        rank = currentRank;
        subTier = currentSubTier;
        break;
      case RankProgressionEventType.SUB_TIER_PROMOTE:
        currentSubTier = event.toSubTier;
        reason = RankProgressReason.PROMOTE;
        subTier = currentSubTier;
        break;
      case RankProgressionEventType.FULL_RANK_DEMOTE:
        currentRank = event.toRank;
        currentSubTier = event.toSubTier;
        reason = RankProgressReason.DEMOTE;
        rank = currentRank;
        subTier = currentSubTier;
        break;
      case RankProgressionEventType.SUB_TIER_DEMOTE:
        currentSubTier = event.toSubTier;
        reason = RankProgressReason.DEMOTE;
        subTier = currentSubTier;
        break;
      case RankProgressionEventType.SHIELD_ABSORB:
        reason = RankProgressReason.SHIELD_ABSORB;
        break;
    }

    const row: CreateRankProgressDto = {
      userId: meta.userId,
      prevRank,
      currentRank,
      prevSubTier,
      currentSubTier,
      seasonId: meta.seasonId,
      reason,
      rankXpDelta: meta.rankXpDelta,
      changedAt: meta.changedAt,
      acked: false,
    };

    if (meta.matchId) {
      row.matchId = meta.matchId;
    }

    if (event.type === RankProgressionEventType.FULL_RANK_PROMOTE) {
      const trxnId = meta.gameDataTrnxIdByToRank?.get(event.toRank);
      if (trxnId) {
        row.gameDataTrnxId = trxnId;
      }
    }

    rows.push(row);
  }

  return rows;
}
