import { Injectable } from '@nestjs/common';
import { MongoEntity } from '@/types/common.type';
import { SeasonRepository } from './repositories/season.repository';
import { Season } from './schemas/season.schema';
import {
  SeasonDoc,
  SeasonFindAllResType,
  SeasonFullDoc,
} from './types/season.type';

@Injectable()
export class SeasonService {
  constructor(private readonly seasonRepo: SeasonRepository) {}

  private toEnglishDocument(doc: MongoEntity<Season>): SeasonDoc {
    return {
      id: String(doc._id),
      seasonId: doc.seasonId,
      name: doc.name?.en ?? '',
      startDate: doc.startDate,
      endDate: doc.endDate,
      timezone: doc.timezone,
      weekDurationDays: doc.weekDurationDays,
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
      timezone: doc.timezone,
      weekDurationDays: doc.weekDurationDays,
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

  /** Used by MissionService to validate numeric seasonId FK. */
  async findActiveSeasonId(): Promise<number | null> {
    const season = await this.seasonRepo.findActive();
    return season?.seasonId ?? null;
  }

  async findBySeasonId(
    seasonId: number,
  ): Promise<{ data: MongoEntity<Season> }> {
    const season = await this.seasonRepo.requireBySeasonId(seasonId);
    return { data: season };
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
}
