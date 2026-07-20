import {
  BadRequestException,
  Injectable,
} from '@nestjs/common';
import { throwNotFoundException } from '@/utils/notFoundException';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Language, MongoEntity, MongoProjection } from '@/types/common.type';
import { Achievement } from '../achievement/schemas/achievement.schema';
import { AssetType } from '../asset-data/schemas/assetData.schema';
import { GameDataService } from '../game-data/game-data.service';
import { GameMode } from '../gamemode/schemas/gameMode.schema';
import { MatchHistory } from '../match-history/schemas/match-history.schema';
import {
  MatchPlayerData,
  MatchPlayerDataDocument,
} from '../match-player-data/schemas/match-players-data.schema';
import { RedisService } from '../redis/redis.service';
import { User } from '../user/schemas/user.schema';
import {
  CreateAchievementProgressDto,
  UpdateAchievementProgressDto,
} from './dto/achievement-progress.dto';
import { AchievementProgressRepository } from './repositories/achievement-progress.repository';
import { AchievementProgress } from './schemas/achievement-progress.schema';
import {
  AchievementSeedResult,
  CompletedAchievement,
  SingleAchievementProgress,
  UserAchievement,
} from './types/achievement-progress.type';

interface RewardAsset {
  assetName: string;
  assetId: number;
  assetType: AssetType;
}

@Injectable()
export class AchievementProgressService {
  constructor(
    private readonly achievementProgressRepository: AchievementProgressRepository,
    @InjectModel(Achievement.name)
    private readonly achievementModel: Model<Achievement>,
    @InjectModel(User.name)
    private readonly userModel: Model<User>,
    @InjectModel(GameMode.name)
    private readonly gameModeModel: Model<GameMode>,
    @InjectModel(MatchHistory.name)
    private readonly matchHistoryModel: Model<MatchHistory>,
    @InjectModel(MatchPlayerData.name)
    private readonly matchPlayerDataModel: Model<MatchPlayerDataDocument>,
    private readonly gameDataService: GameDataService,
    private readonly redisService: RedisService,
  ) {}

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<AchievementProgress> }> {
    const progressId = id.trim();

    if (!projection) {
      const cached = await this.redisService.get(
        `achievement-progress:${progressId}`,
      );
      if (cached) {
        return {
          data: JSON.parse(cached) as MongoEntity<AchievementProgress>,
        };
      }
    }

    const data = await this.achievementProgressRepository.findById(
      progressId,
      projection,
    );

    if (!projection) {
      await this.redisService.set(`achievement-progress:${progressId}`, data);
    }
    return { data };
  }

  async findByAchmId(
    achievementId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<AchievementProgress>[]> {
    return await this.achievementProgressRepository.findByAchievementId(
      achievementId.trim(),
      projection,
    );
  }

  async findByUserId(
    userId: string,
    achievementId?: string,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<AchievementProgress>[] }> {
    const normalizedUserId = userId.trim();
    const cacheKey = `achievement-progress:userId:${normalizedUserId}`;
    let data: MongoEntity<AchievementProgress>[] | null = null;

    if (!projection) {
      const cached = await this.redisService.get(cacheKey);
      if (cached) {
        data = JSON.parse(cached) as MongoEntity<AchievementProgress>[];
      }
    }

    if (!data) {
      data = await this.achievementProgressRepository.findByUserId(
        normalizedUserId,
        projection,
      );
      if (!projection) await this.redisService.set(cacheKey, data);
    }

    if (achievementId) {
      data = data.filter(
        (progress) => String(progress.achievementId) === achievementId.trim(),
      );
    }
    return { data };
  }

  // async getUserAchmts(
  //   userId: string,
  //   achievementId?: string,
  // ): Promise<{ data: UserAchievement[] }> {
  //   const normalizedUserId = userId.trim();
  //   const language = await this.getUserLanguage(normalizedUserId);
  //   const cacheKey = `achievement-progress:user:${normalizedUserId}:lang:${language}`;

  //   if (!achievementId) {
  //     const cached = await this.redisService.get(cacheKey);
  //     if (cached) return { data: JSON.parse(cached) as UserAchievement[] };
  //   }

  //   const progressDocuments = (
  //     await this.findByUserId(normalizedUserId, achievementId)
  //   ).data;

  //   const grouped = new Map<string, UserAchievement>();

  //   await Promise.all(
  //     progressDocuments.map(async (progressDocument) => {
  //       const achievement = await this.achievementModel
  //         .findById(progressDocument.achievementId)
  //         .lean();
  //       if (!achievement) return;

  //       const reward = await this.getRewardAsset(
  //         String(achievement.rewardId),
  //         language,
  //       );

  //       const name = this.localize(achievement.name, language);
  //       const item: SingleAchievementProgress = {
  //         assetName: reward.assetName,
  //         assetId: reward.assetId,
  //         progress: progressDocument.progress,
  //         requiredAmount: achievement.requiredAmount,
  //         isCompleted: progressDocument.completedAt !== null,
  //         isCurrent: false,
  //       };
  //       const existing = grouped.get(name);

  //       if (existing) {
  //         existing.achievements.push(item);
  //       } else {
  //         grouped.set(name, {
  //           name,
  //           achievements: [item],
  //           requiredTask: this.localize(achievement.requiredTask, language),
  //           achievementType: reward.assetType,
  //         });
  //       }
  //     }),
  //   );

  //   const data = [...grouped.values()];
  //   for (const achievement of data) {
  //     achievement.achievements.sort(
  //       (left, right) => left.requiredAmount - right.requiredAmount,
  //     );
  //     const current = achievement.achievements.find(
  //       (item) => !item.isCompleted && item.progress < item.requiredAmount,
  //     );
  //     if (current) current.isCurrent = true;
  //   }

  //   if (!achievementId) await this.redisService.set(cacheKey, data);
  //   return { data };
  // }

  async create(createAchievementProgressDto: CreateAchievementProgressDto) {
    await this.assertReferencesExist(
      createAchievementProgressDto.userId,
      createAchievementProgressDto.achievementId,
    );
    return await this.achievementProgressRepository.create(
      createAchievementProgressDto,
    );
  }

  async createUserAchievements(userId: string): Promise<{ upserted: number }> {
    const normalizedUserId = userId.trim();
    const userExists = await this.userModel.exists({ _id: normalizedUserId });
    if (!userExists) throwNotFoundException('User not found.', normalizedUserId);

    const achievements = await this.achievementModel
      .find({}, { _id: 1 })
      .lean();

    const upserted = await this.achievementProgressRepository.seedBatch(
      achievements.map((achievement) => ({
        userId: normalizedUserId,
        achievementId: achievement._id,
      })),
    );
    await this.invalidateUserCaches(normalizedUserId);
    return { upserted };
  }

  async updateById(
    id: string,
    updateAchievementProgressDto: UpdateAchievementProgressDto,
  ) {
    const current = (await this.findById(id)).data;
    const achievementId =
      updateAchievementProgressDto.achievementId ??
      String(current.achievementId);
    const achievement = await this.achievementModel
      .findById(achievementId, { requiredAmount: 1 })
      .lean();

    if (!achievement) throwNotFoundException('Achievement not found.', achievementId);
    if (updateAchievementProgressDto.userId) {
      const userExists = await this.userModel.exists({
        _id: updateAchievementProgressDto.userId,
      });
      if (!userExists) throwNotFoundException('User not found.', updateAchievementProgressDto.userId);
    }
    if (
      updateAchievementProgressDto.progress !== undefined &&
      updateAchievementProgressDto.progress > achievement.requiredAmount
    ) {
      throw new BadRequestException(
        'Progress amount cannot exceed the achievement requirement.',
      );
    }

    const updated = await this.achievementProgressRepository.update(
      id.trim(),
      updateAchievementProgressDto,
    );
    await this.invalidateProgressCaches(
      id.trim(),
      String(current.userId),
      updateAchievementProgressDto.userId,
    );
    return updated;
  }

  async deleteById(id: string) {
    const current = (await this.findById(id)).data;
    const deleted = await this.achievementProgressRepository.delete(id.trim());
    await this.invalidateProgressCaches(id.trim(), String(current.userId));
    return deleted;
  }

  async deleteByUserId(userId: string): Promise<{ status: boolean }> {
    await this.achievementProgressRepository.deleteByUserId(userId.trim());
    await this.invalidateUserCaches(userId.trim());
    return { status: true };
  }

  async seedAchievement(
    batchSize = 1000,
  ): Promise<AchievementSeedResult & { ok: true }> {
    const achievements = await this.achievementModel
      .find({}, { _id: 1 })
      .lean();
    const userCursor = this.userModel.find({}, { _id: 1 }).lean().cursor();
    let usersProcessed = 0;
    let upserted = 0;
    let batch: { userId: Types.ObjectId; achievementId: Types.ObjectId }[] = [];

    for await (const user of userCursor) {
      usersProcessed += 1;
      for (const achievement of achievements) {
        batch.push({
          userId: user._id,
          achievementId: achievement._id,
        });
        if (batch.length >= batchSize) {
          upserted += await this.achievementProgressRepository.seedBatch(
            batch,
            batchSize,
          );
          batch = [];
        }
      }
    }
    if (batch.length) {
      upserted += await this.achievementProgressRepository.seedBatch(
        batch,
        batchSize,
      );
    }

    await this.redisService.delPattern('achievement-progress:*');
    return {
      ok: true,
      usersProcessed,
      achievementsProcessed: achievements.length,
      upserted,
    };
  }

  // async updateAchievement(matchData: MatchPlayerDataDocument): Promise<{
  //   userAchieved: CompletedAchievement[];
  // }> {
  //   const userId = String(matchData.user_id);
  //   const match = await this.matchHistoryModel
  //     .findById(matchData.match_id, { game_mode: 1 })
  //     .lean();
  //   if (!match) throw new NotFoundException('Match not found.');

  //   const language = await this.getUserLanguage(userId);
  //   const userAchieved: CompletedAchievement[] = [];
  //   const updateTask = async (
  //     requiredTask: string,
  //     amount: number,
  //     increment: boolean,
  //   ) => {
  //     if (amount <= 0) return;
  //     const achievements = await this.achievementModel
  //       .find({ 'requiredTask.en': requiredTask })
  //       .lean();

  //     await Promise.all(
  //       achievements.map(async (achievement) => {
  //         const progress =
  //           await this.achievementProgressRepository.findByUserAndAchievement(
  //             userId,
  //             String(achievement._id),
  //           );

  //         if (!progress || progress.completedAt) return;

  //         const nextAmount = Math.min(
  //           achievement.requiredAmount,
  //           increment ? progress.progress + amount : amount,
  //         );

  //         const updated = await this.updateById(String(progress._id), {
  //           progress: nextAmount,
  //           completedAt:
  //             nextAmount >= achievement.requiredAmount ? new Date() : null,
  //         });

  //         if (updated.completedAt) {
  //           const reward = await this.getRewardAsset(
  //             String(achievement.rewardId),
  //             language,
  //           );

  //           userAchieved.push({
  //             achievementName: this.localize(achievement.name, language),
  //             task: this.localize(achievement.requiredTask, language),
  //             requiredAmount: achievement.requiredAmount,
  //             assetName: reward.assetName,
  //             assetType: reward.assetType,
  //             assetId: reward.assetId,
  //           });
  //         }
  //       }),
  //     );
  //   };

  //   const [driftDuelMode, eliminationMode, freeToPlayMode] = await Promise.all([
  //     this.gameModeModel.findOne({ identity: 'DriftDual' }, { _id: 1 }).lean(),
  //     this.gameModeModel.findOne({ identity: 'Eliminate' }, { _id: 1 }).lean(),
  //     this.gameModeModel.findOne({ identity: 'FreeToPlay' }, { _id: 1 }).lean(),
  //   ]);

  //   if (
  //     driftDuelMode &&
  //     String(match.game_mode) === String(driftDuelMode._id)
  //   ) {
  //     const duelMatches = await this.findUserMatchesForMode(
  //       userId,
  //       driftDuelMode._id,
  //     );

  //     if (matchData.position === 1) {
  //       await updateTask(
  //         'Win Duels',
  //         duelMatches.filter((item) => item.position === 1).length,
  //         false,
  //       );

  //       let winsInRow = 0;
  //       for (const item of duelMatches) {
  //         if (item.position !== 1) break;
  //         winsInRow += 1;
  //       }
  //       await updateTask('Win in a Row', winsInRow, false);
  //     }
  //   }

  //   if (
  //     eliminationMode &&
  //     String(match.game_mode) === String(eliminationMode._id)
  //   ) {
  //     if (matchData.position === 1) {
  //       const eliminationMatches = await this.findUserMatchesForMode(
  //         userId,
  //         eliminationMode._id,
  //       );
  //       await updateTask(
  //         'Win Elimination',
  //         eliminationMatches.filter((item) => item.position === 1).length,
  //         false,
  //       );
  //     }
  //     if (matchData.stayTop2) {
  //       await updateTask('Stay Top 2 (full match)', 1, true);
  //     }
  //   }

  //   if (
  //     freeToPlayMode &&
  //     String(match.game_mode) === String(freeToPlayMode._id)
  //   ) {
  //     if (matchData.photoSnaps) await updateTask('Photo Snaps', 1, true);
  //     await updateTask('Win Micro Challenges', matchData.microChlWon, true);
  //     await updateTask('Drift Points', matchData.drift_score, true);
  //   }

  //   await updateTask('Credits Earned (Lifetime)', matchData.coins, true);
  //   return { userAchieved };
  // }

  private async assertReferencesExist(
    userId: string,
    achievementId: string,
  ): Promise<void> {
    const [userExists, achievementExists] = await Promise.all([
      this.userModel.exists({ _id: userId }),
      this.achievementModel.exists({ _id: achievementId }),
    ]);
    if (!userExists) throwNotFoundException('User not found.', userId);
    if (!achievementExists)
      throwNotFoundException('Achievement not found.', achievementId);
  }

  private localize(
    value: { en?: string; ar?: string },
    language: Language,
  ): string {
    return value[language] ?? value.en ?? '';
  }

  private async getRewardAsset(
    rewardId: string,
    language: Language,
  ): Promise<RewardAsset> {
    const reward = await this.gameDataService.findById(rewardId);

    return {
      assetName: this.localize(reward.data.assetData.assetName, language),
      assetId: reward.data.assetData.assetId,
      assetType: reward.data.assetData.assetType,
    };
  }

  private async findUserMatchesForMode(
    userId: string,
    gameModeId: Types.ObjectId,
  ): Promise<MatchPlayerDataDocument[]> {
    const matchIds = await this.matchHistoryModel.distinct('_id', {
      gameMode: gameModeId,
    });
    return await this.matchPlayerDataModel
      .find({ userId, matchId: { $in: matchIds } })
      .sort({ createdAt: -1 });
  }

  private async invalidateProgressCaches(
    progressId: string,
    oldUserId: string,
    newUserId?: string,
  ): Promise<void> {
    await Promise.all([
      this.redisService.del(`achievement-progress:${progressId}`),
      this.invalidateUserCaches(oldUserId),
      newUserId && newUserId !== oldUserId
        ? this.invalidateUserCaches(newUserId)
        : Promise.resolve(),
    ]);
  }

  private async invalidateUserCaches(userId: string): Promise<void> {
    await Promise.all([
      this.redisService.del(`achievement-progress:userId:${userId}`),
      this.redisService.delPattern(
        `achievement-progress:user:${userId}:lang:*`,
      ),
    ]);
  }
}
