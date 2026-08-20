import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import { SeasonService } from '../season/season.service';
import { UserService } from '../user/user.service';
import { RedisService } from '../redis/redis.service';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { PlayerRankState } from './schemas/player-rank-state.schema';
import { PlayerRankStateRepository } from './repositories/player-rank-state.repository';
import {
  defaultSubTierForRank,
  isHigherOrEqualPrestige,
  PlayerRankStatePatch,
} from './types/player-rank-state.type';
import { TEMP_SEASON_ID } from '../season/season.constants';

@Injectable()
export class PlayerRankStateService {
  constructor(
    private readonly stateRepo: PlayerRankStateRepository,
    private readonly seasonService: SeasonService,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    private readonly redisService: RedisService,
  ) {}

  private cacheKey(userId: string, seasonId: number) {
    return `playerRankState:${userId}:${seasonId}`;
  }

  private async invalidateCache(userId: string, seasonId: number) {
    await this.redisService.del(this.cacheKey(userId, seasonId));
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
    const rank = (user?.rank as PlayerRankNo | undefined) ?? PlayerRankNo.SALIK;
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
  async syncUserDisplayRank(
    userId: string,
    rank: PlayerRankNo,
  ): Promise<void> {
    const user = await this.userService.findLeanById(userId, { rank: 1 });
    if (!user || user.rank === rank) {
      return;
    }
    await this.userService.updateById(userId, { rank });
  }

  async deleteByUserId(userId: string) {
    const states = await this.stateRepo.findByUserId(userId, {
      seasonId: 1,
    });
    await this.stateRepo.deleteByUserId(userId);
    await Promise.all(
      states.map((s) => this.invalidateCache(userId, s.seasonId)),
    );
    return { status: true };
  }
}
