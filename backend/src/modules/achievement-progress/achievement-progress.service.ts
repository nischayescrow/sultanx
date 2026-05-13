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
  CompletedAchmDoc,
  UserAchivementsType,
} from './types/achievement-progress.type';
import { REDIS_CLIENT } from '../redis/redis.constant';
import Redis from 'ioredis';
import { AchmtProgressDoc } from './schemas/achievement-progress.schema';
import { MatchPlayerDataDocument } from '../match-player-data/schemas/match-players-data.schema';
import { MatchHistoryService } from '../match-history/match-history.service';
import { MatchPlayerDataService } from '../match-player-data/match-player-data.service';
import { AchievementDocument } from '../achievement/schemas/achievement.schema';
import { RewardService } from '../reward/reward.service';

@Injectable()
export class AchievementProgressService {
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly achmtProgressRepo: AchmtProgressRepository,
    private readonly achmtService: AchievementService,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    private readonly gamemodeService: GamemodeService,
    @Inject(forwardRef(() => MatchHistoryService))
    private readonly matchHistoryService: MatchHistoryService,
    @Inject(forwardRef(() => MatchPlayerDataService))
    private readonly matchPlDataService: MatchPlayerDataService,
  ) {}

  async findById(id: string) {
    try {
      const isObjectId = isObjectIdOrHexString(id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid document id!');
      }

      //Get data from redis if exists
      const getDataFromRedis = await this.redis.get(
        `achievement-progress:${id}`,
      );

      if (getDataFromRedis) {
        const data: AchmtProgressDoc = JSON.parse(getDataFromRedis);
        return { data };
      }

      const findDoc = await this.achmtProgressRepo.findById(id);

      // Store data in redis for 4 hr
      await this.redis.set(
        `achievement-progress:${id}`,
        JSON.stringify(findDoc),
        'EX',
        4 * 60 * 60,
      );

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

      // //Get data from redis if exists
      // const getDataFromRedis = await this.redis.get(
      //   `achievement-progress:achievement${id}`,
      // );

      // if (getDataFromRedis) {
      //   const data: AchmtProgressDoc = JSON.parse(getDataFromRedis);
      //   return { data };
      // }

      const findDoc = await this.achmtProgressRepo.findByAchmId(id);

      // // Store data in redis for 4 hr
      // await this.redis.set(
      //   `achievement-progress:${id}`,
      //   JSON.stringify(findDoc),
      //   'EX',
      //   4 * 60 * 60,
      // );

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

      if (!achievement_id) {
        //Get data from redis if exists
        const getDataFromRedis = await this.redis.get(
          `achievement-progress:user:${user_id}`,
        );

        if (getDataFromRedis) {
          const data: UserAchivementsType[] = JSON.parse(getDataFromRedis);

          return { data };
        }
      }

      let data: UserAchivementsType[] = [];

      let findDoc = await this.achmtProgressRepo.findByUserId(user_id);

      if (achievement_id) {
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
          const gameMode = await this.gamemodeService.findById(
            String(findAchmt.data.game_mode),
          );

          const isGameModeExist = data.findIndex(
            (mode) => mode.game_mode === gameMode.data.name,
          );

          if (isGameModeExist !== -1) {
            data[isGameModeExist].achievements.push({
              name: findAchmt.data.name,
              task: findAchmt.data.requiredTask,
              requireAmount: findAchmt.data.requiredAmount,
              progress: doc.progress,
              isCompleted: doc.progress === findAchmt.data.requiredAmount,
            });
          } else {
            data.push({
              game_mode: gameMode.data.name,
              achievements: [
                {
                  name: findAchmt.data.name,
                  task: findAchmt.data.requiredTask,
                  requireAmount: findAchmt.data.requiredAmount,
                  progress: doc.progress,
                  isCompleted: doc.progress === findAchmt.data.requiredAmount,
                },
              ],
            });
          }
        }),
      );

      data = data.map((doc) => {
        const sorted = doc.achievements.sort(
          (a, b) => a.requireAmount - b.requireAmount,
        );

        return {
          game_mode: doc.game_mode,
          achievements: sorted,
        };
      });

      // Store data in redis for 4 hr
      await this.redis.set(
        `achievement-progress:user:${user_id}`,
        JSON.stringify(data),
        'EX',
        4 * 60 * 60,
      );

      return { data };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByUserId(
    user_id: string,
    achievement_id?: string,
  ): Promise<{ data: AchmtProgressDoc[] }> {
    try {
      let findDoc = await this.achmtProgressRepo.findByUserId(user_id);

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
          achievement_id: achmt.id ?? achmt._id,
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
      await this.redis.del(`achievement-progress:${id}`);
      await this.redis.del(
        `achievement-progress:user:${findAchmtProgress.data.user_id}`,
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
      await this.redis.del(`achievement-progress:${id}`);
      await this.redis.del(
        `achievement-progress:user:${findAchmtProgress.data.user_id}`,
      );

      return deleted;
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
              achievement_id: achmt.id,
            });
          }),
        );
      }),
    );

    return { ok: true };
  }

  async updateAchievement(matchData: MatchPlayerDataDocument) {
    const userAchieved: CompletedAchmDoc[] = [];

    const getAllAchievements = await this.achmtService.findAll();

    const findUser = await this.userService.findById(
      String(matchData.user_id),
      true,
    );

    if (!findUser || !findUser.data) {
      throw new NotFoundException('User do not found!');
    }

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

      //<========== Win Duels: 1/10/50/200/500 ==========>
      const winDuelAchms = getAllAchievements.data.filter(
        (achm) => achm.requiredTask === 'Win duels',
      );

      await Promise.all(
        winDuelAchms.map(async (achm) => {
          const userAchmProgress = await this.findByUserId(
            findUser.data.id,
            achm.id ?? achm._id,
          );

          if (userAchmProgress.data[0].completedAt === null) {
            const updatedAchm = await this.updateById(
              userAchmProgress.data[0].id,
              {
                progress: mathcWininDD.length,
                completedAt:
                  mathcWininDD.length === achm.requiredAmount
                    ? new Date(Date.now())
                    : null,
              },
            );

            if (updatedAchm.completedAt !== null) {
              userAchieved.push({
                name: achm.name,
                task: achm.requiredTask,
                requireAmount: achm.requiredAmount,
                reward_id: String(achm.reward_id),
              });
            }
          }
        }),
      );

      //<========== Win Row: 2/5/10/20/50 ==========>
      let matchWonInRow = 0;

      const winInRowAchms = getAllAchievements.data.filter(
        (achm) => achm.requiredTask === 'Win in a Row',
      );

      console.log('winInRowAchms: ', winInRowAchms);

      getUserDDMatchs.some((mtc) => {
        if (mtc.position === 1) {
          matchWonInRow++;
        } else {
          return true;
        }
      });

      console.log('matchWonInRow: ', matchWonInRow);

      await Promise.all(
        winInRowAchms.map(async (achm) => {
          const userAchmProgress = await this.findByUserId(
            findUser.data.id,
            achm.id ?? achm._id,
          );

          if (userAchmProgress.data[0].completedAt === null) {
            const updatedAchm = await this.updateById(
              userAchmProgress.data[0].id,
              {
                progress: matchWonInRow,
                completedAt:
                  mathcWininDD.length === achm.requiredAmount
                    ? new Date(Date.now())
                    : null,
              },
            );

            if (updatedAchm.completedAt !== null) {
              userAchieved.push({
                name: achm.name,
                task: achm.requiredTask,
                requireAmount: achm.requiredAmount,
                reward_id: String(achm.reward_id),
              });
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

      if (matchData.position === 1) {
        const mathcWininEl = getUserElMatchs.filter((mt) => mt.position === 1);

        const winElAchms = getAllAchievements.data.filter(
          (achm) => achm.requiredTask === 'Win Elimination',
        );

        await Promise.all(
          winElAchms.map(async (achm) => {
            const userAchmProgress = await this.findByUserId(
              findUser.data.id,
              achm.id ?? achm._id,
            );

            if (userAchmProgress.data[0].completedAt === null) {
              const updatedAchm = await this.updateById(
                userAchmProgress.data[0].id,
                {
                  progress: mathcWininEl.length,
                  completedAt:
                    mathcWininEl.length === achm.requiredAmount
                      ? new Date(Date.now())
                      : null,
                },
              );

              if (updatedAchm.completedAt !== null) {
                userAchieved.push({
                  name: achm.name,
                  task: achm.requiredTask,
                  requireAmount: achm.requiredAmount,
                  reward_id: String(achm.reward_id),
                });
              }
            }
          }),
        );
      }

      if (matchData.stayTop2) {
        const stayTop2Achms = getAllAchievements.data.filter(
          (achm) => achm.requiredTask === 'Stay Top 2 (full match)',
        );

        const userAchmProgress = await this.findByUserId(
          findUser.data.id,
          stayTop2Achms[0].id ?? stayTop2Achms[0]._id,
        );

        const newAchmVal = userAchmProgress.data[0].progress + 1;

        const updatedAchm = await this.updateById(
          stayTop2Achms[0].id ?? stayTop2Achms[0]._id,
          {
            progress: newAchmVal,
            completedAt:
              newAchmVal === stayTop2Achms[0].requiredAmount
                ? new Date(Date.now())
                : null,
          },
        );

        if (updatedAchm.completedAt !== null) {
          userAchieved.push({
            name: stayTop2Achms[0].name,
            task: stayTop2Achms[0].requiredTask,
            requireAmount: stayTop2Achms[0].requiredAmount,
            reward_id: String(stayTop2Achms[0].reward_id),
          });
        }
      }
    }

    //<=========== Free to Play Mode ===========>
    const FreeToPlayMode =
      await this.gamemodeService.findByIdentity('FreeToPlay');

    if (String(findMatch.data.game_mode) === FreeToPlayMode.id) {
      if (matchData.photoSnaps) {
        const photoSnapAchms = getAllAchievements.data.filter(
          (achm) => achm.requiredTask === 'Photo Snaps',
        );

        const userAchmProgress = await this.findByUserId(
          findUser.data.id,
          photoSnapAchms[0].id ?? photoSnapAchms[0]._id,
        );

        const newAchmVal = userAchmProgress.data[0].progress + 1;

        const updatedAchm = await this.updateById(
          photoSnapAchms[0].id ?? photoSnapAchms[0]._id,
          {
            progress: newAchmVal,
            completedAt:
              newAchmVal === photoSnapAchms[0].requiredAmount
                ? new Date(Date.now())
                : null,
          },
        );

        if (updatedAchm.completedAt !== null) {
          userAchieved.push({
            name: photoSnapAchms[0].name,
            task: photoSnapAchms[0].requiredTask,
            requireAmount: photoSnapAchms[0].requiredAmount,
            reward_id: String(photoSnapAchms[0].reward_id),
          });
        }
      }

      if (matchData.microChlWon > 0) {
        const microChlAchms = getAllAchievements.data.filter(
          (achm) => achm.requiredTask === 'Win Micro Challenges',
        );

        const userAchmProgress = await this.findByUserId(
          findUser.data.id,
          microChlAchms[0].id ?? microChlAchms[0]._id,
        );

        const newAchmVal =
          userAchmProgress.data[0].progress + matchData.microChlWon;

        const updatedAchm = await this.updateById(
          microChlAchms[0].id ?? microChlAchms[0]._id,
          {
            progress: newAchmVal,
            completedAt:
              newAchmVal === microChlAchms[0].requiredAmount
                ? new Date(Date.now())
                : null,
          },
        );

        if (updatedAchm.completedAt !== null) {
          userAchieved.push({
            name: microChlAchms[0].name,
            task: microChlAchms[0].requiredTask,
            requireAmount: microChlAchms[0].requiredAmount,
            reward_id: String(microChlAchms[0].reward_id),
          });
        }
      }

      if (matchData.drift_score > 0) {
        const driftPointAchms = getAllAchievements.data.filter(
          (achm) => achm.requiredTask === 'Drift Points',
        );

        const userAchmProgress = await this.findByUserId(
          findUser.data.id,
          driftPointAchms[0].id ?? driftPointAchms[0]._id,
        );

        const newAchmVal =
          userAchmProgress.data[0].progress + matchData.drift_score;

        const updatedAchm = await this.updateById(
          driftPointAchms[0].id ?? driftPointAchms[0]._id,
          {
            progress: newAchmVal,
            completedAt:
              newAchmVal === driftPointAchms[0].requiredAmount
                ? new Date(Date.now())
                : null,
          },
        );

        if (updatedAchm.completedAt !== null) {
          userAchieved.push({
            name: driftPointAchms[0].name,
            task: driftPointAchms[0].requiredTask,
            requireAmount: driftPointAchms[0].requiredAmount,
            reward_id: String(driftPointAchms[0].reward_id),
          });
        }
      }
    }

    if (matchData.coins > 0) {
      const coinsAchms = getAllAchievements.data.filter(
        (achm) => achm.requiredTask === 'Credits Earned (Lifetime)',
      );

      const userAchmProgress = await this.findByUserId(
        findUser.data.id,
        coinsAchms[0].id ?? coinsAchms[0]._id,
      );

      const newAchmVal = userAchmProgress.data[0].progress + matchData.coins;

      const updatedAchm = await this.updateById(
        coinsAchms[0].id ?? coinsAchms[0]._id,
        {
          progress: newAchmVal,
          completedAt:
            newAchmVal === coinsAchms[0].requiredAmount
              ? new Date(Date.now())
              : null,
        },
      );

      if (updatedAchm.completedAt !== null) {
        userAchieved.push({
          name: coinsAchms[0].name,
          task: coinsAchms[0].requiredTask,
          requireAmount: coinsAchms[0].requiredAmount,
          reward_id: String(coinsAchms[0].reward_id),
        });
      }
    }

    // testing is remained

    return {
      userAchieved,
    };
  }
}
