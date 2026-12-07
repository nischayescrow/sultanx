import { BadRequestException, Injectable } from '@nestjs/common';
import { RemoteConfigService } from '../config/config.service';
import type {
  SeasonTrailTint,
  SeasonTrailsEntry,
} from '../config/keys/season-trails.schema';
import { PlayerRankNo } from '../user/schemas/user.schema';
import { WalletSource } from '../wallet/types/wallet.type';
import { PlayerRankService } from '../player-rank/player-rank.service';
import { GameDataService } from '../gameData/gameData.service';
import {
  RewardGrantService,
  type RewardGrantResult,
} from './reward-grant.service';
import { RewardGrantKind } from './schemas/reward-grant.schema';

/**
 * Rank-up items (Rank Rewards › Rewards sheet), granted on the first
 * promotion ever to each full rank. Earned only: never sold, never in a
 * Battle Pass (R2). TTL-013 "Sultan X" has its own animated frame (R5).
 * Ameer: DEC-041 "Ameer's Royal Seal", a Decal shown on the car (was the
 * Post-Match Stamp STP-007; stamps cut by the GDD 2026-11-16, Ashish 11-16 #7).
 */
export const RANK_UP_ITEMS: Readonly<Partial<Record<PlayerRankNo, string>>> = {
  [PlayerRankNo.SAQR]: 'NFR-013',
  [PlayerRankNo.FURSAN]: 'PDC-010',
  [PlayerRankNo.AMEER]: 'DEC-041',
  [PlayerRankNo.MALIK]: 'PFR-017',
  [PlayerRankNo.SULTAN_X]: 'TTL-013',
};

/** Player Titles shown in their own animated frame (Achievements R1 Royal tiers, Rank Rewards R5). */
export const ANIMATED_FRAME_TITLE: ReadonlySet<string> = new Set([
  'TTL-013',
  'TTL-018',
  'TTL-023',
  'TTL-028',
  'TTL-033',
  'TTL-038',
  'TTL-043',
  'TTL-048',
]);

/** Season trail tint of the highest rank reached; Salik gets none (R4). */
export function trailTintFor(rank: PlayerRankNo): SeasonTrailTint | null {
  switch (rank) {
    case PlayerRankNo.SAQR:
      return 'saqr';
    case PlayerRankNo.FURSAN:
      return 'fursan';
    case PlayerRankNo.AMEER:
      return 'ameer';
    case PlayerRankNo.MALIK:
      return 'malik';
    case PlayerRankNo.SULTAN_X:
      return 'sultan_x';
    default:
      return null;
  }
}

export const rankPromotionKey = (
  userId: string,
  seasonId: number,
  rank: PlayerRankNo,
) => `rank_promo:${userId}:${seasonId}:${rank}`;
export const rankItemKey = (userId: string, rank: PlayerRankNo) =>
  `rank_item:${userId}:${rank}`;
export const seasonTrailKey = (userId: string, seasonId: number) =>
  `season_trail:${userId}:${seasonId}`;

export type RankPromotionGrant = {
  rank: PlayerRankNo;
  seasonId: number;
  rc: RewardGrantResult;
  item: RewardGrantResult;
};

/**
 * Rank rewards (Rank Rewards R1–R4, MF5):
 * - `economy.rank_promotion_rc` (milestone RC, × Prosperity Index) on every
 *   full-rank promotion, every season, re-climbs after the soft reset
 *   included: once per (player, season, rank);
 * - the rank-up item on the first promotion ever to that rank only: once per
 *   (player, rank), never again in a later season;
 * - the season-end Drift Trail, once per (player, season).
 * The promotion trigger at match settle stays with G01 (paused); it calls
 * `onFullRankPromotion`.
 */
@Injectable()
export class RankRewardService {
  constructor(
    private readonly config: RemoteConfigService,
    private readonly grants: RewardGrantService,
    private readonly playerRanks: PlayerRankService,
    private readonly gameData: GameDataService,
  ) {}

  /** Promotion RC + the first-ever rank-up item for one full-rank promotion. */
  async onFullRankPromotion(
    userId: string,
    seasonId: number,
    toRank: PlayerRankNo,
    ctx: { matchId?: string | null } = {},
  ): Promise<RankPromotionGrant> {
    const rc = await this.grantPromotionRc(userId, seasonId, toRank, ctx);
    const item = await this.grantRankUpItem(userId, toRank, {
      seasonId,
      matchId: ctx.matchId,
    });
    return { rank: toRank, seasonId, rc, item };
  }

  /** 200 RC (config) once per (player, season, rank). */
  async grantPromotionRc(
    userId: string,
    seasonId: number,
    toRank: PlayerRankNo,
    ctx: { matchId?: string | null } = {},
  ): Promise<RewardGrantResult> {
    this.assertPromotable(toRank);
    this.assertSeason(seasonId);
    const economy = await this.config.get('economy');
    return this.grants.grant({
      userId,
      kind: RewardGrantKind.RANK_PROMOTION,
      grantKey: rankPromotionKey(userId, seasonId, toRank),
      rc: {
        base: economy.rank_promotion_rc,
        source: WalletSource.MILESTONE,
        referenceType: 'rank_promotion',
      },
      meta: { seasonId, rank: toRank, matchId: ctx.matchId ?? null },
    });
  }

  /**
   * The rank-up item, once per (player, rank) ever. The legacy player-rank
   * catalog reward is used until the GDD item id exists in the catalog (M15).
   */
  async grantRankUpItem(
    userId: string,
    toRank: PlayerRankNo,
    ctx: { seasonId?: number | null; matchId?: string | null } = {},
  ): Promise<RewardGrantResult> {
    this.assertPromotable(toRank);
    return this.grants.grant({
      userId,
      kind: RewardGrantKind.RANK_ITEM,
      grantKey: rankItemKey(userId, toRank),
      item: {
        itemCode: RANK_UP_ITEMS[toRank]!,
        fallback: () => this.legacyRankReward(toRank),
      },
      meta: {
        rank: toRank,
        seasonId: ctx.seasonId ?? null,
        matchId: ctx.matchId ?? null,
      },
    });
  }

  /**
   * The season's Drift Trail in the tint of the highest rank reached, once
   * per (player, season). Null for Salik (no trail).
   */
  async grantSeasonTrail(
    userId: string,
    season: SeasonTrailsEntry,
    peakRank: PlayerRankNo,
  ): Promise<RewardGrantResult | null> {
    const tint = trailTintFor(peakRank);
    if (!tint) return null;
    return this.grants.grant({
      userId,
      kind: RewardGrantKind.SEASON_TRAIL,
      grantKey: seasonTrailKey(userId, season.season_id),
      item: { itemCode: season.trails[tint] },
      meta: { seasonId: season.season_id, rank: peakRank, tint },
    });
  }

  private assertPromotable(rank: PlayerRankNo): void {
    if (!RANK_UP_ITEMS[rank]) {
      throw new BadRequestException(
        `Rank ${rank} is not a full-rank promotion (Saqr … Sultan X)`,
      );
    }
  }

  private assertSeason(seasonId: number): void {
    if (!Number.isInteger(seasonId) || seasonId < 1) {
      throw new BadRequestException('seasonId must be a season number ≥ 1');
    }
  }

  private async legacyRankReward(rank: PlayerRankNo) {
    const catalog = await this.playerRanks
      .findCatalogByRank(rank, { rewardId: 1, rank: 1 })
      .catch(() => null);
    if (!catalog?.rewardId) return null;
    try {
      const full = await this.gameData.getGameAndAssetFullDoc(
        String(catalog.rewardId),
      );
      return full?.assetData ?? null;
    } catch {
      return null;
    }
  }
}
