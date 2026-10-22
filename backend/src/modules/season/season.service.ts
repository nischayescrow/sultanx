import { BadRequestException, Injectable } from '@nestjs/common';
import { removeUndefined } from '@/utils/helperFunctions';
import { Language, MongoEntity } from '@/types/common.type';
import { CreateLocalizedTextDto } from '../localization/dto/createLocalizedText.dto';
import { LocalizationService } from '../localization/localization.service';
import { RedisService } from '../redis/redis.service';
import { CreateSeasonDto, UpdateSeasonDto } from './dto/season.dto';
import { SeasonRepository } from './repositories/season.repository';
import { Season } from './schemas/season.schema';
import {
  SeasonDoc,
  SeasonFindAllResType,
  SeasonFullDoc,
} from './types/season.type';
import { riyadhDayKey } from '../game-config/driftgame/clock/clock.util';

const KEEP_ONE_ACTIVE =
  'The game needs one active season: activate another season instead';

@Injectable()
export class SeasonService {
  constructor(
    private readonly seasonRepo: SeasonRepository,
    private readonly redisService: RedisService,
    private readonly localService: LocalizationService,
  ) {}

  /** Fills a missing Arabic name by translating the English one. */
  private async localizeName(
    name: CreateLocalizedTextDto,
  ): Promise<CreateLocalizedTextDto> {
    const en = name.en.trim();
    const ar = name.ar?.trim();
    return {
      en,
      ar: ar || (await this.localService.translateText(en, Language.ARABIC)),
    };
  }

  private toEnglishDocument(doc: MongoEntity<Season>): SeasonDoc {
    return {
      id: String(doc._id),
      seasonId: doc.seasonId,
      name: doc.name?.en ?? '',
      startDate: doc.startDate,
      endDate: doc.endDate,
      totalWeeks: doc.totalWeeks,
      isActive: doc.isActive,
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
    };
  }

  private toFullDocument(doc: MongoEntity<Season>): SeasonFullDoc {
    return {
      id: String(doc._id),
      seasonId: doc.seasonId,
      name: doc.name,
      startDate: doc.startDate,
      endDate: doc.endDate,
      totalWeeks: doc.totalWeeks,
      isActive: doc.isActive,
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
    };
  }

  async findById(id: string): Promise<{ data: SeasonFullDoc }> {
    const season = await this.seasonRepo.findById(id.trim());
    return { data: this.toFullDocument(season) };
  }

  /** Used by MissionService / CrewService to resolve the active numeric seasonId. */
  async findActiveSeasonId(): Promise<number | null> {
    const active = await this.seasonRepo.findActive();
    return active[0]?.seasonId ?? null;
  }

  /** Throws 404 when the seasonId does not exist. */
  async findBySeasonId(
    seasonId: number,
  ): Promise<{ data: MongoEntity<Season> }> {
    const season = await this.seasonRepo.requireBySeasonId(seasonId);
    return { data: season };
  }

  async requireActiveSeason(): Promise<MongoEntity<Season>> {
    const active = await this.seasonRepo.findActive();
    if (!active.length) {
      throw new BadRequestException('No active season found');
    }
    return active[0];
  }

  async findAll(limit = 10, page = 0): Promise<SeasonFindAllResType> {
    const result = await this.seasonRepo.findAll(limit, page);
    return {
      data: result.data.map((doc) => this.toEnglishDocument(doc)),
      total: result.total,
      page,
      limit,
    };
  }

  async search(
    text: string,
    limit = 10,
    page = 0,
  ): Promise<SeasonFindAllResType> {
    const result = await this.seasonRepo.search(text.trim(), limit, page);
    return {
      data: result.data.map((doc) => this.toEnglishDocument(doc)),
      total: result.total,
      page,
      limit,
    };
  }

  async create(dto: CreateSeasonDto) {
    if (new Date(dto.endDate) <= new Date(dto.startDate)) {
      throw new BadRequestException('endDate must be after startDate');
    }

    const existing = await this.seasonRepo.findBySeasonId(dto.seasonId);
    if (existing) {
      throw new BadRequestException(
        `Season with seasonId "${dto.seasonId}" already exists`,
      );
    }

    if (dto.isActive === true) {
      this.assertNotEnded(dto.endDate);
      await this.seasonRepo.deactivateAllExcept(dto.seasonId);
    }

    await this.seasonRepo.create({
      ...dto,
      name: await this.localizeName(dto.name),
    });
    await (dto.isActive === true
      ? this.invalidateAllSeasonCaches()
      : this.invalidateListCaches());

    return { message: 'Season created successfully' };
  }

  async updateById(id: string, dto: UpdateSeasonDto) {
    const payload = removeUndefined(dto);
    const current = await this.seasonRepo.findById(id.trim());

    if (payload.startDate && payload.endDate) {
      if (new Date(payload.endDate) <= new Date(payload.startDate)) {
        throw new BadRequestException('endDate must be after startDate');
      }
    } else if (payload.startDate || payload.endDate) {
      const start = payload.startDate ?? current.startDate;
      const end = payload.endDate ?? current.endDate;
      if (new Date(end) <= new Date(start)) {
        throw new BadRequestException('endDate must be after startDate');
      }
    }

    if (payload.seasonId !== undefined) {
      const existing = await this.seasonRepo.findBySeasonId(payload.seasonId);
      if (existing && String(existing._id) !== id) {
        throw new BadRequestException(
          `Season with seasonId "${payload.seasonId}" already exists`,
        );
      }
    }

    const nextSeasonId = payload.seasonId ?? current.seasonId;
    const willBeActive = payload.isActive ?? current.isActive;
    if (current.isActive && payload.isActive === false) {
      throw new BadRequestException(KEEP_ONE_ACTIVE);
    }
    if (willBeActive) {
      this.assertNotEnded(payload.endDate ?? current.endDate);
    }
    if (payload.isActive === true) {
      await this.seasonRepo.deactivateAllExcept(nextSeasonId);
    }

    if (payload.name) {
      payload.name = await this.localizeName(payload.name);
    }

    await this.seasonRepo.update(id.trim(), payload);
    if (payload.isActive === true) await this.invalidateAllSeasonCaches();
    await this.invalidateCache(id.trim(), current.seasonId);
    if (nextSeasonId !== current.seasonId) {
      await this.redisService.del(`season:seasonId:${nextSeasonId}`);
    }

    return { message: 'Season updated successfully' };
  }

  async deleteById(id: string) {
    const season = await this.seasonRepo.findById(id.trim());
    if (season.isActive) throw new BadRequestException(KEEP_ONE_ACTIVE);
    if (new Date(season.startDate).getTime() <= Date.now()) {
      throw new BadRequestException(
        'A season that has started cannot be deleted; its progress and history depend on it',
      );
    }
    const deleted = await this.seasonRepo.delete(id.trim());
    await this.invalidateCache(id.trim(), deleted.seasonId);
    return { message: 'Season deleted successfully' };
  }

  async activate(id: string) {
    const season = await this.seasonRepo.findById(id.trim());
    this.assertNotEnded(season.endDate);
    await this.seasonRepo.deactivateAllExcept(season.seasonId);
    await this.seasonRepo.update(id.trim(), { isActive: true });
    await this.invalidateAllSeasonCaches();
    return { message: 'Season activated successfully' };
  }

  async deactivate(id: string) {
    const season = await this.seasonRepo.findById(id.trim());
    if (season.isActive) throw new BadRequestException(KEEP_ONE_ACTIVE);
    await this.seasonRepo.update(id.trim(), { isActive: false });
    await this.invalidateCache(id.trim(), season.seasonId);
    return { message: 'Season deactivated successfully' };
  }

  /**
   * DriftGame stops on boot unless one season is active and its end day
   * (Asia/Riyadh) has not passed (SeasonService.onModuleInit).
   */
  private assertNotEnded(endDate: Date | string) {
    if (riyadhDayKey(new Date(endDate)) < riyadhDayKey(new Date())) {
      throw new BadRequestException(
        'The active season must not have ended (Riyadh time); the game will not start otherwise',
      );
    }
  }

  /** After the active season changes, every season document key may be stale. */
  private async invalidateAllSeasonCaches() {
    await this.redisService.delPattern('season:*');
  }

  /** DriftGame list keys: `season:list:active`, `season:list:all:{limit}:{page}`. */
  private async invalidateListCaches() {
    await Promise.all([
      this.redisService.del('season:list:active'),
      this.redisService.delPattern('season:list:all:*'),
    ]);
  }

  /** DriftGame doc keys: `season:{id}`, `season:seasonId:{seasonId}`. */
  private async invalidateCache(id: string, seasonId?: number) {
    const ops: Promise<unknown>[] = [
      this.redisService.del(`season:${id}`),
      this.invalidateListCaches(),
    ];
    if (seasonId !== undefined) {
      ops.push(this.redisService.del(`season:seasonId:${seasonId}`));
    }
    await Promise.all(ops);
  }
}
