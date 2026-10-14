import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { Language, MongoEntity } from '@/types/common.type';
import { GetUTCDate } from '@/utils/helperFunctions';
import { GameDataService } from '../game-data/game-data.service';
import { LocalizationService } from '../localization/localization.service';
import { RedisService } from '../redis/redis.service';
import {
  CreateDailyRewardDto,
  UpdateDailyRewardDto,
} from './dto/create-daily-reward.dto';
import { DailyRewardRepository } from './repositories/daily-reward.repository';
import {
  BumperReward,
  DailyReward,
  RewardDay,
} from './schemas/daily-reward.schema';
import {
  BumperRewardDoc,
  BumperRewardFullDoc,
  BumperRewardPayload,
  DailyRewardDoc,
  DailyRewardFindAllResType,
  DailyRewardFullDoc,
  DailyRewardPayload,
  RewardDayDoc,
  RewardDayFullDoc,
  RewardDayPayload,
} from './types/daily-reward.type';

@Injectable()
export class DailyRewardService {
  constructor(
    private readonly dailyRewardRepo: DailyRewardRepository,
    @Inject(forwardRef(() => GameDataService))
    private readonly gameDataService: GameDataService,
    private readonly localService: LocalizationService,
    private readonly redisService: RedisService,
  ) {}

  async findById(id: string): Promise<{ data: DailyRewardFullDoc }> {
    const dailyReward = await this.dailyRewardRepo.findById(id.trim());

    return { data: this.toFullDocument(dailyReward) };
  }

  async findAll(
    limit = 10,
    page = 0,
    all = false,
  ): Promise<DailyRewardFindAllResType> {
    const dailyRewards = await this.dailyRewardRepo.findAll(limit, page, all);

    return {
      data: dailyRewards.data.map((dailyReward) =>
        this.toEnglishDocument(dailyReward),
      ),
      total: dailyRewards.total,
      page,
      limit,
    };
  }

  async search(
    text: string,
    limit = 10,
    page = 0,
  ): Promise<DailyRewardFindAllResType> {
    const dailyRewards = await this.dailyRewardRepo.search(
      text.trim(),
      limit,
      page,
    );

    return {
      data: dailyRewards.data.map((dailyReward) =>
        this.toEnglishDocument(dailyReward),
      ),
      total: dailyRewards.total,
      page,
      limit,
    };
  }

  async create(dto: CreateDailyRewardDto) {
    const displayName = dto.displayName.trim();
    const duplicate = await this.dailyRewardRepo.findByDisplayName(displayName);

    if (duplicate) {
      throw new BadRequestException(
        'Reward cycle with given name already exist!',
      );
    }

    this.assertValidSchedule(dto.startDate, dto.endDate, dto.rewards);

    const payload: DailyRewardPayload = {
      displayName,
      startDate: dto.startDate,
      endDate: dto.endDate,
      rewards: await this.buildRewardDays(dto.rewards),
      isActive: dto.isActive ?? false,
    };

    const created = await this.dailyRewardRepo.create(payload);

    if (created.isActive) {
      await this.dailyRewardRepo.deactiveOthers(String(created._id));
    }

    await this.invalidateCaches();

    return { message: 'Daily reward created successfully' };
  }

  async updateById(id: string, dto: UpdateDailyRewardDto) {
    const dailyRewardId = id.trim();
    const current = await this.dailyRewardRepo.findById(dailyRewardId);
    const payload: Partial<DailyRewardPayload> = {};

    // Validate the merged schedule before any write (incl. deactivating others).
    this.assertValidSchedule(
      dto.startDate ?? current.startDate,
      dto.endDate ?? current.endDate,
      dto.rewards ?? current.rewards,
    );

    if (dto.isActive === true) {
      await this.dailyRewardRepo.deactiveOthers(dailyRewardId);
    }

    if (dto.isActive !== undefined) {
      payload.isActive = dto.isActive;
    }

    if (dto.displayName !== undefined) {
      const displayName = dto.displayName.trim();
      const duplicate =
        await this.dailyRewardRepo.findByDisplayName(displayName);

      if (duplicate && String(duplicate._id) !== dailyRewardId) {
        throw new BadRequestException(
          'Daily reward already exist with given display name!',
        );
      }

      payload.displayName = displayName;
    }

    if (dto.startDate !== undefined) {
      payload.startDate = dto.startDate;
    }

    if (dto.endDate !== undefined) {
      payload.endDate = dto.endDate;
    }

    if (dto.rewards !== undefined) {
      payload.rewards = await this.buildRewardDays(dto.rewards);
    }

    await this.dailyRewardRepo.update(dailyRewardId, payload);
    await this.invalidateCaches(dailyRewardId);

    return { message: 'Daily reward updated successfully' };
  }

  async deleteById(id: string) {
    const dailyRewardId = id.trim();
    await this.dailyRewardRepo.deleteById(dailyRewardId);
    await this.invalidateCaches(dailyRewardId);

    return { message: 'Daily reward deleted successfully' };
  }

  async getLinkedGameDataNames(gameDataId: string): Promise<string[]> {
    return this.dailyRewardRepo.findDisplayNamesByGameDataId(gameDataId.trim());
  }

  /** endDate must follow startDate, and every reward day must fall inside the range. */
  private assertValidSchedule(
    startDate: Date,
    endDate: Date,
    rewards: { date: Date }[],
  ): void {
    const dayOf = (date: Date) => {
      const day = new Date(date);
      day.setUTCHours(0, 0, 0, 0);
      return day.getTime();
    };
    const start = dayOf(startDate);
    const end = dayOf(endDate);

    if (end < start) {
      throw new BadRequestException('End date must be on or after start date!');
    }

    const outside = rewards.find((reward) => {
      const day = dayOf(reward.date);
      return day < start || day > end;
    });
    if (outside) {
      throw new BadRequestException(
        'Every reward day must fall between the start and end dates!',
      );
    }
  }

  private async buildRewardDays(
    rewards: CreateDailyRewardDto['rewards'],
  ): Promise<RewardDayPayload[]> {
    return Promise.all(
      rewards.map(async (rewardDay) => {
        await this.assertGameDataIds(rewardDay.rewardIds, rewardDay.date);

        const payload: RewardDayPayload = {
          date: GetUTCDate(rewardDay.date),
          rewardIds: rewardDay.rewardIds.map(
            (rewardId) => new Types.ObjectId(rewardId.trim()),
          ),
          rewardTitleText: await this.localize(rewardDay.rewardTitleText),
          rewardAmtText: {
            en: rewardDay.rewardAmtText,
            ar: await this.rewardAmtStrIntoArabic(rewardDay.rewardAmtText),
          },
        };

        if (rewardDay.bumperReward?.bumperRewardIds?.length) {
          await this.assertGameDataIds(
            rewardDay.bumperReward.bumperRewardIds,
            rewardDay.date,
            true,
          );

          payload.bumperReward = {
            bmpTitleText: await this.localize(
              rewardDay.bumperReward.bmpTitleText,
            ),
            bmpAmtText: {
              en: rewardDay.bumperReward.bmpAmtText,
              ar: await this.rewardAmtStrIntoArabic(
                rewardDay.bumperReward.bmpAmtText,
              ),
            },
            bumperRewardIds: rewardDay.bumperReward.bumperRewardIds.map(
              (rewardId) => new Types.ObjectId(rewardId.trim()),
            ),
          };
        }

        return payload;
      }),
    );
  }

  private async assertGameDataIds(
    rewardIds: string[],
    date: Date,
    isBumper = false,
  ): Promise<void> {
    try {
      await Promise.all(
        rewardIds.map((rewardId) => this.gameDataService.findById(rewardId)),
      );
    } catch (error) {
      if (
        error instanceof NotFoundException ||
        error instanceof BadRequestException
      ) {
        const label = isBumper ? 'bumper reward' : 'reward';
        throw new BadRequestException(
          `Invalid ${label} id for date: ${GetUTCDate(date).toISOString().split('T')[0]}`,
        );
      }

      throw error;
    }
  }

  private toFullDocument(
    dailyReward: MongoEntity<DailyReward>,
  ): DailyRewardFullDoc {
    return {
      id: String(dailyReward._id),
      isActive: dailyReward.isActive,
      startDate: dailyReward.startDate,
      endDate: dailyReward.endDate,
      displayName: dailyReward.displayName,
      rewards: dailyReward.rewards.map((rewardDay) =>
        this.toFullRewardDay(rewardDay),
      ),
      createdAt: dailyReward.createdAt,
      updatedAt: dailyReward.updatedAt,
    };
  }

  private toEnglishDocument(
    dailyReward: MongoEntity<DailyReward>,
  ): DailyRewardDoc {
    return {
      id: String(dailyReward._id),
      isActive: dailyReward.isActive,
      startDate: dailyReward.startDate,
      endDate: dailyReward.endDate,
      displayName: dailyReward.displayName,
      rewards: dailyReward.rewards.map((rewardDay) =>
        this.toEnglishRewardDay(rewardDay),
      ),
      createdAt: dailyReward.createdAt,
      updatedAt: dailyReward.updatedAt,
    };
  }

  private toFullRewardDay(rewardDay: RewardDay): RewardDayFullDoc {
    const doc: RewardDayFullDoc = {
      date: rewardDay.date,
      rewardIds: rewardDay.rewardIds.map((rewardId) => String(rewardId)),
      rewardTitleText: rewardDay.rewardTitleText,
      rewardAmtText: rewardDay.rewardAmtText,
    };

    if (rewardDay.bumperReward) {
      doc.bumperReward = this.toFullBumperReward(rewardDay.bumperReward);
    }

    return doc;
  }

  private toEnglishRewardDay(rewardDay: RewardDay): RewardDayDoc {
    const doc: RewardDayDoc = {
      date: rewardDay.date,
      rewardIds: rewardDay.rewardIds.map((rewardId) => String(rewardId)),
      rewardTitleText: rewardDay.rewardTitleText.en,
      rewardAmtText: rewardDay.rewardAmtText.en,
    };

    if (rewardDay.bumperReward) {
      doc.bumperReward = this.toEnglishBumperReward(rewardDay.bumperReward);
    }

    return doc;
  }

  private toFullBumperReward(bumperReward: BumperReward): BumperRewardFullDoc {
    return {
      bmpTitleText: bumperReward.bmpTitleText,
      bmpAmtText: bumperReward.bmpAmtText,
      bumperRewardIds:
        bumperReward.bumperRewardIds?.map((rewardId) => String(rewardId)) ?? [],
    };
  }

  private toEnglishBumperReward(bumperReward: BumperReward): BumperRewardDoc {
    return {
      bmpTitleText: bumperReward.bmpTitleText.en,
      bmpAmtText: bumperReward.bmpAmtText.en,
      bumperRewardIds:
        bumperReward.bumperRewardIds?.map((rewardId) => String(rewardId)) ?? [],
    };
  }

  private async localize(text: string) {
    return {
      en: text,
      ar: await this.localService.translateText(text, Language.ARABIC),
    };
  }

  private async rewardAmtStrIntoArabic(input: string): Promise<string> {
    if (input.includes(',')) {
      const translatedParts = await Promise.all(
        input
          .split(',')
          .map((part) =>
            this.localService.translateText(part, Language.ARABIC),
          ),
      );

      return translatedParts.join(',');
    }

    return this.localService.translateText(input, Language.ARABIC);
  }

  private async invalidateCaches(id?: string): Promise<void> {
    await Promise.all([
      id ? this.redisService.del(`dailyRewardData:${id}`) : Promise.resolve(),
      this.redisService.del('dailyRewardData:currentCycle'),
      this.redisService.delPattern('dailyRewardData:*'),
      this.redisService.delPattern('getDailyReward:user:*'),
    ]);
  }
}
