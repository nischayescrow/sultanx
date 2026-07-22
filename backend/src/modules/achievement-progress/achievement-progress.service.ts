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
import { Achievement } from '../achievement/schemas/achievement.schema';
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

  // async getUserAchmts(
  //   userId: string,
  //   achievementId?: string,
  // ): Promise<{ data: UserAchivementsType[] }> {
  //   try {
  //     const userLang = await this.gameSettService.getUserLang(userId);

  //     if (achievementId === undefined) {
  //       //Get data from redis if exists
  //       const getDataFromRedis = await this.redisService.get(
  //         `achievement-progress:user:${userId}:lang:${userLang}`,
  //       );

  //       if (getDataFromRedis) {
  //         let data: UserAchivementsType[] = JSON.parse(getDataFromRedis);

  //         return { data };
  //       }
  //     }

  //     let data: UserFullAchivementsType[] = [];

  //     let findDoc = await this.achmtProgressRepo.findByUserId(userId);

  //     if (achievementId && achievementId.length > 1) {
  //       // await this.achmtService.findById(achievementId);
  //       findDoc = findDoc.filter(
  //         (achv) => String(achv.achievementId) === achievementId,
  //       );
  //     }

  //     await Promise.all(
  //       findDoc.map(async (doc) => {
  //         const findAchmt = await this.achmtService.findById(
  //           String(doc.achievementId),
  //         );

  //         const getData = await this.gameDataService.getGameAndAssetData(
  //           String(findAchmt.data.rewardId),
  //           userLang,
  //         );

  //         const isAchmExist = data.findIndex(
  //           (achm) => achm.name.en === findAchmt.data.name.en,
  //         );

  //         if (isAchmExist !== -1) {
  //           data[isAchmExist].achievements.push({
  //             assetName: getData.assetData.assetName,
  //             assetId: getData.assetData.assetId,
  //             progress: doc.progress,
  //             requireAmount: findAchmt.data.requiredAmount,
  //             isCompleted: doc.completedAt !== null,
  //             isCurrent: false,
  //           });
  //         } else {
  //           data.push({
  //             name: findAchmt.data.name,
  //             achievements: [
  //               {
  //                 assetName: getData.assetData.assetName,
  //                 assetId: getData.assetData.assetId,
  //                 progress: doc.progress,
  //                 requireAmount: findAchmt.data.requiredAmount,
  //                 isCompleted: doc.progress === findAchmt.data.requiredAmount,
  //                 isCurrent: false,
  //               },
  //             ],
  //             requiredTask: findAchmt.data.requiredTask,
  //             achievement_type: getData.assetData.assetType,
  //           });
  //         }
  //       }),
  //     );

  //     data.map((achm) => {
  //       const achms = [...achm.achievements];

  //       achms.sort((a, b) => a.requireAmount - b.requireAmount);

  //       achms.some((ach) => {
  //         if (!ach.isCompleted && ach.progress < ach.requireAmount) {
  //           ach.isCurrent = true;
  //           return true;
  //         }
  //       });

  //       achm.achievements = [...achms];
  //     });

  //     // Localization
  //     const localizedData: UserAchivementsType[] = [];

  //     await Promise.all(
  //       data.map(async (lAchm: UserFullAchivementsType) => {
  //         localizedData.push({
  //           name: this.localService.translate(lAchm.name, userLang),
  //           achievements: lAchm.achievements.map((ach: SingleAchmType) => ({
  //             assetName: ach.assetName,
  //             assetId: ach.assetId,
  //             progress: ach.progress,
  //             requireAmount: ach.requireAmount,
  //             isCompleted: ach.isCompleted,
  //             isCurrent: ach.isCurrent,
  //           })),
  //           requiredTask: this.localService.translate(
  //             lAchm.requiredTask,
  //             userLang,
  //           ),
  //           achievement_type: lAchm.achievement_type,
  //         });
  //       }),
  //     );

  //     // Store data in redis for 4 hr
  //     await this.redisService.set(
  //       `achievement-progress:user:${userId}:lang:${userLang}`,
  //       localizedData,
  //     );

  //     return { data: localizedData };
  //   } catch (error) {
  //     console.log(error);
  //     throw error;
  //   }
  // }

  async getUserAchmts(
    userId: string,
  ): Promise<{ data: UserAchivementsType[] }> {
    try {
      const userLang = await this.gameSettService.getUserLang(userId);

      //Get data from redis if exists
      const getDataFromRedis = await this.redisService.get(
        `achievement-progress:user:${userId}:lang:${userLang}`,
      );

      if (getDataFromRedis) {
        let data: UserAchivementsType[] = JSON.parse(getDataFromRedis);

        return { data };
      }

      let data: UserAchivementsType[] = [];

      let findDoc = await this.achmtProgressRepo.findByUserId(userId);

      await Promise.all(
        findDoc.map(async (doc) => {
          const findAchmt = await this.achmtService.findByIdWithAssetData(
            String(doc.achievementId),
            userLang,
          );

          const isAchmExist = data.findIndex(
            (achm) => achm.name === findAchmt.name,
          );

          if (isAchmExist !== -1) {
            data[isAchmExist].achievements.push({
              assetName: findAchmt.assetName,
              assetId: findAchmt.assetId,
              progress: doc.progress,
              requireAmount: findAchmt.requiredAmount,
              isCompleted: doc.completedAt !== null,
              isCurrent: false,
            });
          } else {
            data.push({
              name: findAchmt.name,
              achievements: [
                {
                  assetName: findAchmt.assetName,
                  assetId: findAchmt.assetId,
                  progress: doc.progress,
                  requireAmount: findAchmt.requiredAmount,
                  isCompleted: doc.progress === findAchmt.requiredAmount,
                  isCurrent: false,
                },
              ],
              requiredTask: findAchmt.requiredTask,
              achievement_type: findAchmt.assetType,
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

      // Store data in redis for 4 hr
      await this.redisService.set(
        `achievement-progress:user:${userId}:lang:${userLang}`,
        data,
      );

      return { data };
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
      if (!projection && achievementId === undefined) {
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
      findAchmt.data.map(async (achmt) =>
        this.achmtProgressRepo.create({
          userId,
          achievementId: String(achmt._id),
        }),
      ),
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
      await Promise.all([
        this.redisService.del(`achievement-progress:${id}`),
        this.redisService.del(
          `achievement-progress:userId:${findAchmtProgress.data.userId}`,
        ),
        this.redisService.del(
          `achievement-progress:user:${findAchmtProgress.data.userId}:lang:${userLang}`,
        ),
      ]);

      return updated;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      const [findAchmtProgress, deleted] = await Promise.all([
        this.findById(id),
        this.achmtProgressRepo.delete(id),
      ]);

      // remove old data from redis
      await Promise.all([
        this.redisService.del(`achievement-progress:${id}`),
        this.redisService.del(
          `achievement-progress:user_id:${findAchmtProgress.data.userId}`,
        ),
        this.redisService.del(
          `achievement-progress:user:${findAchmtProgress.data.userId}:lang:*`,
        ),
      ]);

      return deleted;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteByUserId(user_id: string): Promise<{ status: boolean }> {
    try {
      await this.achmtProgressRepo.deleteByUserId(user_id);

      return { status: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async seedAchievement() {
    const findUsers = await this.userService.findAll({ _id: 1 });

    if (!findUsers) {
      return { ok: true };
    }

    const findAchmt = await this.achmtService.findAll({
      userId: 1,
      achievementId: 1,
    });

    await Promise.all(
      findUsers.map(async (usr) => {
        await Promise.all(
          findAchmt.data.map(async (achmt) =>
            this.achmtProgressRepo.create({
              userId: String(usr._id),
              achievementId: String(achmt._id),
            }),
          ),
        );
      }),
    );

    return { ok: true };
  }

  /* ===== OLD implementation (kept for reference) =====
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
        achm_name: this.localService.translate(ach.name, lang),
        task: this.localService.translate(ach.requiredTask, lang),
        requireAmount: ach.requiredAmount,
        assetName: getData.assetData.assetName,
        assetId: getData.assetData.assetId,
        assetType: getData.assetData.assetType,
      });
    };

    const getAllAchievements = await this.achmtService.findAll();

    const findUser = await this.userService.findByIdFullDoc(
      String(matchData.userId),
      true,
    );

    const userLang = await this.gameSettService.getUserLang(
      String(matchData.userId),
    );

    const findMatch = await this.matchHistoryService.findById(
      String(matchData.matchId),
      { gameMode: 1 },
    );

    //<=========== Drift Duel Mode ===========>
    const DriftDualMode = await this.gamemodeService.findByIdentity(
      'DriftDual',
      true,
      { _id: 1 },
    );

    if (
      String(findMatch.gameMode) === String(DriftDualMode._id) &&
      matchData.position === 1
    ) {
      const getUserDDMatchs = await this.matchPlDataService.findByUserAndModeId(
        String(matchData.userId),
        String(DriftDualMode._id),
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
              String(findUser._id),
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
              String(findUser._id),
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
    const EliminationMode = await this.gamemodeService.findByIdentity(
      'Eliminate',
      true,
      { _id: 1 },
    );

    if (String(findMatch.gameMode) === String(EliminationMode._id)) {
      const getUserElMatchs = await this.matchPlDataService.findByUserAndModeId(
        String(matchData.userId),
        String(EliminationMode._id),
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
              String(findUser._id),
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
              String(findUser._id),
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
    const FreeToPlayMode = await this.gamemodeService.findByIdentity(
      'FreeToPlay',
      true,
      { _id: 1 },
    );

    if (String(findMatch.gameMode) === String(FreeToPlayMode._id)) {
      //<=========== Photo snaps ===========>
      if (matchData.photoSnaps) {
        const photoSnapAchms = getAllAchievements.data.filter(
          (achm) => achm.requiredTask.en === 'Photo Snaps',
        );

        await Promise.all(
          photoSnapAchms.map(async (achm) => {
            const userAchmProgress = await this.findByUserId(
              String(findUser._id),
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
              String(findUser._id),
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
      if (matchData.driftScore > 0) {
        const driftPointAchms = getAllAchievements.data.filter(
          (achm) => achm.requiredTask.en === 'Drift Points',
        );

        await Promise.all(
          driftPointAchms.map(async (achm) => {
            const userAchmProgress = await this.findByUserId(
              String(findUser._id),
              String(achm._id),
            );

            if (
              userAchmProgress.data[0] &&
              !userAchmProgress.data[0].completedAt
            ) {
              const newAchmVal =
                userAchmProgress.data[0].progress + matchData.driftScore;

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
            String(findUser._id),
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
  ===== END OLD implementation ===== */

  async updateAchievement(matchData: MatchPlayerDataDocument) {
    const userId = String(matchData.userId);

    // Shared reads in parallel
    const [
      getAllAchievements,
      ,
      userLang,
      findMatch,
      DriftDualMode,
      EliminationMode,
      FreeToPlayMode,
      allUserProgress,
    ] = await Promise.all([
      this.achmtService.findAll(),
      this.userService.findByIdFullDoc(userId, true),
      this.gameSettService.getUserLang(userId),
      this.matchHistoryService.findById(String(matchData.matchId), {
        gameMode: 1,
      }),
      this.gamemodeService.findByIdentity('DriftDual', true, { _id: 1 }),
      this.gamemodeService.findByIdentity('Eliminate', true, { _id: 1 }),
      this.gamemodeService.findByIdentity('FreeToPlay', true, { _id: 1 }),
      this.findByUserId(userId),
    ]);

    // Single progress fetch instead of one per achievement
    const progressByAchmId = new Map(
      allUserProgress.data.map((p) => [String(p.achievementId), p]),
    );

    const achievementsByTask = (taskEn: string) =>
      getAllAchievements.data.filter((a) => a.requiredTask.en === taskEn);

    const buildCompleted = async (
      ach: MongoEntity<Achievement>,
    ): Promise<CompletedAchmDoc> => {
      const getData = await this.gameDataService.getGameAndAssetData(
        String(ach.rewardId),
        userLang,
      );

      return {
        achm_name: this.localService.translate(ach.name, userLang),
        task: this.localService.translate(ach.requiredTask, userLang),
        requireAmount: ach.requiredAmount,
        assetName: getData.assetData.assetName,
        assetId: getData.assetData.assetId,
        assetType: getData.assetData.assetType,
      };
    };

    // Absolute progress (win counts, win streak)
    const applyAbsolute = async (
      achms: MongoEntity<Achievement>[],
      value: number,
    ): Promise<CompletedAchmDoc[]> => {
      const results = await Promise.all(
        achms.map(async (achm) => {
          const progress = progressByAchmId.get(String(achm._id));
          if (!progress || progress.completedAt) return null;

          const updated = await this.updateById(String(progress._id), {
            progress: Math.min(value, achm.requiredAmount),
            completedAt: value >= achm.requiredAmount ? new Date() : null,
          });

          return updated.completedAt ? buildCompleted(achm) : null;
        }),
      );

      return results.filter(Boolean) as CompletedAchmDoc[];
    };

    // Incremental progress (stay top 2, snaps, coins, etc.)
    const applyIncrement = async (
      achms: MongoEntity<Achievement>[],
      delta: number,
    ): Promise<CompletedAchmDoc[]> => {
      if (delta <= 0) return [];

      const results = await Promise.all(
        achms.map(async (achm) => {
          const progress = progressByAchmId.get(String(achm._id));
          if (!progress || progress.completedAt) return null;

          const newVal = progress.progress + delta;

          const updated = await this.updateById(String(progress._id), {
            progress: Math.min(newVal, achm.requiredAmount),
            completedAt: newVal >= achm.requiredAmount ? new Date() : null,
          });

          return updated.completedAt ? buildCompleted(achm) : null;
        }),
      );

      return results.filter(Boolean) as CompletedAchmDoc[];
    };

    const modeId = String(findMatch.gameMode);
    const tasks: Promise<CompletedAchmDoc[]>[] = [];

    //<=========== Drift Duel Mode ===========>
    if (modeId === String(DriftDualMode._id) && matchData.position === 1) {
      tasks.push(
        (async () => {
          const matches = await this.matchPlDataService.findByUserAndModeId(
            userId,
            String(DriftDualMode._id),
          );

          //<========== Win Duels: 1/10/50/200/500 ==========>
          const wins = matches.filter((m) => m.position === 1).length;

          //<========== Win Row: 2/5/10/20/50 ==========>
          let streak = 0;
          for (const m of matches) {
            if (m.position === 1) streak++;
            else break;
          }

          const [duelDone, streakDone] = await Promise.all([
            applyAbsolute(achievementsByTask('Win Duels'), wins),
            applyAbsolute(achievementsByTask('Win in a Row'), streak),
          ]);

          return [...duelDone, ...streakDone];
        })(),
      );
    }

    //<=========== Elimination Mode ===========>
    if (modeId === String(EliminationMode._id)) {
      //<=========== Win Elimination 1/10/50/200/500 ===========>
      if (matchData.position === 1) {
        tasks.push(
          (async () => {
            const matches = await this.matchPlDataService.findByUserAndModeId(
              userId,
              String(EliminationMode._id),
            );

            const wins = matches.filter((m) => m.position === 1).length;

            return applyAbsolute(achievementsByTask('Win Elimination'), wins);
          })(),
        );
      }

      //<=========== Stay Top 2 (full match) ===========>
      if (matchData.stayTop2) {
        tasks.push(
          applyIncrement(achievementsByTask('Stay Top 2 (full match)'), 1),
        );
      }
    }

    //<=========== Free to Play Mode ===========>
    if (modeId === String(FreeToPlayMode._id)) {
      //<=========== Photo snaps ===========>
      if (matchData.photoSnaps) {
        tasks.push(applyIncrement(achievementsByTask('Photo Snaps'), 1));
      }

      //<=========== Micro challenges ===========>
      if (matchData.microChlWon > 0) {
        tasks.push(
          applyIncrement(
            achievementsByTask('Win Micro Challenges'),
            matchData.microChlWon,
          ),
        );
      }

      //<=========== Drift Points ===========>
      if (matchData.driftScore > 0) {
        tasks.push(
          applyIncrement(
            achievementsByTask('Drift Points'),
            matchData.driftScore,
          ),
        );
      }
    }

    //<=========== Credits Earned (Lifetime) ===========>
    if (matchData.coins > 0) {
      tasks.push(
        applyIncrement(
          achievementsByTask('Credits Earned (Lifetime)'),
          matchData.coins,
        ),
      );
    }

    const userAchieved = (await Promise.all(tasks)).flat();

    console.log('userAchieved: ', userAchieved);

    return {
      userAchieved,
    };
  }
}
