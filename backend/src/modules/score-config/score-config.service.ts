import { Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { ScoreConfigRepository } from './repository/score-config.repository';
import { RedisService } from '../redis/redis.service';
import {
  CreateScoreConfigDto,
  UpdateScoreConfigDto,
} from './dto/score-config.dto';
import {
  ScoreConfig,
  ScoreConfigStatus,
} from './schemas/score-config.schema';
import { SCORE_CONFIG_DEFAULTS } from './score-config.defaults';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { removeUndefined } from '@/utils/helperFunctions';
import { ScoreConfigConstants } from './types/score-config.types';

@Injectable()
export class ScoreConfigService implements OnModuleInit {
  constructor(
    private readonly scoreConfigRepo: ScoreConfigRepository,
    private readonly redisService: RedisService,
  ) {}

  async onModuleInit() {
    try {
      await this.ensureDefaultsSeeded();
      await this.warmActiveCache();
    } catch (error) {
      console.log(error);
      process.exit(1);
    }
  }

  private activeKey(gameModeId: string) {
    return `scoreConfig:active:${gameModeId}`;
  }

  private async invalidateAllCaches() {
    await this.redisService.delPattern('scoreConfig:*');
  }

  private toConstants(doc: MongoEntity<ScoreConfig>): ScoreConfigConstants {
    return {
      gameMode: String(doc.gameMode),
      version: doc.version,
      status: doc.status,
      driftPointsPerExp: doc.driftPointsPerExp,
      driftPointExpPerUnit: doc.driftPointExpPerUnit,
      longestDriftBaseSeconds: doc.longestDriftBaseSeconds,
      longestDriftExpPerSecond: doc.longestDriftExpPerSecond,
      speedBaseSpeed: doc.speedBaseSpeed,
      speedBaseXp: doc.speedBaseXp,
      speedExponent: doc.speedExponent,
      speedCapSpeed: doc.speedCapSpeed,
      speedCapXp: doc.speedCapXp,
      matchWinExp: doc.matchWinExp,
      matchLossExp: doc.matchLossExp,
      matchDrawExp: doc.matchDrawExp,
      winStreakTiers: doc.winStreakTiers,
      firstMatchOfDayExp: doc.firstMatchOfDayExp,
      playTimeBaseSeconds: doc.playTimeBaseSeconds,
      playTimeExpPerSecond: doc.playTimeExpPerSecond,
      softCurrencyRatio: doc.softCurrencyRatio,
      enablePlayTime: doc.enablePlayTime,
      enableMatchResult: doc.enableMatchResult,
      enableWinStreak: doc.enableWinStreak,
      enableFirstMatchOfDay: doc.enableFirstMatchOfDay,
      enableChallengeExp: doc.enableChallengeExp,
      inputCaps: doc.inputCaps,
    };
  }

  /** Ensure only one ACTIVE config per gameMode. */
  private async ensureSingleActive(gameModeId: string, exceptId?: string) {
    await this.scoreConfigRepo.deactivateOthersByMode(gameModeId, exceptId);
  }

  async ensureDefaultsSeeded() {
    for (const defaults of SCORE_CONFIG_DEFAULTS) {
      const existing = await this.scoreConfigRepo.findActiveByMode(
        defaults.gameMode,
      );
      if (!existing) {
        await this.scoreConfigRepo.create({
          ...defaults,
          status: ScoreConfigStatus.ACTIVE,
        });
      }
    }
  }

  async warmActiveCache() {
    const activeDocs = await this.scoreConfigRepo.findAllActive();
    await Promise.all(
      activeDocs.map((doc) =>
        this.redisService.set(
          this.activeKey(String(doc.gameMode)),
          this.toConstants(doc),
        ),
      ),
    );
  }

  async getActive(gameModeId: string): Promise<ScoreConfigConstants> {
    const cached = await this.redisService.get(this.activeKey(gameModeId));
    if (cached) {
      return JSON.parse(cached) as ScoreConfigConstants;
    }

    const doc = await this.scoreConfigRepo.findActiveByMode(gameModeId);
    if (!doc) {
      throw new NotFoundException(
        `Active score config not found for gameMode ${gameModeId}`,
      );
    }

    const constants = this.toConstants(doc);
    await this.redisService.set(this.activeKey(gameModeId), constants);
    return constants;
  }

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<ScoreConfig> }> {
    if (!projection) {
      const cached = await this.redisService.get(`scoreConfig:${id}`);
      if (cached) {
        return { data: JSON.parse(cached) };
      }
    }

    const findDoc = await this.scoreConfigRepo.findById(id, projection);

    if (!projection) {
      await this.redisService.set(`scoreConfig:${id}`, findDoc);
    }

    return { data: findDoc };
  }

  async findAll(
    limit = 20,
    page = 0,
  ): Promise<{ data: MongoEntity<ScoreConfig>[]; total: number }> {
    const cacheKey = `scoreConfig:all:${limit}:${page}`;
    const cached = await this.redisService.get(cacheKey);
    if (cached) {
      return JSON.parse(cached);
    }

    const result = await this.scoreConfigRepo.findAll(limit, page);
    await this.redisService.set(cacheKey, result);
    return result;
  }

  async create(createDto: CreateScoreConfigDto) {
    const status = createDto.status ?? ScoreConfigStatus.INACTIVE;

    if (status === ScoreConfigStatus.ACTIVE) {
      await this.ensureSingleActive(createDto.gameMode);
    }

    const created = await this.scoreConfigRepo.create({
      ...createDto,
      status,
    });
    await this.invalidateAllCaches();
    await this.warmActiveCache();
    return created;
  }

  async updateById(id: string, updateDto: UpdateScoreConfigDto) {
    const payload = removeUndefined<UpdateScoreConfigDto>(updateDto);
    const current = await this.scoreConfigRepo.findById(id);
    const nextStatus = payload.status ?? current.status;
    const nextMode = payload.gameMode ?? String(current.gameMode);

    if (nextStatus === ScoreConfigStatus.ACTIVE) {
      await this.ensureSingleActive(nextMode, id);
    }

    const updated = await this.scoreConfigRepo.update(id, payload);
    await this.invalidateAllCaches();
    await this.warmActiveCache();
    return updated;
  }

  async deleteById(id: string) {
    const deleted = await this.scoreConfigRepo.delete(id);
    await this.invalidateAllCaches();
    await this.warmActiveCache();
    return deleted;
  }

  async seed() {
    await this.ensureDefaultsSeeded();
    await this.invalidateAllCaches();
    await this.warmActiveCache();
    return { status: true, message: 'Score configs seeded' };
  }
}
