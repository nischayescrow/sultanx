import { forwardRef, Inject, Injectable, NotFoundException } from '@nestjs/common';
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
import { TEMP_SEASON_ID } from '../season/season.constants';
import { getLadderTier } from './rank-progression.engine';
import {
  playerRankStateCacheKey,
  playerRankStateUserPattern,
} from './rank-cache.keys';

export type PlayerRankStateClientView = {
  seasonId: number;
  rank: PlayerRankNo;
  subTier: RankSubTier;
  rankXp: number;
  xpPerSubTier: number;
  demotionShieldActive: boolean;
  duelWinStreak: number;
  peakRankThisSeason: PlayerRankNo;
  lastRankedMatchAt: Date | null;
  placementRemaining: number;
  /** Alias of xpPerSubTier for the client ladder bar. */
  rankXpTarget: number;
  /** True while placementRemaining > 0. Always false in v1. */
  placementBadge: boolean;
};

/**
 * v1 vs future season/BP:
 * - v1: temp seasonId=1, placementRemaining=0, placementBadge=false.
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
  ) {}

  private cacheKey(userId: string, seasonId: number) {
    return playerRankStateCacheKey(userId, seasonId);
  }

  async invalidateCache(userId: string, seasonId: number) {
    await this.redisService.del(this.cacheKey(userId, seasonId));
  }

  /** Drop every season cache for a user (account delete / future rollover). */
  async invalidateAllForUser(userId: string) {
    await this.redisService.delPattern(playerRankStateUserPattern(userId));
  }

  async resolveSeasonId(seasonId?: number): Promise<number> {
    if (seasonId !== undefined) {
      return seasonId;
    }
    try {
      const active = await this.seasonService.requireActiveSeason();
      return active.seasonId;
    } catch {
      return TEMP_SEASON_ID;
    }
  }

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
  ): Promise<MongoEntity<PlayerRankState>> {
    const sid = await this.resolveSeasonId(seasonId);
    const current = await this.ensureForUser(userId, sid);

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
   * Ladder widget for the authenticated player (creates seasonal row if missing).
   */
  async getMyClientView(userId: string): Promise<PlayerRankStateClientView> {
    const state = await this.ensureForUser(userId);
    return this.toClientView(state);
  }

  /**
   * Public ladder view. Does not create a row for the other player.
   */
  async getClientViewForUser(userId: string): Promise<PlayerRankStateClientView> {
    const sid = await this.resolveSeasonId();
    const existing = await this.findByUserAndSeason(userId, sid);
    if (existing) {
      return this.toClientView(existing);
    }

    const user = await this.userService.findLeanById(userId, { rank: 1 });
    const rank = user?.rank ?? PlayerRankNo.SALIK;
    return this.toClientView({
      seasonId: sid,
      rank,
      subTier: defaultSubTierForRank(rank),
      rankXp: 0,
      demotionShieldActive: false,
      duelWinStreak: 0,
      peakRankThisSeason: rank,
      lastRankedMatchAt: null,
      placementRemaining: 0,
    });
  }

  async getClientViewByPlayerId(
    playerId: string,
  ): Promise<PlayerRankStateClientView> {
    const user = await this.userService.existsByPlayerId(playerId);
    if (!user) {
      throw new NotFoundException('User not found');
    }
    return this.getClientViewForUser(String(user._id));
  }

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
  ): Promise<PlayerRankStateClientView> {
    const seasonId = state.seasonId ?? (await this.resolveSeasonId());
    const config = await this.rankConfigService.getActive();
    const tier = getLadderTier(config, state.rank);
    return {
      seasonId,
      rank: state.rank,
      subTier: state.subTier,
      rankXp: state.rankXp,
      xpPerSubTier: tier.xpPerSubTier,
      demotionShieldActive: state.demotionShieldActive,
      duelWinStreak: state.duelWinStreak,
      peakRankThisSeason: state.peakRankThisSeason,
      lastRankedMatchAt: state.lastRankedMatchAt ?? null,
      placementRemaining: state.placementRemaining ?? 0,
      rankXpTarget: tier.xpPerSubTier,
      placementBadge: (state.placementRemaining ?? 0) > 0,
    };
  }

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
