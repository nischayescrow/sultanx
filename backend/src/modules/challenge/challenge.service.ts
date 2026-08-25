import { Injectable } from '@nestjs/common';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { GameSettingService } from '../game-setting/game-setting.service';
import { GamemodeService } from '../gamemode/gamemode.service';
import { LocalizationService } from '../localization/localization.service';
import { RedisService } from '../redis/redis.service';
import { ChallengeRepository } from './repositories/challenge.repository';
import { Challenge, ChallengeStatus } from './schemas/challenge.schema';
import {
  ChallengeClientResDoc,
  ChallengeFindAllResType,
  ChallengeResDoc,
} from './types/challenge.type';

@Injectable()
export class ChallengeService {
  constructor(
    private readonly challengeRepo: ChallengeRepository,
    private readonly gameModeService: GamemodeService,
    private readonly gamesettService: GameSettingService,
    private readonly redisService: RedisService,
    private readonly localService: LocalizationService,
  ) {}

  private async toResDoc(
    doc: MongoEntity<Challenge>,
  ): Promise<ChallengeClientResDoc> {
    return {
      code: doc.code,
      duration: doc.duration,
      intervalTime: doc.intervalTime,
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

  async findAll(): Promise<ChallengeClientResDoc[]> {
    const cacheKey = `challenge:list:active`;

    const cached = await this.redisService.get(cacheKey);
    if (cached) {
      return JSON.parse(cached) as ChallengeClientResDoc[];
    }

    const result = await this.challengeRepo.findAllActive();
    const data = await Promise.all(
      result.data.map((doc) => this.toResDoc(doc)),
    );

    await this.redisService.set(cacheKey, data);
    return data;
  }
}
