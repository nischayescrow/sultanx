import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
} from '@nestjs/common';
import { throwNotFoundException } from '@/utils/notFoundException';
import { removeUndefined } from '@/utils/helperFunctions';
import { Language, MongoEntity } from '@/types/common.type';
import { ChallengeService } from '../challenge/challenge.service';
import { GamemodeService } from '../gamemode/gamemode.service';
import { LocalizationService } from '../localization/localization.service';
import { RedisService } from '../redis/redis.service';
import {
  CreateScoreConfigDto,
  UpdateScoreConfigDto,
} from './dto/score-config.dto';
import {
  DEFAULT_SCOREBOARD_LABELS,
  SCOREBOARD_LABEL_KEYS,
  type ScoreBoardLabelKey,
} from './defaults/default-scoreboard-labels';
import { ScoreConfigRepository } from './repositories/score-config.repository';
import {
  ScoreBoardLabelCopy,
  ScoreConfig,
  ScoreConfigStatus,
} from './schemas/score-config.schema';
import {
  ScoreConfigConstants,
  ScoreConfigDoc,
  ScoreConfigFindAllResType,
} from './types/score-config.type';

@Injectable()
export class ScoreConfigService {
  constructor(
    private readonly scoreConfigRepo: ScoreConfigRepository,
    @Inject(forwardRef(() => ChallengeService))
    private readonly challengeService: ChallengeService,
    @Inject(forwardRef(() => GamemodeService))
    private readonly gameModeService: GamemodeService,
    private readonly redisService: RedisService,
    private readonly localService: LocalizationService,
  ) {}

  private activeKey(gameModeId: string) {
    return `scoreConfig:active:${gameModeId}`;
  }

  private async invalidateCaches() {
    await this.redisService.delPattern('scoreConfig:*');
  }

  private mapChallengeIds(
    challenges?: { toString(): string }[] | string[] | null,
  ): string[] {
    return (challenges ?? []).map((id) => String(id));
  }

  private async ensureChallengesExist(challengeIds: string[]) {
    await Promise.all(
      challengeIds.map((id) => this.challengeService.findById(id)),
    );
  }

  private async buildLabels(
    input?: Partial<Record<ScoreBoardLabelKey, string>>,
    base: ScoreBoardLabelCopy = { ...DEFAULT_SCOREBOARD_LABELS },
  ): Promise<ScoreBoardLabelCopy> {
    const result = { ...base } as ScoreBoardLabelCopy;

    await Promise.all(
      SCOREBOARD_LABEL_KEYS.map(async (key) => {
        const en = input?.[key]?.trim();
        if (!en) {
          result[key] = base[key] ?? DEFAULT_SCOREBOARD_LABELS[key];
          return;
        }
        result[key] = {
          en,
          ar: await this.localService.translateText(en, Language.ARABIC),
        };
      }),
    );

    return result;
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
      challenges: this.mapChallengeIds(doc.challenges),
      enablePlayTime: doc.enablePlayTime,
      enableMatchResult: doc.enableMatchResult,
      enableWinStreak: doc.enableWinStreak,
      enableFirstMatchOfDay: doc.enableFirstMatchOfDay,
      enableChallengeExp: doc.enableChallengeExp,
      duration: doc.duration,
      intervalTime: doc.intervalTime,
      popUpCountDown: doc.popUpCountDown,
      inputCaps: this.normalizeInputCaps(doc.inputCaps),
      labels: doc.labels ?? { ...DEFAULT_SCOREBOARD_LABELS },
    };
  }

  private normalizeInputCaps(inputCaps: ScoreConfig['inputCaps']) {
    const fallback = inputCaps?.maxDriftScore ?? 500000;
    return {
      ...inputCaps,
      maxDriftScoreByRoom: inputCaps?.maxDriftScoreByRoom ?? {
        online: fallback,
        customPublic: fallback,
        customPrivate: fallback,
        training: fallback,
      },
    };
  }

  private async toDocument(
    doc: MongoEntity<ScoreConfig>,
  ): Promise<ScoreConfigDoc> {
    const gameMode = await this.gameModeService.findById(String(doc.gameMode));

    return {
      id: String(doc._id),
      gameMode: String(doc.gameMode),
      gameModeName: gameMode.data.name.en,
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
      challenges: this.mapChallengeIds(doc.challenges),
      enablePlayTime: doc.enablePlayTime,
      enableMatchResult: doc.enableMatchResult,
      enableWinStreak: doc.enableWinStreak,
      enableFirstMatchOfDay: doc.enableFirstMatchOfDay,
      enableChallengeExp: doc.enableChallengeExp,
      duration: doc.duration,
      intervalTime: doc.intervalTime,
      popUpCountDown: doc.popUpCountDown,
      inputCaps: this.normalizeInputCaps(doc.inputCaps),
      labels: doc.labels ?? { ...DEFAULT_SCOREBOARD_LABELS },
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
    };
  }

  private async ensureSingleActive(gameModeId: string, exceptId?: string) {
    await this.scoreConfigRepo.deactivateOthersByMode(gameModeId, exceptId);
  }

  private async assertActiveConfigRemains(
    gameModeId: string,
    configId: string,
  ): Promise<void> {
    const active = await this.scoreConfigRepo.findActiveByMode(gameModeId);
    if (!active || String(active._id) !== configId) {
      return;
    }

    throw new BadRequestException(
      'This game mode must keep one active score config. Activate another config for this game mode before deleting, deactivating, or moving this one.',
    );
  }

  private async assertCanCreateForGameMode(
    gameModeId: string,
    status: ScoreConfigStatus,
  ): Promise<void> {
    const active = await this.scoreConfigRepo.findActiveByMode(gameModeId);
    if (!active && status === ScoreConfigStatus.INACTIVE) {
      throw new BadRequestException(
        'This game mode has no active score config. Create this config as active, or activate an existing config first.',
      );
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

  async findById(id: string): Promise<{ data: ScoreConfigDoc }> {
    const configId = id.trim();
    let config: MongoEntity<ScoreConfig> | null = null;
    const cached = await this.redisService.get(`scoreConfig:${configId}`);

    if (cached) {
      config = JSON.parse(cached) as MongoEntity<ScoreConfig>;
    }

    if (!config) {
      config = await this.scoreConfigRepo.findById(configId);
      await this.redisService.set(`scoreConfig:${configId}`, config);
    }

    return { data: await this.toDocument(config) };
  }

  async findAll(limit = 10, page = 0): Promise<ScoreConfigFindAllResType> {
    const result = await this.scoreConfigRepo.findAll(limit, page);
    return {
      data: await Promise.all(result.data.map((doc) => this.toDocument(doc))),
      total: result.total,
      page,
      limit,
    };
  }

  async search(
    text: string,
    limit = 10,
    page = 0,
  ): Promise<ScoreConfigFindAllResType> {
    const result = await this.scoreConfigRepo.search(text.trim(), limit, page);
    return {
      data: await Promise.all(result.data.map((doc) => this.toDocument(doc))),
      total: result.total,
      page,
      limit,
    };
  }

  async getActive(gameModeId: string): Promise<{ data: ScoreConfigConstants }> {
    const modeId = gameModeId.trim();
    const cached = await this.redisService.get(this.activeKey(modeId));
    if (cached) {
      return { data: JSON.parse(cached) as ScoreConfigConstants };
    }

    const doc = await this.scoreConfigRepo.findActiveByMode(modeId);
    if (!doc) {
      throwNotFoundException(
        `Active score config not found for gameMode ${modeId}`,
        modeId,
      );
    }

    const constants = this.toConstants(doc);
    await this.redisService.set(this.activeKey(modeId), constants);
    return { data: constants };
  }

  async create(createDto: CreateScoreConfigDto) {
    await this.gameModeService.findById(createDto.gameMode);

    if (createDto.challenges?.length) {
      await this.ensureChallengesExist(createDto.challenges);
    }

    const status = createDto.status ?? ScoreConfigStatus.INACTIVE;
    await this.assertCanCreateForGameMode(createDto.gameMode, status);
    if (status === ScoreConfigStatus.ACTIVE) {
      await this.ensureSingleActive(createDto.gameMode);
    }

    const { labels: labelInput, ...rest } = createDto;
    const labels = await this.buildLabels(labelInput);

    const created = await this.scoreConfigRepo.create({
      ...rest,
      status,
      labels,
    });

    await this.invalidateCaches();
    await this.warmActiveCache();

    return {
      message: 'Score config created successfully',
      id: String(created._id),
    };
  }

  async updateById(id: string, updateDto: UpdateScoreConfigDto) {
    const configId = id.trim();
    const payload = removeUndefined<UpdateScoreConfigDto>(updateDto);
    const current = await this.scoreConfigRepo.findById(configId);

    if (payload.gameMode) {
      await this.gameModeService.findById(payload.gameMode);
    }

    if (payload.challenges?.length) {
      await this.ensureChallengesExist(payload.challenges);
    }

    const currentMode = String(current.gameMode);
    const nextStatus = payload.status ?? current.status;
    const nextMode = payload.gameMode ?? currentMode;

    if (
      current.status === ScoreConfigStatus.ACTIVE &&
      nextStatus === ScoreConfigStatus.INACTIVE
    ) {
      await this.assertActiveConfigRemains(currentMode, configId);
    }

    if (
      current.status === ScoreConfigStatus.ACTIVE &&
      payload.gameMode &&
      payload.gameMode !== currentMode
    ) {
      await this.assertActiveConfigRemains(currentMode, configId);
    }

    if (nextStatus === ScoreConfigStatus.ACTIVE) {
      await this.ensureSingleActive(nextMode, configId);
    }

    const { labels: labelInput, ...rest } = payload;
    const updatePayload: Record<string, unknown> = { ...rest };

    if (labelInput !== undefined) {
      updatePayload.labels = await this.buildLabels(
        labelInput,
        current.labels ?? { ...DEFAULT_SCOREBOARD_LABELS },
      );
    }

    await this.scoreConfigRepo.update(configId, updatePayload);
    await this.invalidateCaches();
    await this.warmActiveCache();

    return { message: 'Score config updated successfully' };
  }

  async isChallengeLinked(challengeId: string): Promise<boolean> {
    return this.scoreConfigRepo.existsByChallengeId(challengeId.trim());
  }

  async findLinkedToChallenge(challengeId: string) {
    const docs = await this.scoreConfigRepo.findByChallengeId(
      challengeId.trim(),
    );

    return Promise.all(
      docs.map(async (doc) => {
        const gameMode = await this.gameModeService.findById(
          String(doc.gameMode),
        );
        return {
          id: String(doc._id),
          gameModeName: gameMode.data.name.en,
        };
      }),
    );
  }

  async getDeleteStatus(id: string) {
    const configId = id.trim();
    const config = await this.scoreConfigRepo.findById(configId);
    const gameMode = await this.gameModeService.findById(
      String(config.gameMode),
    );
    const isActive = config.status === ScoreConfigStatus.ACTIVE;

    return {
      canDelete: !isActive,
      gameModeName: gameMode.data.name.en,
      version: config.version,
    };
  }

  async deleteById(id: string) {
    const configId = id.trim();
    const current = await this.scoreConfigRepo.findById(configId);
    await this.assertActiveConfigRemains(String(current.gameMode), configId);
    await this.scoreConfigRepo.deleteById(configId);
    await this.invalidateCaches();
    await this.warmActiveCache();

    return { message: 'Score config deleted successfully' };
  }

  /** True when any document still references this game mode. */
  async isGameModeUsed(gameModeId: string): Promise<boolean> {
    return this.scoreConfigRepo.existsByGameMode(gameModeId);
  }
}
