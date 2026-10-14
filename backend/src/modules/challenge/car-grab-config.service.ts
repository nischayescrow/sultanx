import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Language, MongoEntity } from '@/types/common.type';
import { AssetType } from '../asset-data/schemas/assetData.schema';
import { GameDataService } from '../game-data/game-data.service';
import { GamemodeService } from '../gamemode/gamemode.service';
import { LocalizationService } from '../localization/localization.service';
import { StoreService } from '../store/store.service';
import {
  CarGrabStackEntryDto,
  CreateCarGrabConfigDto,
  UpdateCarGrabConfigDto,
} from './dto/car-grab-config.dto';
import { CarGrabConfigRepository } from './repositories/car-grab-config.repository';
import {
  CarGrabConfig,
  CarGrabConfigStatus,
  CarGrabStackSource,
} from './schemas/car-grab-config.schema';
import {
  CarGrabConfigDoc,
  CarGrabConfigFindAllResType,
  CarGrabConfigFullDoc,
  CarGrabConfigPayload,
  CarGrabStackEntryDoc,
} from './types/car-grab-config.type';

@Injectable()
export class CarGrabConfigService {
  constructor(
    private readonly carGrabConfigRepo: CarGrabConfigRepository,
    @Inject(forwardRef(() => GamemodeService))
    private readonly gameModeService: GamemodeService,
    @Inject(forwardRef(() => GameDataService))
    private readonly gameDataService: GameDataService,
    @Inject(forwardRef(() => StoreService))
    private readonly storeService: StoreService,
    private readonly localService: LocalizationService,
  ) {}

  async findById(id: string): Promise<{ data: CarGrabConfigFullDoc }> {
    const doc = await this.carGrabConfigRepo.findById(id.trim());
    return { data: await this.toFullDocument(doc) };
  }

  async findAll(
    limit = 10,
    page = 0,
  ): Promise<CarGrabConfigFindAllResType> {
    const result = await this.carGrabConfigRepo.findAll(limit, page);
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
  ): Promise<CarGrabConfigFindAllResType> {
    const result = await this.carGrabConfigRepo.search(
      text.trim(),
      limit,
      page,
    );
    return {
      data: await Promise.all(
        result.data.map((doc) => this.toEnglishDocument(doc)),
      ),
      total: result.total,
      page,
      limit,
    };
  }

  async create(dto: CreateCarGrabConfigDto) {
    await this.gameModeService.findById(dto.gameMode);
    await this.assertUniqueVersion(dto.gameMode, dto.configVersion);

    const stack = dto.stack ?? [];
    await this.validateStack(stack);

    const status = dto.status ?? CarGrabConfigStatus.INACTIVE;
    if (status === CarGrabConfigStatus.ACTIVE) {
      await this.carGrabConfigRepo.deactivateOthers(dto.gameMode);
    }

    const payload: CarGrabConfigPayload = {
      gameMode: dto.gameMode,
      configVersion: dto.configVersion,
      status,
      minPlayers: dto.minPlayers,
      everyNthChallenge: dto.everyNthChallenge,
      announcementLeadSeconds: dto.announcementLeadSeconds,
      previousWinnerDelaySeconds: dto.previousWinnerDelaySeconds,
      announcementText: await this.localizeOptional(dto.announcementText),
      stack: this.toStack(stack),
    };

    await this.carGrabConfigRepo.create(payload);
    return { message: 'Car grab config created successfully' };
  }

  async updateById(id: string, dto: UpdateCarGrabConfigDto) {
    const configId = id.trim();
    const current = await this.carGrabConfigRepo.findById(configId);
    const gameMode = dto.gameMode ?? String(current.gameMode);
    const configVersion = dto.configVersion ?? current.configVersion;

    if (dto.gameMode !== undefined) {
      await this.gameModeService.findById(dto.gameMode);
    }

    if (
      dto.gameMode !== undefined ||
      dto.configVersion !== undefined
    ) {
      await this.assertUniqueVersion(gameMode, configVersion, configId);
    }

    if (dto.stack !== undefined) {
      await this.validateStack(dto.stack);
    }

    const status = dto.status ?? current.status;
    if (status === CarGrabConfigStatus.ACTIVE) {
      await this.carGrabConfigRepo.deactivateOthers(gameMode, configId);
    }

    const payload: Partial<CarGrabConfigPayload> = {
      gameMode: dto.gameMode,
      configVersion: dto.configVersion,
      status: dto.status,
      minPlayers: dto.minPlayers,
      everyNthChallenge: dto.everyNthChallenge,
      announcementLeadSeconds: dto.announcementLeadSeconds,
      previousWinnerDelaySeconds: dto.previousWinnerDelaySeconds,
      stack: dto.stack ? this.toStack(dto.stack) : undefined,
    };

    if (dto.announcementText !== undefined) {
      payload.announcementText = await this.localizeOptional(
        dto.announcementText,
      );
    }

    await this.carGrabConfigRepo.update(configId, payload);
    return { message: 'Car grab config updated successfully' };
  }

  async deleteById(id: string) {
    await this.carGrabConfigRepo.deleteById(id.trim());
    return { message: 'Car grab config deleted successfully' };
  }

  private async assertUniqueVersion(
    gameModeId: string,
    configVersion: number,
    ignoreId?: string,
  ) {
    const existing = await this.carGrabConfigRepo.findByGameModeAndVersion(
      gameModeId,
      configVersion,
    );
    if (existing && String(existing._id) !== ignoreId) {
      throw new BadRequestException(
        'A car grab config already exists for this game mode and version!',
      );
    }
  }

  private async validateStack(stack: CarGrabStackEntryDto[]) {
    for (let index = 0; index < stack.length; index += 1) {
      const entry = stack[index];
      const label = `Stack item ${index + 1}`;

      if (entry.source === CarGrabStackSource.GAME_DATA) {
        try {
          const gameData = await this.gameDataService.findById(entry.sourceId);
          if (gameData.data.assetData?.assetType !== AssetType.COMBO) {
            throw new BadRequestException(
              `${label} must reference a combo game data`,
            );
          }
        } catch (error) {
          if (error instanceof BadRequestException) throw error;
          if (error instanceof NotFoundException) {
            throw new BadRequestException(`${label} game data was not found`);
          }
          throw error;
        }
        continue;
      }

      try {
        await this.storeService.findById(entry.sourceId);
      } catch (error) {
        if (error instanceof BadRequestException) throw error;
        if (error instanceof NotFoundException) {
          throw new BadRequestException(`${label} store item was not found`);
        }
        throw error;
      }
    }
  }

  private toStack(stack: CarGrabStackEntryDto[]): CarGrabStackEntryDoc[] {
    return stack.map((entry) => ({
      source: entry.source,
      sourceId: entry.sourceId.trim(),
    }));
  }

  private async localizeOptional(text?: string) {
    const trimmed = text?.trim();
    if (!trimmed) return null;
    return {
      en: trimmed,
      ar: await this.localService.translateText(trimmed, Language.ARABIC),
    };
  }

  private async toEnglishDocument(
    doc: MongoEntity<CarGrabConfig>,
  ): Promise<CarGrabConfigDoc> {
    const full = await this.toFullDocument(doc);
    return {
      ...full,
      announcementText: doc.announcementText?.en ?? null,
    };
  }

  private async toFullDocument(
    doc: MongoEntity<CarGrabConfig>,
  ): Promise<CarGrabConfigFullDoc> {
    const gameMode = await this.gameModeService.findById(String(doc.gameMode));

    return {
      id: String(doc._id),
      gameMode: String(doc.gameMode),
      gameModeName: gameMode.data.name.en,
      configVersion: doc.configVersion,
      status: doc.status,
      minPlayers: doc.minPlayers,
      everyNthChallenge: doc.everyNthChallenge,
      announcementLeadSeconds: doc.announcementLeadSeconds,
      previousWinnerDelaySeconds: doc.previousWinnerDelaySeconds,
      announcementText: doc.announcementText ?? null,
      stack: (doc.stack ?? []).map((entry) => ({
        source: entry.source,
        sourceId: entry.sourceId,
      })),
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
    };
  }

  /** True when any document still references this game mode. */
  async isGameModeUsed(gameModeId: string): Promise<boolean> {
    return this.carGrabConfigRepo.existsByGameMode(gameModeId);
  }
}
