import {
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import { SeasonService } from '../season/season.service';
import { UserService } from '../user/user.service';
import { RedisService } from '../redis/redis.service';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import {
  PlayerRankState,
  RankSubTier,
} from './schemas/player-rank-state.schema';
import { PlayerRankStateRepository } from './repositories/player-rank-state.repository';
import {
  defaultSubTierForRank,
  isHigherOrEqualPrestige,
  PlayerRankStatePatch,
} from './types/player-rank-state.type';
import { RankConfigService } from '../rank-config/rank-config.service';
import { getLadderTier } from './rank-progression.engine';
import {
  playerRankStateCacheKey,
  playerRankStateUserPattern,
} from './rank-cache.keys';
import { PlayerRankService } from '../player-rank/player-rank.service';
import { GameDataService } from '../gameData/gameData.service';
import { AssetDataService } from '../assetData/assetData.service';
import { rankRewardItems } from './rank-reward-items';
import { AssetType } from '../assetData/schemas/assetData.schema';
import { GameSettingService } from '../game-setting/game-setting.service';
import { LocalizationService } from '../localization/localization.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { LocalizedText } from '../localization/schema/localizedText.schema';

type RankRewardStatus = 'locked' | 'claimed';

type RankClientView = {
  rank: PlayerRankNo;
  displayName: string;
  subTierCount: number;
  xpPerSubTier: number;
  cumulativeXpRequired: number;
  status: RankRewardStatus;
  assetName: string;
  assetType: AssetType;
  assetId: number;
  subTierMarkers?: { subTier: string }[];
};

export type PlayerRankStateClientView = {
  season: {
    seasonId: number;
    name: string;
    totalWeeks: number;
    startDate: Date;
    endDate: Date;
  };
  player: {
    rank: PlayerRankNo;
    subTier: RankSubTier;
    rankXp: number;
    cumulativeRankXp: number;
    demotionShieldActive: boolean;
  };
  ranks: RankClientView[];
};

/**
 * v1 vs future season/BP:
 * - v1: temp seasonId=1, placementRemaining=0.
 * - Future: SeasonRankResetService.softReset copies peakRankThisSeason through
 *   mapPeakRankToSoftReset, then 5 placement matches (14-day window).
 */
@Injectable()
export class PlayerRankStateService {
  constructor(
    private readonly stateRepo: PlayerRankStateRepository,
    private readonly seasonService: SeasonService,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    private readonly redisService: RedisService,
    private readonly rankConfigService: RankConfigService,
    private readonly playerRankService: PlayerRankService,
    private readonly gameDataService: GameDataService,
    private readonly assetDataService: AssetDataService,
    private readonly gameSettingService: GameSettingService,
    private readonly localizationService: LocalizationService,
  ) {}

  /** Picks LocalizedText for the viewer language with English fallback. */
  private localizeText(
    field: LocalizedText | string | undefined | null,
    lang: Language,
  ): string {
    if (!field) return '';
    if (typeof field === 'string') return field;
    return this.localizationService.translate(field, lang) ?? field.en ?? '';
  }

  /** Redis key helper for one user+season row. */
  private cacheKey(userId: string, seasonId: number) {
    return playerRankStateCacheKey(userId, seasonId);
  }

  /** Drops cached rank state for one user and season after a write. */
  async invalidateCache(userId: string, seasonId: number) {
    await this.redisService.del(this.cacheKey(userId, seasonId));
  }

  /** Drop every season cache for a user (account delete / future rollover). */
  async invalidateAllForUser(userId: string) {
    await this.redisService.delPattern(playerRankStateUserPattern(userId));
  }

  /**
   * Seasonal state on the current season, or null when no season is current
   * (BF19 §75.9): sign-up and match settlement skip rank instead of failing.
   */
  async ensureForCurrentSeason(userId: string) {
    const seasonId = await this.currentSeasonId();
    return seasonId === null ? null : this.ensureForUser(userId, seasonId);
  }

  /** The current season id, or null when none is current (BF19 §75.9). */
  async currentSeasonId(now?: Date): Promise<number | null> {
    return (await this.seasonService.currentSeason(now))?.seasonId ?? null;
  }

  /** Resolves target season: explicit id, otherwise the active season. */
  async resolveSeasonId(seasonId?: number): Promise<number> {
    if (seasonId !== undefined) {
      return seasonId;
    }

    const active = await this.seasonService.requireActiveSeason();
    return active.seasonId;
  }

  /** One page of a season's rows with highest rank `peakAtLeast` or higher (season-end trail). */
  async listSeasonPeaks(opts: {
    seasonId: number;
    peakAtLeast: PlayerRankNo;
    afterId?: string;
    limit: number;
  }) {
    return this.stateRepo.findSeasonPeaks(opts);
  }

  /** Reads seasonal state with Redis cache when no projection is requested. */
  async findByUserAndSeason(
    userId: string,
    seasonId?: number,
    projection?: MongoProjection,
  ): Promise<MongoEntity<PlayerRankState> | null> {
    const sid = await this.resolveSeasonId(seasonId);

    if (!projection) {
      const cached = await this.redisService.get(this.cacheKey(userId, sid));
      if (cached) {
        return JSON.parse(cached);
      }
    }

    const doc = await this.stateRepo.findByUserAndSeason(
      userId,
      sid,
      projection,
    );

    if (doc && !projection) {
      await this.redisService.set(this.cacheKey(userId, sid), doc);
    }

    return doc;
  }

  /**
   * Idempotent: creates Salik (or current User.rank) state for the active season.
   */
  async ensureForUser(
    userId: string,
    seasonId?: number,
  ): Promise<MongoEntity<PlayerRankState>> {
    const sid = await this.resolveSeasonId(seasonId);
    const existing = await this.stateRepo.findByUserAndSeason(userId, sid);
    if (existing) {
      if (!(await this.redisService.get(this.cacheKey(userId, sid)))) {
        await this.redisService.set(this.cacheKey(userId, sid), existing);
      }
      return existing;
    }

    const user = await this.userService.findLeanById(userId, { rank: 1 });
    const rank = user ? user.rank : PlayerRankNo.SALIK;
    const subTier = defaultSubTierForRank(rank);

    try {
      const created = await this.stateRepo.create({
        userId,
        seasonId: sid,
        rank,
        subTier,
        rankXp: 0,
        demotionShieldActive: false,
        duelWinStreak: 0,
        lastRankedMatchAt: null,
        lastDecayAt: null,
        placementRemaining: 0,
        peakRankThisSeason: rank,
      });
      const lean = created.toObject() as MongoEntity<PlayerRankState>;
      await this.redisService.set(this.cacheKey(userId, sid), lean);
      return lean;
    } catch (error: any) {
      // Race: another request created the unique (userId, seasonId) row.
      if (error?.code === 11000) {
        return this.stateRepo.requireByUserAndSeason(userId, sid);
      }
      throw error;
    }
  }

  async updateState(
    userId: string,
    patch: PlayerRankStatePatch,
    seasonId?: number,
    /**
     * When provided (e.g. settle already called ensureForUser), skips another
     * ensureForUser + season resolve for peak-rank merge / sid.
     */
    knownCurrent?: Pick<PlayerRankState, 'peakRankThisSeason' | 'seasonId'>,
  ): Promise<MongoEntity<PlayerRankState>> {
    const sid =
      seasonId ?? knownCurrent?.seasonId ?? (await this.resolveSeasonId());
    const current = knownCurrent ?? (await this.ensureForUser(userId, sid));

    const nextPatch = { ...patch };
    if (
      nextPatch.rank !== undefined &&
      nextPatch.peakRankThisSeason === undefined &&
      isHigherOrEqualPrestige(nextPatch.rank, current.peakRankThisSeason)
    ) {
      nextPatch.peakRankThisSeason = nextPatch.rank;
    }

    const updated = await this.stateRepo.updateByUserAndSeason(
      userId,
      sid,
      nextPatch,
    );
    await this.invalidateCache(userId, sid);
    await this.redisService.set(this.cacheKey(userId, sid), updated);

    if (nextPatch.rank !== undefined) {
      await this.syncUserDisplayRank(userId, nextPatch.rank);
    }

    return updated;
  }

  /**
   * Denormalize ladder rank onto User.rank for lobby / friends / profile.
   */
  async syncUserDisplayRank(userId: string, rank: PlayerRankNo): Promise<void> {
    const user = await this.userService.findLeanById(userId, { rank: 1 });
    if (!user || user.rank === rank) {
      return;
    }
    await this.userService.updateById(userId, { rank });
  }

  /**
   * Test/migration helper: ensure a seasonal rank-state row exists for every user.
   * Idempotent — existing rows for the active season are left as-is.
   */
  async seedForAllUsers(): Promise<{
    ok: boolean;
    totalUsers: number;
    ensured: number;
    seasonId: number;
  }> {
    const seasonId = await this.resolveSeasonId();
    const users = await this.userService.findAll({ _id: 1 });
    if (!users?.length) {
      return { ok: true, totalUsers: 0, ensured: 0, seasonId };
    }

    await Promise.all(
      users.map((user) => this.ensureForUser(String(user._id), seasonId)),
    );

    return {
      ok: true,
      totalUsers: users.length,
      ensured: users.length,
      seasonId,
    };
  }

  /**
   * Ladder widget for the authenticated player (creates seasonal row if missing).
   */
  async getMyClientView(userId: string): Promise<PlayerRankStateClientView> {
    const [state, lang] = await Promise.all([
      this.ensureForUser(userId),
      this.gameSettingService.getUserLang(userId),
    ]);
    return this.toClientView(state, lang);
  }

  /**
   * Public ladder view. Does not create a row for the other player.
   */
  async getClientViewForUser(
    userId: string,
    viewerId?: string,
  ): Promise<PlayerRankStateClientView> {
    const sid = await this.resolveSeasonId();
    const lang = await this.gameSettingService.getUserLang(viewerId ?? userId);
    const existing = await this.findByUserAndSeason(userId, sid);
    if (existing) {
      return this.toClientView(existing, lang);
    }

    const user = await this.userService.findLeanById(userId, { rank: 1 });
    const rank = user?.rank ?? PlayerRankNo.SALIK;
    return this.toClientView(
      {
        seasonId: sid,
        rank,
        subTier: defaultSubTierForRank(rank),
        rankXp: 0,
        demotionShieldActive: false,
        duelWinStreak: 0,
        peakRankThisSeason: rank,
        lastRankedMatchAt: null,
        placementRemaining: 0,
      },
      lang,
    );
  }

  /** Ladder view looked up by public playerId (not Mongo user id). */
  async getClientViewByPlayerId(
    playerId: string,
    viewerId?: string,
  ): Promise<PlayerRankStateClientView> {
    const user = await this.userService.existsByPlayerId(playerId);
    if (!user) {
      throw new NotFoundException('User not found');
    }
    return this.getClientViewForUser(String(user._id), viewerId);
  }

  /** Assembles season header, player bar, and rank reward ladder for the client. */
  private async toClientView(
    state: Pick<
      PlayerRankState,
      | 'seasonId'
      | 'rank'
      | 'subTier'
      | 'rankXp'
      | 'demotionShieldActive'
      | 'duelWinStreak'
      | 'peakRankThisSeason'
      | 'lastRankedMatchAt'
      | 'placementRemaining'
    > & { seasonId?: number },
    lang: Language,
  ): Promise<PlayerRankStateClientView> {
    const seasonId = state.seasonId ?? (await this.resolveSeasonId());
    const [season, config, rankCatalog] = await Promise.all([
      this.seasonService.requireActiveSeason(),
      this.rankConfigService.getActive(),
      this.playerRankService.findAll({
        rank: 1,
        displayName: 1,
        rewardId: 1,
      }),
    ]);
    const ladder = [...config.ladder].sort((a, b) => b.rank - a.rank);
    const catalogByRank = new Map(rankCatalog.map((row) => [row.rank, row]));
    // Each rank's reward is its GDD rank-up item (DEC-041 for Ameer); only a
    // rank with none (Salik) or an unresolved id reads player-rank.rewardId.
    const items = await rankRewardItems(
      this.assetDataService,
      ladder.map((tier) => tier.rank),
    );
    const legacyTiers = ladder.filter((tier) => !items.has(tier.rank));
    const legacyIds = legacyTiers.map((tier) => {
      const rewardId = catalogByRank.get(tier.rank)?.rewardId;
      if (!rewardId) {
        throw new NotFoundException(`Rank ${tier.rank} reward not found`);
      }
      return String(rewardId);
    });
    const legacyDocs = legacyIds.length
      ? await this.gameDataService.getGameAndAssetFullDocs(legacyIds)
      : [];
    const legacyByRank = new Map(
      legacyTiers.map((tier, index) => [
        tier.rank,
        legacyDocs[index].assetData,
      ]),
    );

    let cumulativeRequired = 0;
    const ranks: RankClientView[] = ladder.map((tier) => {
      const catalog = catalogByRank.get(tier.rank);
      if (!catalog) {
        throw new NotFoundException(`Rank ${tier.rank} not found`);
      }
      const reward = items.get(tier.rank) ?? legacyByRank.get(tier.rank)!;
      const view: RankClientView = {
        rank: tier.rank,
        displayName: this.localizeText(catalog.displayName, lang),
        subTierCount: tier.subTierCount,
        xpPerSubTier: tier.xpPerSubTier,
        cumulativeXpRequired: cumulativeRequired,
        status: state.peakRankThisSeason <= tier.rank ? 'claimed' : 'locked',
        assetName: this.localizeText(reward.assetName, lang),
        assetType: reward.assetType,
        assetId: reward.assetId,
      };

      if (tier.subTierCount > 0) {
        view.subTierMarkers = Array.from(
          { length: tier.subTierCount },
          (_, markerIndex) => ({
            subTier: ['I', 'II', 'III'][markerIndex] ?? String(markerIndex + 1),
          }),
        );
      }

      cumulativeRequired += Math.max(1, tier.subTierCount) * tier.xpPerSubTier;
      return view;
    });

    const currentTier = getLadderTier(config, state.rank);
    const currentRankBase =
      ranks.find((rank) => rank.rank === state.rank)?.cumulativeXpRequired ?? 0;
    const clearedSubTiers =
      currentTier.subTierCount > 0 ? Math.max(0, state.subTier - 1) : 0;
    const maxLadderXp =
      ranks.find((rank) => rank.rank === PlayerRankNo.SULTAN_X)
        ?.cumulativeXpRequired ?? cumulativeRequired;
    const cumulativeRankXp = Math.min(
      maxLadderXp,
      currentRankBase +
        clearedSubTiers * currentTier.xpPerSubTier +
        state.rankXp,
    );

    return {
      season: {
        seasonId,
        name: this.localizeText(season.name, lang),
        totalWeeks: season.totalWeeks,
        startDate: season.startDate,
        endDate: season.endDate,
      },
      player: {
        rank: state.rank,
        subTier: state.subTier,
        rankXp: state.rankXp,
        cumulativeRankXp,
        demotionShieldActive: state.demotionShieldActive,
      },
      ranks,
    };
  }

  /** Deletes all seasonal rows and clears Redis keys on account removal. */
  async deleteByUserId(userId: string) {
    const states = await this.stateRepo.findByUserId(userId, {
      seasonId: 1,
    });
    await this.stateRepo.deleteByUserId(userId);
    await Promise.all([
      ...states.map((s) => this.invalidateCache(userId, s.seasonId)),
      this.invalidateAllForUser(userId),
    ]);
    return { status: true };
  }
}
