import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AchmtProgressRepository } from './repositories/achievement-progress.repository';
import {
  CreateAchmtProgressDto,
  UpdateAchmtProgressDto,
} from './dto/achievement-progress.dto';
import { AchievementService } from '../achievement/achievement.service';
import { UserService } from '../user/user.service';
import { GamemodeService } from '../gamemode/gamemode.service';
import {
  AchievementDocType,
  CompletedAchmDoc,
  SingleAchmType,
  UserAchivementsType,
  UserFullAchivementsType,
} from './types/achievement-progress.type';
import { AchievementProgress } from './schemas/achievement-progress.schema';
import { MatchPlayerDataDocument } from '../match-player-data/schemas/match-players-data.schema';
import { MatchHistoryService } from '../match-history/match-history.service';
import { MatchPlayerDataService } from '../match-player-data/match-player-data.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { LocalizationService } from '../localization/localization.service';
import {
  Achievement,
  AchievementDocument,
} from '../achievement/schemas/achievement.schema';
import { RedisService } from '../redis/redis.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { GameDataService } from '../gameData/gameData.service';
import { MongoEntity, MongoProjection } from '@/types/common.type';

@Injectable()
export class AchievementProgressService {
  constructor(
    private readonly achmtProgressRepo: AchmtProgressRepository,
    private readonly achmtService: AchievementService,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    private readonly gamemodeService: GamemodeService,
    @Inject(forwardRef(() => MatchHistoryService))
    private readonly matchHistoryService: MatchHistoryService,
    @Inject(forwardRef(() => MatchPlayerDataService))
    private readonly matchPlDataService: MatchPlayerDataService,
    private readonly gameDataService: GameDataService,
    private readonly gameSettService: GameSettingService,
    private readonly localService: LocalizationService,
    private readonly redisService: RedisService,
  ) {}

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<AchievementProgress> }> {
    try {
      if (!projection) {
        //Get data from redis if exists
        const getDataFromRedis = await this.redisService.get(
          `achievement-progress:${id}`,
        );

        if (getDataFromRedis) {
          const data: MongoEntity<AchievementProgress> =
            JSON.parse(getDataFromRedis);
          return { data };
        }
      }

      const findDoc = await this.achmtProgressRepo.findById(id, projection);

      if (!projection) {
        // Store data in redis for 4 hr
        await this.redisService.set(`achievement-progress:${id}`, findDoc);
      }

      return { data: findDoc };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByAchmId(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<AchievementProgress>> {
    try {
      const findDoc = await this.achmtProgressRepo.findByAchmId(id, projection);

      return findDoc;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async getUserAchmts(
    userId: string,
    achievementId?: string,
  ): Promise<{ data: UserAchivementsType[] }> {
    try {
      // await this.userService.findById(userId);

      const userLang = await this.gameSettService.getUserLang(userId);

      if (achievementId === undefined) {
        //Get data from redis if exists
        const getDataFromRedis = await this.redisService.get(
          `achievement-progress:user:${userId}:lang:${userLang}`,
        );

        if (getDataFromRedis) {
          let data: UserAchivementsType[] = JSON.parse(getDataFromRedis);

          return { data };
        }
      }

      let data: UserFullAchivementsType[] = [];

      let findDoc = await this.achmtProgressRepo.findByUserId(userId);

      if (achievementId && achievementId.length > 1) {
        // await this.achmtService.findById(achievementId);
        findDoc = findDoc.filter(
          (achv) => String(achv.achievementId) === achievementId,
        );
      }

      await Promise.all(
        findDoc.map(async (doc) => {
          const findAchmt = await this.achmtService.findById(
            String(doc.achievementId),
          );

          const getData = await this.gameDataService.getGameAndAssetData(
            String(findAchmt.data.rewardId),
            userLang,
          );

          const isAchmExist = data.findIndex(
            (achm) => achm.name.en === findAchmt.data.name.en,
          );

          if (isAchmExist !== -1) {
            data[isAchmExist].achievements.push({
              assetName: getData.assetData.assetName,
              assetId: getData.assetData.assetId,
              progress: doc.progress,
              requireAmount: findAchmt.data.requiredAmount,
              isCompleted: doc.completedAt !== null,
              isCurrent: false,
            });
          } else {
            data.push({
              name: findAchmt.data.name,
              achievements: [
                {
                  assetName: getData.assetData.assetName,
                  assetId: getData.assetData.assetId,
                  progress: doc.progress,
                  requireAmount: findAchmt.data.requiredAmount,
                  isCompleted: doc.progress === findAchmt.data.requiredAmount,
                  isCurrent: false,
                },
              ],
              requiredTask: findAchmt.data.requiredTask,
              achievement_type: getData.assetData.assetType,
            });
          }
        }),
      );

      data.map((achm) => {
        const achms = [...achm.achievements];

        achms.sort((a, b) => a.requireAmount - b.requireAmount);

        achms.some((ach) => {
          if (!ach.isCompleted && ach.progress < ach.requireAmount) {
            ach.isCurrent = true;
            return true;
          }
        });

        achm.achievements = [...achms];
      });

      // Localization
      const localizedData: UserAchivementsType[] = [];

      await Promise.all(
        data.map(async (lAchm: UserFullAchivementsType) => {
          localizedData.push({
            name: await this.localService.translate(lAchm.name, userLang),
            achievements: lAchm.achievements.map((ach: SingleAchmType) => ({
              assetName: ach.assetName,
              assetId: ach.assetId,
              progress: ach.progress,
              requireAmount: ach.requireAmount,
              isCompleted: ach.isCompleted,
              isCurrent: ach.isCurrent,
            })),
            requiredTask: await this.localService.translate(
              lAchm.requiredTask,
              userLang,
            ),
            achievement_type: lAchm.achievement_type,
          });
        }),
      );

      // Store data in redis for 4 hr
      await this.redisService.set(
        `achievement-progress:user:${userId}:lang:${userLang}`,
        localizedData,
      );

      return { data: localizedData };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByUserId(
    userId: string,
    achievementId?: string,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<AchievementProgress>[] }> {
    try {
      if (!projection) {
        const getDataFromRedis = await this.redisService.get(
          `achievement-progress:userId:${userId}`,
        );

        if (getDataFromRedis) {
          const data: MongoEntity<AchievementProgress>[] =
            JSON.parse(getDataFromRedis);

          return { data };
        }
      }

      let findDoc = await this.achmtProgressRepo.findByUserId(
        userId,
        projection,
      );

      if (!projection) {
        // Store data in redis for 4 hr
        await this.redisService.set(
          `achievement-progress:userId:${userId}`,
          findDoc,
        );
      }

      if (achievementId) {
        // await this.achmtService.findById(achievementId);

        findDoc = findDoc.filter(
          (achv) => String(achv.achievementId) === achievementId,
        );
      }

      return { data: [...findDoc] };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(createAchmtProgressDto: CreateAchmtProgressDto) {
    try {
      const created = await this.achmtProgressRepo.create(
        createAchmtProgressDto,
      );

      return created;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async createUserAchievements(userId: string) {
    const findAchmt = await this.achmtService.findAll();

    await Promise.all(
      findAchmt.data.map(async (achmt) => {
        await this.achmtProgressRepo.create({
          userId,
          achievementId: String(achmt._id),
        });
      }),
    );
  }

  async updateById(id: string, updateAchmtProgressDto: UpdateAchmtProgressDto) {
    try {
      const findAchmtProgress = await this.findById(id);
      const findAchmt = await this.achmtService.findById(
        String(findAchmtProgress.data.achievementId),
        { requiredAmount: 1 },
      );

      const userLang = await this.gameSettService.getUserLang(
        String(findAchmtProgress.data.userId),
      );

      if (updateAchmtProgressDto.userId) {
        const findUser = await this.userService.findById(
          updateAchmtProgressDto.userId,
        );

        if (!findUser || !findUser.data) {
          throw new NotFoundException('User do not found!');
        }
      }

      if (
        updateAchmtProgressDto.achievementId &&
        updateAchmtProgressDto.achievementId !==
          String(findAchmtProgress.data.achievementId)
      ) {
        await this.achmtService.findById(updateAchmtProgressDto.achievementId);
      }

      if (
        updateAchmtProgressDto.progress &&
        updateAchmtProgressDto.progress > findAchmt.data.requiredAmount
      ) {
        throw new BadRequestException(
          'Progress amount is more then max amount value!',
        );
      }

      const updated = await this.achmtProgressRepo.update(
        id,
        updateAchmtProgressDto,
      );

      // remove old data from redis
      await this.redisService.del(`achievement-progress:${id}`);
      await this.redisService.del(
        `achievement-progress:userId:${findAchmtProgress.data.userId}`,
      );
      await this.redisService.del(
        `achievement-progress:user:${findAchmtProgress.data.userId}:lang:${userLang}`,
      );

      return updated;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      const findAchmtProgress = await this.findById(id);
      const deleted = await this.achmtProgressRepo.delete(id);

      // remove old data from redis
      await this.redisService.del(`achievement-progress:${id}`);
      await this.redisService.del(
        `achievement-progress:user_id:${findAchmtProgress.data.userId}`,
      );
      await this.redisService.del(
        `achievement-progress:user:${findAchmtProgress.data.userId}:lang:*`,
      );

      return deleted;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteByUserId(user_id: string): Promise<{ status: boolean }> {
    try {
      const getAchmProgress = await this.achmtProgressRepo.findByUserId(
        user_id,
        { _id: 1 },
      );

      await Promise.all(
        getAchmProgress.map(async (achm) => {
          await this.deleteById(String(achm._id));
        }),
      );

      return { status: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async seedAchievement() {
    const findUsers = await this.userService.findAll();

    if (!findUsers || !findUsers.data) {
      return;
    }

    const findAchmt = await this.achmtService.findAll({
      userId: 1,
      achievementId: 1,
    });

    await Promise.all(
      findUsers.data.map(async (usr) => {
        await Promise.all(
          findAchmt.data.map(async (achmt) => {
            await this.achmtProgressRepo.create({
              userId: usr.id,
              achievementId: String(achmt._id),
            });
          }),
        );
      }),
    );

    return { ok: true };
  }

  async updateAchievement(matchData: MatchPlayerDataDocument) {
    let userAchieved: CompletedAchmDoc[] = [];

    const addIntoAchieved = async (
      ach: MongoEntity<Achievement>,
      lang: Language = Language.ENGLISH,
    ) => {
      const getData = await this.gameDataService.getGameAndAssetData(
        String(ach.rewardId),
        lang,
      );

      userAchieved.push({
        achm_name: await this.localService.translate(ach.name, lang),
        task: await this.localService.translate(ach.requiredTask, lang),
        requireAmount: ach.requiredAmount,
        assetName: getData.assetData.assetName,
        assetId: getData.assetData.assetId,
        assetType: getData.assetData.assetType,
      });
    };

    const getAllAchievements = await this.achmtService.findAll();

    console.log('getAllAchievements: ', getAllAchievements);

    const findUser = await this.userService.findById(
      String(matchData.user_id),
      true,
    );

    if (!findUser || !findUser.data) {
      throw new NotFoundException('User do not found!');
    }

    const userLang = await this.gameSettService.getUserLang(
      String(matchData.user_id),
    );

    const findMatch = await this.matchHistoryService.findById(
      String(matchData.match_id),
    );

    //<=========== Drift Duel Mode ===========>
    const DriftDualMode =
      await this.gamemodeService.findByIdentity('DriftDual');

    if (
      String(findMatch.data.game_mode) === DriftDualMode.id &&
      matchData.position === 1
    ) {
      const getUserDDMatchs = await this.matchPlDataService.findByUserAndModeId(
        String(matchData.user_id),
        DriftDualMode.id,
      );

      const mathcWininDD = getUserDDMatchs.filter((mt) => mt.position === 1);

      // console.log('mathcWininDD: ', mathcWininDD);

      //<========== Win Duels: 1/10/50/200/500 ==========>
      const winDuelAchms = getAllAchievements.data.filter(
        (achm) => achm.requiredTask.en === 'Win Duels',
      );

      await Promise.all(
        winDuelAchms &&
          winDuelAchms.map(async (achm) => {
            const userAchmProgress = await this.findByUserId(
              findUser.data.id,
              String(achm._id),
            );

            if (
              userAchmProgress.data[0] &&
              !userAchmProgress.data[0].completedAt
            ) {
              const updatedAchm = await this.updateById(
                String(userAchmProgress.data[0]._id),
                {
                  progress:
                    mathcWininDD.length > achm.requiredAmount
                      ? achm.requiredAmount
                      : mathcWininDD.length,
                  completedAt:
                    mathcWininDD.length >= achm.requiredAmount
                      ? new Date(Date.now())
                      : null,
                },
              );

              if (updatedAchm.completedAt !== null) {
                await addIntoAchieved(achm, userLang);
              }
            }
          }),
      );

      //<========== Win Row: 2/5/10/20/50 ==========>
      let matchWonInRow = 0;
      const winInRowAchms = getAllAchievements.data.filter(
        (achm) => achm.requiredTask.en === 'Win in a Row',
      );

      getUserDDMatchs.some((mtc) => {
        if (mtc.position === 1) {
          matchWonInRow++;
        } else {
          return true;
        }
      });

      // console.log('matchWonInRow: ', matchWonInRow);

      await Promise.all(
        winInRowAchms &&
          winInRowAchms.map(async (achm) => {
            const userAchmProgress = await this.findByUserId(
              findUser.data.id,
              String(achm._id),
            );

            if (
              userAchmProgress.data[0] &&
              !userAchmProgress.data[0].completedAt
            ) {
              const updatedAchm = await this.updateById(
                String(userAchmProgress.data[0]._id),
                {
                  progress:
                    matchWonInRow > achm.requiredAmount
                      ? achm.requiredAmount
                      : matchWonInRow,
                  completedAt:
                    matchWonInRow >= achm.requiredAmount
                      ? new Date(Date.now())
                      : null,
                },
              );

              if (updatedAchm.completedAt !== null) {
                await addIntoAchieved(achm, userLang);
              }
            }
          }),
      );
    }

    //<=========== Elimination Mode ===========>
    const EliminationMode =
      await this.gamemodeService.findByIdentity('Eliminate');

    if (String(findMatch.data.game_mode) === EliminationMode.id) {
      const getUserElMatchs = await this.matchPlDataService.findByUserAndModeId(
        String(matchData.user_id),
        EliminationMode.id,
      );

      //<=========== Win Elimination 1/10/50/200/500 ===========>
      if (matchData.position === 1) {
        const mathcWininEl = getUserElMatchs.filter((mt) => mt.position === 1);

        const winElAchms = getAllAchievements.data.filter(
          (achm) => achm.requiredTask.en === 'Win Elimination',
        );

        await Promise.all(
          winElAchms.map(async (achm) => {
            const userAchmProgress = await this.findByUserId(
              findUser.data.id,
              String(achm._id),
            );

            if (
              userAchmProgress.data[0] &&
              !userAchmProgress.data[0].completedAt
            ) {
              const updatedAchm = await this.updateById(
                String(userAchmProgress.data[0]._id),
                {
                  progress:
                    mathcWininEl.length > achm.requiredAmount
                      ? achm.requiredAmount
                      : mathcWininEl.length,
                  completedAt:
                    mathcWininEl.length >= achm.requiredAmount
                      ? new Date(Date.now())
                      : null,
                },
              );

              if (updatedAchm.completedAt !== null) {
                await addIntoAchieved(achm, userLang);
              }
            }
          }),
        );
      }

      //<=========== Stay Top 2 (full match) ===========>
      if (matchData.stayTop2) {
        const stayTop2Achms = getAllAchievements.data.filter(
          (achm) => achm.requiredTask.en === 'Stay Top 2 (full match)',
        );

        await Promise.all(
          stayTop2Achms.map(async (achm) => {
            const userAchmProgress = await this.findByUserId(
              findUser.data.id,
              String(achm._id),
            );

            if (userAchmProgress.data[0].completedAt === null) {
              const newAchmVal = userAchmProgress.data[0].progress + 1;

              const updatedAchm = await this.updateById(
                String(userAchmProgress.data[0]._id),
                {
                  progress:
                    newAchmVal > achm.requiredAmount
                      ? achm.requiredAmount
                      : newAchmVal,
                  completedAt:
                    newAchmVal >= achm.requiredAmount
                      ? new Date(Date.now())
                      : null,
                },
              );

              if (updatedAchm.completedAt !== null) {
                await addIntoAchieved(achm, userLang);
              }
            }
          }),
        );
      }
    }

    //<=========== Free to Play Mode ===========>
    const FreeToPlayMode =
      await this.gamemodeService.findByIdentity('FreeToPlay');

    if (String(findMatch.data.game_mode) === FreeToPlayMode.id) {
      //<=========== Photo snaps ===========>
      if (matchData.photoSnaps) {
        const photoSnapAchms = getAllAchievements.data.filter(
          (achm) => achm.requiredTask.en === 'Photo Snaps',
        );

        await Promise.all(
          photoSnapAchms.map(async (achm) => {
            const userAchmProgress = await this.findByUserId(
              findUser.data.id,
              String(achm._id),
            );

            if (
              userAchmProgress.data[0] &&
              !userAchmProgress.data[0].completedAt
            ) {
              const newAchmVal = userAchmProgress.data[0].progress + 1;

              const updatedAchm = await this.updateById(
                String(userAchmProgress.data[0]._id),
                {
                  progress:
                    newAchmVal > achm.requiredAmount
                      ? achm.requiredAmount
                      : newAchmVal,
                  completedAt:
                    newAchmVal >= achm.requiredAmount
                      ? new Date(Date.now())
                      : null,
                },
              );

              if (updatedAchm.completedAt !== null) {
                await addIntoAchieved(achm, userLang);
              }
            }
          }),
        );
      }

      //<=========== Micro challenges ===========>
      if (matchData.microChlWon > 0) {
        const microChlAchms = getAllAchievements.data.filter(
          (achm) => achm.requiredTask.en === 'Win Micro Challenges',
        );

        await Promise.all(
          microChlAchms.map(async (achm) => {
            const userAchmProgress = await this.findByUserId(
              findUser.data.id,
              String(achm._id),
            );

            if (
              userAchmProgress.data[0] &&
              !userAchmProgress.data[0].completedAt
            ) {
              const newAchmVal =
                userAchmProgress.data[0].progress + matchData.microChlWon;

              const updatedAchm = await this.updateById(
                String(userAchmProgress.data[0]._id),
                {
                  progress:
                    newAchmVal > achm.requiredAmount
                      ? achm.requiredAmount
                      : newAchmVal,
                  completedAt:
                    newAchmVal >= achm.requiredAmount
                      ? new Date(Date.now())
                      : null,
                },
              );

              if (updatedAchm.completedAt !== null) {
                await addIntoAchieved(achm, userLang);
              }
            }
          }),
        );
      }

      //<=========== Drift Points ===========>
      if (matchData.drift_score > 0) {
        const driftPointAchms = getAllAchievements.data.filter(
          (achm) => achm.requiredTask.en === 'Drift Points',
        );

        await Promise.all(
          driftPointAchms.map(async (achm) => {
            const userAchmProgress = await this.findByUserId(
              findUser.data.id,
              String(achm._id),
            );

            if (
              userAchmProgress.data[0] &&
              !userAchmProgress.data[0].completedAt
            ) {
              const newAchmVal =
                userAchmProgress.data[0].progress + matchData.drift_score;

              const updatedAchm = await this.updateById(
                String(userAchmProgress.data[0]._id),
                {
                  progress:
                    newAchmVal > achm.requiredAmount
                      ? achm.requiredAmount
                      : newAchmVal,
                  completedAt:
                    newAchmVal >= achm.requiredAmount
                      ? new Date(Date.now())
                      : null,
                },
              );

              if (updatedAchm.completedAt !== null) {
                await addIntoAchieved(achm, userLang);
              }
            }
          }),
        );
      }
    }

    //<=========== Credits Earned (Lifetime) ===========>
    if (matchData.coins > 0) {
      const coinsAchms = getAllAchievements.data.filter(
        (achm) => achm.requiredTask.en === 'Credits Earned (Lifetime)',
      );

      await Promise.all(
        coinsAchms.map(async (achm) => {
          const userAchmProgress = await this.findByUserId(
            findUser.data.id,
            String(achm._id),
          );

          if (
            userAchmProgress.data[0] &&
            !userAchmProgress.data[0].completedAt
          ) {
            const newAchmVal =
              userAchmProgress.data[0].progress + matchData.coins;

            const updatedAchm = await this.updateById(
              String(userAchmProgress.data[0]._id),
              {
                progress:
                  newAchmVal > achm.requiredAmount
                    ? achm.requiredAmount
                    : newAchmVal,
                completedAt:
                  newAchmVal >= achm.requiredAmount
                    ? new Date(Date.now())
                    : null,
              },
            );

            if (updatedAchm.completedAt !== null) {
              await addIntoAchieved(achm, userLang);
            }
          }
        }),
      );
    }

    console.log('userAchieved: ', userAchieved);

    return {
      userAchieved,
    };
  }
}
