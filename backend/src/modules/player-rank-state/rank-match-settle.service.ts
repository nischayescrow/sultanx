import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import { UserService } from '../user/user.service';
import { RankXpCalculatorService } from '../rank-config/rank-xp-calculator.service';
import { RankConfigService } from '../rank-config/rank-config.service';
import {
  RankXpCalcResult,
  RankedMode,
} from '../rank-config/types/rank-xp.types';
import { SavePlayerMatchDataDto } from '../match-player-data/dto/save-player-match-data.dto';
import { RoomType } from '../match-player-data/schemas/match-players-data.schema';
import {
  ApplyRankProgressionResult,
  RankProgressionService,
} from './rank-progression.service';
import { PlayerRankStateService } from './player-rank-state.service';
import {
  buildRankXpCalcInput,
  duelStreakAfterMatch,
  isRankedSettle,
  RankSettlePeerEvidence,
  toDuelOutcome,
  toExitKind,
} from './rank-match-evidence';
import { PlayerRankService } from '../player-rank/player-rank.service';
import { GameDataService } from '../gameData/gameData.service';
import { AssetDataService } from '../assetData/assetData.service';
import { rankRewardItems } from './rank-reward-items';
import { LocalizationService } from '../localization/localization.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { RankProgressPopUp } from './types/rank-popup.type';
import { removeUndefined } from '@/utils/helperFunctions';
import { LocalizedText } from '../localization/schema/localizedText.schema';

export type RankSettleLobbyPeer = {
  userId: string;
  driftScore?: number;
  position?: number;
};

export type RankSettleMatchArgs = {
  userId: string;
  matchId: string;
  gameModeIdentity?: string;
  roomType?: RoomType;
  isPrivateRoom?: boolean;
  userLang?: Language;
  dto: SavePlayerMatchDataDto;
  peers: RankSettleLobbyPeer[];
  /**
   * When the match started (the join row's `createdAt`). The match counts for
   * the rank season it started in (Rank Algorithm #16, BF21); unset = the
   * current season.
   */
  startedAt?: Date;
};

export type RankSettleClientResult = {
  rankXpDelta: number;
  breakdown: RankXpCalcResult;
  previous: {
    rank: PlayerRankNo;
    subTier: ApplyRankProgressionResult['previous']['subTier'];
    rankXp: number;
  };
  current: {
    rank: PlayerRankNo;
    subTier: ApplyRankProgressionResult['state']['subTier'];
    rankXp: number;
    demotionShieldActive: boolean;
    duelWinStreak: number;
    peakRankThisSeason: PlayerRankNo;
  };
  events: ApplyRankProgressionResult['events'];
  grantedRewardRanks: PlayerRankNo[];
  rankPopUp?: Partial<RankProgressPopUp>;
};

@Injectable()
export class RankMatchSettleService {
  constructor(
    private readonly rankXpCalculator: RankXpCalculatorService,
    private readonly rankConfigService: RankConfigService,
    private readonly rankProgressionService: RankProgressionService,
    private readonly playerRankStateService: PlayerRankStateService,
    private readonly playerRankService: PlayerRankService,
    private readonly gameDataService: GameDataService,
    private readonly assetDataService: AssetDataService,
    private readonly localService: LocalizationService,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
  ) {}

  /**
   * Applies RankXP for a settled Drift Duel / Elimination match.
   * Loads seasonal state + peer ranks, builds calc input, previews RankXP,
   * then persists progression (rewards/audit via RankProgressionService). Returns null if not ranked.
   */
  async applyForSettledMatch(
    args: RankSettleMatchArgs,
  ): Promise<RankSettleClientResult | null> {
    if (
      !isRankedSettle(args.gameModeIdentity, args.roomType, args.isPrivateRoom)
    ) {
      return null;
    }

    const identity = args.gameModeIdentity!;
    // One state load + one active config for preview + apply. The rank
    // season comes from `season_calendar`, the season the match started in
    // (BF21, Maulik §95.28); a late result on an ended season re-lands the
    // next season's row (`updateState`).
    const [state, config] = await Promise.all([
      args.startedAt
        ? this.playerRankStateService.ensureForSeasonAt(
            args.userId,
            args.startedAt,
          )
        : this.playerRankStateService.ensureForCurrentSeason(args.userId),
      this.rankConfigService.getActive(),
    ]);
    if (!state) {
      // BF19 §75.9: no current season, so no RankXP for this match.
      console.error(`no active season: RankXP skipped for ${args.userId}`);
      return null;
    }
    const rankByUserId = await this.loadPeerRanks(
      args.userId,
      state.rank,
      args.peers.map((p) => p.userId),
    );

    const overlayedPeers = this.overlaySelfPeer(args);
    const calcInput = buildRankXpCalcInput(
      identity,
      {
        userId: args.userId,
        playerRank: rankByUserId.get(args.userId) ?? state.rank,
        position: args.dto.position,
        dnfReason: args.dto.dnf_reason,
        driftScore: args.dto.drift_score,
        highestSingleDriftScore: args.dto.highest_single_drift_score,
        topSpeedKmh: args.dto.peak_drift_speed,
        duelWinStreakBeforeMatch: state.duelWinStreak,
      },
      overlayedPeers.map((p) => ({
        userId: p.userId,
        rank: rankByUserId.get(p.userId) ?? PlayerRankNo.SALIK,
        driftScore: p.driftScore ?? 0,
        position: p.position ?? 0,
      })),
    );

    const breakdown = this.rankXpCalculator.calculate(calcInput, config);

    const applyOptions: {
      matchId: string;
      seasonId: number;
      config: typeof config;
      currentState: typeof state;
      duelWinStreakAfterMatch?: number;
    } = {
      matchId: args.matchId,
      seasonId: state.seasonId,
      config,
      currentState: state,
    };

    if (identity === RankedMode.DRIFT_DUEL) {
      applyOptions.duelWinStreakAfterMatch = duelStreakAfterMatch(
        toDuelOutcome(args.dto.position),
        toExitKind(args.dto.dnf_reason),
        state.duelWinStreak,
      );
    }

    const applied = await this.rankProgressionService.applyToUser(
      args.userId,
      breakdown.total_rank_xp,
      applyOptions,
    );

    const rankPopUp = await this.buildRankPopUp(
      applied.grantedRewardRanks,
      args.userLang ?? Language.ENGLISH,
    );

    return {
      rankXpDelta: breakdown.total_rank_xp,
      breakdown,
      previous: {
        rank: applied.previous.rank,
        subTier: applied.previous.subTier,
        rankXp: applied.previous.rankXp,
      },
      current: {
        rank: applied.state.rank,
        subTier: applied.state.subTier,
        rankXp: applied.state.rankXp,
        demotionShieldActive: applied.state.demotionShieldActive,
        duelWinStreak: applied.state.duelWinStreak,
        peakRankThisSeason: applied.state.peakRankThisSeason,
      },
      events: applied.events,
      grantedRewardRanks: applied.grantedRewardRanks,
      rankPopUp: rankPopUp ?? undefined,
    };
  }

  /**
   * Builds rankPopUp when a new seasonal peak full-rank reward was granted.
   * Uses the highest prestige rank when multiple rewards land in one settle.
   */
  private async buildRankPopUp(
    grantedRewardRanks: PlayerRankNo[],
    lang: Language,
  ): Promise<Partial<RankProgressPopUp> | undefined> {
    if (!grantedRewardRanks.length) {
      return undefined;
    }

    const toRank = grantedRewardRanks.reduce((best, rank) =>
      rank < best ? rank : best,
    );

    // The rank's GDD rank-up item (DEC-041 for Ameer), as the grant gives it.
    const reward =
      (await rankRewardItems(this.assetDataService, [toRank])).get(toRank) ??
      (await this.legacyRankReward(toRank));
    if (!reward) {
      return undefined;
    }

    const rankDoc = await this.playerRankService.findByRank(toRank, lang, {
      rank: 1,
      displayName: 1,
    });

    const assetNameField = reward.assetName as
      string | LocalizedText | undefined;
    const assetName =
      typeof assetNameField === 'string'
        ? assetNameField
        : assetNameField
          ? this.localService.translate(assetNameField, lang)
          : '';

    return removeUndefined<Partial<RankProgressPopUp>>({
      current_rank: toRank,
      rank_name: rankDoc.displayName ?? '',
      assetType: reward.assetType,
      assetId: reward.assetId,
      assetName,
    });
  }

  /** The admin `player-rank.rewardId` row, for a rank with no GDD item. */
  private async legacyRankReward(rank: PlayerRankNo) {
    const catalog = await this.playerRankService.findCatalogByRank(rank, {
      rewardId: 1,
    });
    if (!catalog?.rewardId) {
      return undefined;
    }
    const [full] = await this.gameDataService.getGameAndAssetFullDocs([
      String(catalog.rewardId),
    ]);
    return full?.assetData;
  }

  /**
   * Merges lobby peers with the settling player's DTO scores/position.
   * Ensures self is always present in the peer list (needed for elim lobby size / DP standing).
   * Rank placeholders here are overwritten later via loadPeerRanks overlay.
   */
  private overlaySelfPeer(args: RankSettleMatchArgs): RankSettlePeerEvidence[] {
    const byId = new Map<string, RankSettlePeerEvidence>();
    for (const peer of args.peers) {
      byId.set(String(peer.userId), {
        userId: String(peer.userId),
        rank: PlayerRankNo.SALIK,
        driftScore: peer.driftScore ?? 0,
        position: peer.position ?? 0,
      });
    }
    byId.set(args.userId, {
      userId: args.userId,
      rank: PlayerRankNo.SALIK,
      driftScore:
        args.dto.drift_score ?? byId.get(args.userId)?.driftScore ?? 0,
      position: args.dto.position ?? byId.get(args.userId)?.position ?? 0,
    });
    return [...byId.values()];
  }

  /**
   * Resolves PlayerRankNo for self + each peer userId (User.rank display field).
   * Self uses the already-loaded seasonal state rank; missing peers default to Salik.
   */
  private async loadPeerRanks(
    selfUserId: string,
    selfRank: PlayerRankNo,
    peerUserIds: string[],
  ): Promise<Map<string, PlayerRankNo>> {
    const ranks = new Map<string, PlayerRankNo>([[selfUserId, selfRank]]);
    const others = [
      ...new Set(
        peerUserIds.filter((id) => id && String(id) !== selfUserId).map(String),
      ),
    ];
    await Promise.all(
      others.map(async (id) => {
        const user = await this.userService.findLeanById(id, { rank: 1 });
        ranks.set(id, user?.rank ?? PlayerRankNo.SALIK);
      }),
    );
    return ranks;
  }
}
