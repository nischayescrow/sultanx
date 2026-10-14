import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
} from '@nestjs/common';
import { removeUndefined } from '@/utils/helperFunctions';
import { Language, MongoEntity } from '@/types/common.type';
import { GamemodeService } from '../gamemode/gamemode.service';
import { LocalizationService } from '../localization/localization.service';
import { RedisService } from '../redis/redis.service';
import { ScoreConfigService } from '../score-config/score-config.service';
import {
  CreateChallengeDto,
  UpdateChallengeDto,
} from './dto/challenge.dto';
import {
  CreateChallengeDocDto,
  UpdateChallengeDocDto,
} from './dto/challengeDoc.dto';
import { ChallengeRepository } from './repositories/challenge.repository';
import {
  Challenge,
  ChallengeStatus,
} from './schemas/challenge.schema';
import {
  ChallengeDoc,
  ChallengeFindAllResType,
  ChallengeFullDoc,
} from './types/challenge.type';

@Injectable()
export class ChallengeService {
  constructor(
    private readonly challengeRepo: ChallengeRepository,
    @Inject(forwardRef(() => GamemodeService))
    private readonly gameModeService: GamemodeService,
    private readonly redisService: RedisService,
    private readonly localService: LocalizationService,
    @Inject(forwardRef(() => ScoreConfigService))
    private readonly scoreConfigService: ScoreConfigService,
  ) {}

  private async invalidateCaches(id?: string) {
    await Promise.all([
      id ? this.redisService.del(`challenge:${id}`) : Promise.resolve(),
      this.redisService.delPattern('challenge:*'),
    ]);
  }

  private async invalidateScoreConfigCaches() {
    await this.redisService.delPattern('scoreConfig:*');
  }

  private async toEnglishDocument(
    doc: MongoEntity<Challenge>,
  ): Promise<ChallengeDoc> {
    const gameMode = await this.gameModeService.findById(String(doc.gameMode));

    return {
      id: String(doc._id),
      code: doc.code,
      name: doc.name?.en ?? '',
      description: doc.description?.en ?? null,
      gameMode: String(doc.gameMode),
      gameModeName: gameMode.data.name.en,
      status: doc.status,
      metric: doc.metric,
      firstXp: doc.firstXp,
      secondXp: doc.secondXp,
      thirdXp: doc.thirdXp,
      metaData: doc.metaData ?? {},
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
    };
  }

  private async toFullDocument(
    doc: MongoEntity<Challenge>,
  ): Promise<ChallengeFullDoc> {
    const gameMode = await this.gameModeService.findById(String(doc.gameMode));

    return {
      id: String(doc._id),
      code: doc.code,
      name: doc.name,
      description: doc.description ?? null,
      gameMode: String(doc.gameMode),
      gameModeName: gameMode.data.name.en,
      status: doc.status,
      metric: doc.metric,
      firstXp: doc.firstXp,
      secondXp: doc.secondXp,
      thirdXp: doc.thirdXp,
      metaData: doc.metaData ?? {},
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
    };
  }

  async findById(id: string): Promise<{ data: ChallengeFullDoc }> {
    const challengeId = id.trim();
    let challenge: MongoEntity<Challenge> | null = null;
    const cached = await this.redisService.get(`challenge:${challengeId}`);

    if (cached) {
      challenge = JSON.parse(cached) as MongoEntity<Challenge>;
    }

    if (!challenge) {
      challenge = await this.challengeRepo.findById(challengeId);
      await this.redisService.set(`challenge:${challengeId}`, challenge);
    }

    return { data: await this.toFullDocument(challenge) };
  }

  async findAll(limit = 10, page = 0): Promise<ChallengeFindAllResType> {
    const result = await this.challengeRepo.findAll(limit, page);
    return {
      data: await Promise.all(
        result.data.map((doc) => this.toEnglishDocument(doc)),
      ),
      total: result.total,
      page,
      limit,
    };
  }

  async search(
    text: string,
    limit = 10,
    page = 0,
  ): Promise<ChallengeFindAllResType> {
    const result = await this.challengeRepo.search(text.trim(), limit, page);
    return {
      data: await Promise.all(
        result.data.map((doc) => this.toEnglishDocument(doc)),
      ),
      total: result.total,
      page,
      limit,
    };
  }

  async create(createDto: CreateChallengeDto) {
    const code = createDto.code.trim().toUpperCase();
    const existing = await this.challengeRepo.findByCode(code);
    if (existing) {
      throw new BadRequestException(`Challenge code "${code}" already exists`);
    }

    await this.gameModeService.findById(createDto.gameMode);

    const name = createDto.name.trim();
    const description = createDto.description?.trim();

    const [arabicName, arabicDescription] = await Promise.all([
      this.localService.translateText(name, Language.ARABIC),
      description
        ? this.localService.translateText(description, Language.ARABIC)
        : Promise.resolve(null),
    ]);

    const payload: CreateChallengeDocDto = {
      code,
      name: { en: name, ar: arabicName },
      description: description
        ? { en: description, ar: arabicDescription ?? '' }
        : null,
      gameMode: createDto.gameMode,
      status: createDto.status ?? ChallengeStatus.INACTIVE,
      metric: createDto.metric,
      firstXp: createDto.firstXp,
      secondXp: createDto.secondXp,
      thirdXp: createDto.thirdXp,
      metaData: createDto.metaData ?? {},
    };

    const created = await this.challengeRepo.create(payload);
    await this.invalidateCaches(String(created._id));
    await this.invalidateScoreConfigCaches();

    return {
      message: 'Challenge created successfully',
      id: String(created._id),
    };
  }

  async updateById(id: string, updateDto: UpdateChallengeDto) {
    const challengeId = id.trim();
    await this.challengeRepo.findById(challengeId);
    const cleaned = removeUndefined<UpdateChallengeDto>(updateDto);
    const payload: UpdateChallengeDocDto = {};

    if (cleaned.code !== undefined) {
      const code = cleaned.code.trim().toUpperCase();
      const existing = await this.challengeRepo.findByCode(code);
      if (existing && String(existing._id) !== challengeId) {
        throw new BadRequestException(
          `Challenge code "${code}" already exists`,
        );
      }
      payload.code = code;
    }

    if (cleaned.gameMode !== undefined) {
      await this.gameModeService.findById(cleaned.gameMode);
      payload.gameMode = cleaned.gameMode;
    }

    if (cleaned.name !== undefined) {
      const name = cleaned.name.trim();
      payload.name = {
        en: name,
        ar: await this.localService.translateText(name, Language.ARABIC),
      };
    }

    if (cleaned.description !== undefined) {
      const description = cleaned.description?.trim();
      if (!description) {
        payload.description = null;
      } else {
        payload.description = {
          en: description,
          ar: await this.localService.translateText(
            description,
            Language.ARABIC,
          ),
        };
      }
    }

    if (cleaned.status !== undefined) payload.status = cleaned.status;
    if (cleaned.metric !== undefined) payload.metric = cleaned.metric;
    if (cleaned.firstXp !== undefined) payload.firstXp = cleaned.firstXp;
    if (cleaned.secondXp !== undefined) payload.secondXp = cleaned.secondXp;
    if (cleaned.thirdXp !== undefined) payload.thirdXp = cleaned.thirdXp;
    if (cleaned.metaData !== undefined) {
      payload.metaData = cleaned.metaData ?? {};
    }

    await this.challengeRepo.update(challengeId, payload);
    await this.invalidateCaches(challengeId);
    await this.invalidateScoreConfigCaches();

    return { message: 'Challenge updated successfully' };
  }

  async getDeleteStatus(id: string) {
    const challengeId = id.trim();
    await this.challengeRepo.findById(challengeId);
    const linkedScoreConfigs =
      await this.scoreConfigService.findLinkedToChallenge(challengeId);

    return {
      canDelete: linkedScoreConfigs.length === 0,
      linkedScoreConfigs,
    };
  }

  async deleteById(id: string) {
    const challengeId = id.trim();

    const isLinked =
      await this.scoreConfigService.isChallengeLinked(challengeId);
    if (isLinked) {
      throw new BadRequestException(
        'Challenge is linked to a score config. Remove it from score config before deleting.',
      );
    }

    await this.challengeRepo.deleteById(challengeId);
    await this.invalidateCaches(challengeId);
    await this.invalidateScoreConfigCaches();

    return { message: 'Challenge deleted successfully' };
  }

  /** True when any document still references this game mode. */
  async isGameModeUsed(gameModeId: string): Promise<boolean> {
    return this.challengeRepo.existsByGameMode(gameModeId);
  }
}
