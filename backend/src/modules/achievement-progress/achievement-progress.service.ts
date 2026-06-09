import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AchmtProgressRepository } from './repositories/achievement-progress.repository';
import { isObjectIdOrHexString } from 'mongoose';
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
import { AchmtProgressDoc } from './schemas/achievement-progress.schema';
import { MatchPlayerDataDocument } from '../match-player-data/schemas/match-players-data.schema';
import { MatchHistoryService } from '../match-history/match-history.service';
import { MatchPlayerDataService } from '../match-player-data/match-player-data.service';
import { RewardService } from '../reward/reward.service';
import { RewardCurrType, RewardType } from '../reward/schemas/reward.schema';
import { GameSettingService } from '../game-setting/game-setting.service';
import { LocalizationService } from '../localization/localization.service';
import { AchievementDocument } from '../achievement/schemas/achievement.schema';
import { ItemType } from '../item/schemas/item.schema';
import { RedisService } from '../redis/redis.service';
import { Language } from '../game-setting/schemas/game-setting.schema';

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
    private readonly rewardService: RewardService,
    private readonly gameSettService: GameSettingService,
    private readonly localService: LocalizationService,
    private readonly redisService: RedisService,
  ) {}

  async findById(id: string) {
    try {
      const isObjectId = isObjectIdOrHexString(id);

      if (!isObjectId) {
        throw new BadRequestException(
          'Invalid Achievement progress document id!',
        );
      }

      //Get data from redis if exists
      const getDataFromRedis = await this.redisService.get(
        `achievement-progress:${id}`,
      );

      if (getDataFromRedis) {
        const data: AchmtProgressDoc = JSON.parse(getDataFromRedis);
        return { data };
      }

      const findDoc = await this.achmtProgressRepo.findById(id);

      // Store data in redis for 4 hr
      await this.redisService.set(`achievement-progress:${id}`, findDoc);

      return { data: findDoc };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByAchmId(id: string) {
    try {
      const isObjectId = isObjectIdOrHexString(id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid Achievement document id!');
      }

      console.log('findByAchmId', id);

      const findDoc = await this.achmtProgressRepo.findByAchmId(id);

      return findDoc;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async getUserAchmts(
    user_id: string,
    achievement_id?: string,
  ): Promise<{ data: UserAchivementsType[] }> {
    try {
      await this.userService.findById(user_id);

      const userLang = await this.gameSettService.getUserLang(user_id);

      if (achievement_id === undefined) {
        //Get data from redis if exists
        const getDataFromRedis = await this.redisService.get(
          `achievement-progress:user:${user_id}:lang:${userLang}`,
        );

        if (getDataFromRedis) {
          let data: UserAchivementsType[] = JSON.parse(getDataFromRedis);

          return { data };
        }
      }

      let data: UserFullAchivementsType[] = [];

      let findDoc = await this.achmtProgressRepo.findByUserId(user_id);

      if (achievement_id && achievement_id.length > 1) {
        await this.achmtService.findById(achievement_id);

        findDoc = findDoc.filter(
          (achv) => String(achv.achievement_id) === achievement_id,
        );
      }

      await Promise.all(
        findDoc.map(async (doc) => {
          const findAchmt = await this.achmtService.findById(
            String(doc.achievement_id),
          );

          const getReward = await this.rewardService.getRewardAndItem(
            String(findAchmt.data.reward_id),
            userLang,
          );

          const isItem = getReward.reward.reward_type === RewardType.ITEM;

          const isAchmExist = data.findIndex(
            (achm) => achm.name.en === findAchmt.data.name.en,
          );

          if (isAchmExist !== -1) {
            data[isAchmExist].achievements.push({
              reward_name: isItem
                ? (getReward.item?.name as string)
                : (getReward.reward.currency_name as string),
              reward_image_no: getReward.reward.image_no,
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
                  reward_name: isItem
                    ? (getReward?.item?.name as string)
                    : (getReward.reward.currency_name as string),
                  reward_image_no: getReward.reward.image_no,
                  progress: doc.progress,
                  requireAmount: findAchmt.data.requiredAmount,
                  isCompleted: doc.progress === findAchmt.data.requiredAmount,
                  isCurrent: false,
                },
              ],
              requiredTask: findAchmt.data.requiredTask,
              achievement_type:
                (getReward?.item?.type as ItemType) ??
                getReward.reward.currency_type,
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
              reward_name: ach.reward_name,
              reward_image_no: ach.reward_image_no,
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
        `achievement-progress:user:${user_id}:lang:${userLang}`,
        localizedData,
      );

      return { data: localizedData };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByUserId(
    user_id: string,
    achievement_id?: string,
  ): Promise<{ data: AchievementDocType[] }> {
    try {
      const getDataFromRedis = await this.redisService.get(
        `achievement-progress:user_id:${user_id}`,
      );

      if (getDataFromRedis) {
        const data: AchievementDocType[] = JSON.parse(getDataFromRedis);

        return { data };
      }

      let findDoc = await this.achmtProgressRepo.findByUserId(user_id);

      // Store data in redis for 4 hr
      await this.redisService.set(
        `achievement-progress:user_id:${user_id}`,
        findDoc,
      );

      if (achievement_id) {
        await this.achmtService.findById(achievement_id);

        findDoc = findDoc.filter(
          (achv) => String(achv.achievement_id) === achievement_id,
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

  async createUserAchievements(user_id: string) {
    const findAchmt = await this.achmtService.findAll();

    await Promise.all(
      findAchmt.data.map(async (achmt) => {
        await this.achmtProgressRepo.create({
          user_id,
          achievement_id: String(achmt._id),
        });
      }),
    );
  }

  async updateById(id: string, updateAchmtProgressDto: UpdateAchmtProgressDto) {
    try {
      const findAchmtProgress = await this.findById(id);
      const findAchmt = await this.achmtService.findById(
        String(findAchmtProgress.data.achievement_id),
      );

      const userLang = await this.gameSettService.getUserLang(
        String(findAchmtProgress.data.user_id),
      );

      if (updateAchmtProgressDto.user_id) {
        const findUser = await this.userService.findById(
          updateAchmtProgressDto.user_id,
        );

        if (!findUser || !findUser.data) {
          throw new NotFoundException('User do not found!');
        }
      }

      if (
        updateAchmtProgressDto.achievement_id &&
        updateAchmtProgressDto.achievement_id !==
          String(findAchmtProgress.data.achievement_id)
      ) {
        await this.achmtService.findById(updateAchmtProgressDto.achievement_id);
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
        `achievement-progress:user_id:${findAchmtProgress.data.user_id}`,
      );
      await this.redisService.del(
        `achievement-progress:user:${findAchmtProgress.data.user_id}:lang:${userLang}`,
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
      const userLang = await this.gameSettService.getUserLang(
        String(findAchmtProgress.data.user_id),
      );

      const deleted = await this.achmtProgressRepo.delete(id);

      // remove old data from redis
      await this.redisService.del(`achievement-progress:${id}`);
      await this.redisService.del(
        `achievement-progress:user_id:${findAchmtProgress.data.user_id}`,
      );
      await this.redisService.del(
        `achievement-progress:user:${findAchmtProgress.data.user_id}:lang:${userLang}`,
      );

      return deleted;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteByUserId(user_id: string): Promise<{ status: boolean }> {
    try {
      const getAchmProgress = await this.findByUserId(user_id);

      await Promise.all(
        getAchmProgress.data.map(async (achm) => {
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

    const findAchmt = await this.achmtService.findAll();

    await Promise.all(
      findUsers.data.map(async (usr) => {
        await Promise.all(
          findAchmt.data.map(async (achmt) => {
            await this.achmtProgressRepo.create({
              user_id: usr.id,
              achievement_id: String(achmt._id),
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
      ach: AchievementDocument,
      lang: Language = Language.ENGLISH,
    ) => {
      const reward = await this.rewardService.getRewardAndItem(
        String(ach.reward_id),
        lang,
      );

      const isItem = reward.reward.reward_type === RewardType.ITEM;

      userAchieved.push({
        achm_name: await this.localService.translate(ach.name, lang),
        task: await this.localService.translate(ach.requiredTask, lang),
        requireAmount: ach.requiredAmount,
        reward_name: isItem
          ? (reward?.item?.name as string)
          : (reward.reward.currency_name as string),
        reward_id: String(ach.reward_id),
        reward_type: isItem
          ? (reward?.item?.type as ItemType)
          : (reward.reward.currency_type as RewardCurrType),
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
