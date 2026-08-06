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

  private async resolveLang(userId?: string): Promise<Language> {
    if (!userId) return Language.ENGLISH;
    return this.gamesettService.getUserLang(userId);
  }

  private async toResDoc(
    doc: MongoEntity<Challenge>,
    lang: Language,
  ): Promise<ChallengeResDoc> {
    let gameModeName: string | undefined;
    try {
      const gameMode = await this.gameModeService.findById(
        String(doc.gameMode),
      );
      gameModeName = this.localService.translate(gameMode.data.name, lang);
    } catch {
      gameModeName = undefined;
    }

    return {
      id: String(doc._id),
      code: doc.code,
      name: this.localService.translate(doc.name, lang),
      description: doc.description
        ? this.localService.translate(doc.description, lang)
        : null,
      gameMode: String(doc.gameMode),
      gameModeName,
    };
  }

  /**
   * Raw Mongo entity: shared Redis key with admin (`challenge:{id}`).
   * Only caches active docs returned by the repo.
   */
  private async getEntityById(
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

  async findById(
    id: string,
    userId?: string,
    projection?: MongoProjection,
  ): Promise<{ data: ChallengeResDoc }> {
    const lang = await this.resolveLang(userId);
    const challenge = await this.getEntityById(id, projection);
    return { data: await this.toResDoc(challenge, lang) };
  }

  async findByCode(
    code: string,
    userId?: string,
  ): Promise<{ data: ChallengeResDoc }> {
    const lang = await this.resolveLang(userId);
    const normalized = code.trim().toUpperCase();
    const cacheKey = `challenge:code:${normalized}`;

    let challenge: MongoEntity<Challenge> | null = null;
    const cached = await this.redisService.get(cacheKey);
    if (cached) {
      challenge = JSON.parse(cached) as MongoEntity<Challenge>;
    }

    if (!challenge) {
      challenge = await this.challengeRepo.findByCode(normalized);
      await this.redisService.set(cacheKey, challenge);
      await this.redisService.set(
        `challenge:${String(challenge._id)}`,
        challenge,
      );
    }

    return { data: await this.toResDoc(challenge, lang) };
  }

  async findAll(
    limit = 10,
    page = 0,
    userId?: string,
  ): Promise<ChallengeFindAllResType> {
    const lang = await this.resolveLang(userId);
    const cacheKey = `challenge:list:active:lang:${lang}:${limit}:${page}`;

    const cached = await this.redisService.get(cacheKey);
    if (cached) {
      return JSON.parse(cached) as ChallengeFindAllResType;
    }

    const result = await this.challengeRepo.findAllActive(limit, page);
    const data = await Promise.all(
      result.data.map((doc) => this.toResDoc(doc, lang)),
    );

    // Warm per-id keys (same prefix admin invalidates).
    await Promise.all(
      result.data.map((doc) =>
        this.redisService.set(`challenge:${String(doc._id)}`, doc),
      ),
    );

    const response: ChallengeFindAllResType = {
      data,
      total: result.total,
      page,
      limit,
    };
    await this.redisService.set(cacheKey, response);
    return response;
  }

  async findAllByMode(
    gameModeId: string,
    userId?: string,
  ): Promise<{ data: ChallengeResDoc[] }> {
    const lang = await this.resolveLang(userId);
    const modeId = gameModeId.trim();
    const cacheKey = `challenge:list:mode:${modeId}:lang:${lang}`;

    const cached = await this.redisService.get(cacheKey);
    if (cached) {
      return { data: JSON.parse(cached) as ChallengeResDoc[] };
    }

    // Ensure game mode exists (and is active for the client).
    await this.gameModeService.findById(modeId);

    const docs = await this.challengeRepo.findAllActiveByMode(modeId);
    const data = await Promise.all(docs.map((doc) => this.toResDoc(doc, lang)));

    await Promise.all(
      docs.map((doc) =>
        this.redisService.set(`challenge:${String(doc._id)}`, doc),
      ),
    );

    await this.redisService.set(cacheKey, data);
    return { data };
  }
}
