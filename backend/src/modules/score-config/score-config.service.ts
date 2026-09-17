import {
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { ScoreConfigRepository } from './repository/score-config.repository';
import { RedisService } from '../redis/redis.service';
import { ScoreConfig } from './schemas/score-config.schema';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { ScoreConfigConstants } from './types/score-config.types';
import { ChallengeService } from '../challenge/challenge.service';
import { Challenge } from '../challenge/schemas/challenge.schema';
import { DEFAULT_SCOREBOARD_LABELS } from './defaults/default-scoreboard-labels';

@Injectable()
export class ScoreConfigService implements OnModuleInit {
  constructor(
    private readonly scoreConfigRepo: ScoreConfigRepository,
    private readonly redisService: RedisService,
    @Inject(forwardRef(() => ChallengeService))
    private readonly challengeService: ChallengeService,
  ) {}

  /** Fail fast on boot if active score configs cannot be cached. */
  async onModuleInit() {
    try {
      await this.warmActiveCache();
    } catch (error) {
      console.log(error);
      process.exit(1);
    }
  }

  /** Redis key for the resolved active config per game mode. */
  private activeKey(gameModeId: string) {
    return `scoreConfig:active:${gameModeId}`;
  }

  /** Map Mongo score config into calculator constants with cap/label defaults. */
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
      duration: doc.duration,
      intervalTime: doc.intervalTime,
      popUpCountDown: doc.popUpCountDown,
      inputCaps: {
        ...doc.inputCaps,
        maxDriftScoreByRoom: doc.inputCaps?.maxDriftScoreByRoom ?? {
          online: doc.inputCaps?.maxDriftScore ?? 500000,
          customPublic: doc.inputCaps?.maxDriftScore ?? 500000,
          customPrivate: doc.inputCaps?.maxDriftScore ?? 500000,
          training: doc.inputCaps?.maxDriftScore ?? 500000,
        },
      },
      labels: doc.labels ?? { ...DEFAULT_SCOREBOARD_LABELS },
      challenges: [] as MongoEntity<Challenge>[],
    };
  }

  /** Hydrate linked challenge definitions for micro-challenge XP lines. */
  private async attachChallenges(
    doc: MongoEntity<ScoreConfig>,
    constants: ScoreConfigConstants,
  ): Promise<ScoreConfigConstants> {
    const challengeIds = doc.challenges ?? [];
    if (challengeIds.length === 0) return constants;

    const resolved = await Promise.all(
      challengeIds.map((challenge) =>
        this.challengeService.findActiveByIdOrNull(String(challenge)),
      ),
    );
    constants.challenges = resolved.filter(
      (challenge): challenge is MongoEntity<Challenge> => challenge !== null,
    );
    return constants;
  }

  /** Preload every ACTIVE config (with challenges) into Redis at startup. */
  async warmActiveCache() {
    const activeDocs = await this.scoreConfigRepo.findAllActive();
    await Promise.all(
      activeDocs.map(async (doc) => {
        const constants = await this.attachChallenges(
          doc,
          this.toConstants(doc),
        );
        await this.redisService.set(
          this.activeKey(String(doc.gameMode)),
          constants,
        );
      }),
    );
  }

  /** Hot path for match settle: Redis first, else DB + cache write. */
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

    const constants = await this.attachChallenges(doc, this.toConstants(doc));
    await this.redisService.set(this.activeKey(gameModeId), constants);
    return constants;
  }

  /** Admin read of a score config document with optional Redis cache. */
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

  /** Paginated list of score configs for tooling/admin APIs. */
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
}
