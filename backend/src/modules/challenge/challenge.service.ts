import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { GameSettingService } from '../game-setting/game-setting.service';
import { GamemodeService } from '../gamemode/gamemode.service';
import { LocalizationService } from '../localization/localization.service';
import { RedisService } from '../redis/redis.service';
import { ScoreConfigService } from '../score-config/score-config.service';
import { ChallengeRepository } from './repositories/challenge.repository';
import { Challenge, ChallengeStatus } from './schemas/challenge.schema';
import {
  ChallengeClientItem,
  ChallengeFindAllClientRes,
} from './types/challenge.type';
import { Language } from '../game-setting/schemas/game-setting.schema';

const FREE_TO_PLAY_IDENTITY = 'FreeToPlay';

@Injectable()
export class ChallengeService {
  constructor(
    private readonly challengeRepo: ChallengeRepository,
    private readonly gameModeService: GamemodeService,
    private readonly gamesettService: GameSettingService,
    private readonly redisService: RedisService,
    private readonly localService: LocalizationService,
    @Inject(forwardRef(() => ScoreConfigService))
    private readonly scoreConfigService: ScoreConfigService,
  ) {}

  private toClientItem(
    doc: MongoEntity<Challenge>,
    language: Language = Language.ENGLISH,
  ): ChallengeClientItem {
    return {
      code: doc.code,
      name: this.localService.translate(doc.name, language),
      xpByRank: [doc.firstXp, doc.secondXp, doc.thirdXp],
    };
  }

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<Challenge>> {
    const challengeId = id.trim();

    if (!projection) {
      const cached = await this.redisService.get(`challenge:${challengeId}`);
      if (cached) {
        const parsed = JSON.parse(cached) as MongoEntity<Challenge>;
        // Admin may cache inactive docs; client only serves active.
        if (parsed?.status === ChallengeStatus.ACTIVE) {
          return parsed;
        }
      }
    }

    const challenge = await this.challengeRepo.findById(
      challengeId,
      projection,
    );

    if (!projection) {
      await this.redisService.set(`challenge:${challengeId}`, challenge);
    }

    return challenge;
  }

  private async getFreeToPlayTimings(): Promise<{
    duration: number;
    intervalTime: number;
    popUpCountDown: number;
  }> {
    try {
      const ids = await this.gameModeService.getIdsByIdentities([
        FREE_TO_PLAY_IDENTITY,
      ]);
      const freeToPlayId = ids.get(FREE_TO_PLAY_IDENTITY);
      if (!freeToPlayId) {
        return { duration: 0, intervalTime: 0, popUpCountDown: 0 };
      }

      const config = await this.scoreConfigService.getActive(freeToPlayId);
      return {
        duration: config.duration ?? 0,
        intervalTime: config.intervalTime ?? 0,
        popUpCountDown: config.popUpCountDown ?? 0,
      };
    } catch {
      return { duration: 0, intervalTime: 0, popUpCountDown: 0 };
    }
  }

  async findAll(userId: string): Promise<ChallengeFindAllClientRes> {
    const userLang = await this.gamesettService.getUserLang(userId);
    const cacheKey = `challenge:list:active:v2:lang:${userLang}`;

    let challenges: ChallengeClientItem[];
    const cached = await this.redisService.get(cacheKey);
    if (cached) {
      challenges = JSON.parse(cached) as ChallengeClientItem[];
    } else {
      const result = await this.challengeRepo.findAllActive();
      challenges = result.data.map((doc) => this.toClientItem(doc, userLang));
      await this.redisService.set(cacheKey, challenges);
    }

    const timings = await this.getFreeToPlayTimings();

    return {
      duration: timings.duration,
      intervalTime: timings.intervalTime,
      popUpCountDown: timings.popUpCountDown,
      challenges,
    };
  }
}
