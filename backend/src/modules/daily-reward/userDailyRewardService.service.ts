import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
} from '@nestjs/common';
import { DailyRewardService } from './daily-reward.service';
import { RewardProgressService } from './reward-progress.service';
import { UserService } from '../user/user.service';
import { GameDataTrxnType } from '../game-data-transaction/schemas/game-data-transaction.schema';
import { GameSettingService } from '../game-setting/game-setting.service';
import { LocalizationService } from '../localization/localization.service';
import {
  DailyRewardsInfoType,
  ResolvedCycleAssetsType,
  UserDailyBmpRewardsType,
  UserDailyRewardsType,
} from './types/daily-reward.type';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { RedisService } from '../redis/redis.service';
import { GameDataService } from '../gameData/gameData.service';
import { GameDataTrxnService } from '../game-data-transaction/game-data-transaction.service';
import { AssetType } from '../assetData/schemas/assetData.schema';
import { GameDataSource } from '../gameData/schemas/gameData.schema';
import { CreateGameDataTrxnDto } from '../game-data-transaction/dto/game-data-transaction.dto';

@Injectable()
export class UserDailyRewardService {
  constructor(
    private readonly dailyRewardService: DailyRewardService,
    private readonly rewardProgressService: RewardProgressService,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    private readonly gameDataService: GameDataService,
    private readonly gameDataTrxnService: GameDataTrxnService,
    private readonly gameSettService: GameSettingService,
    private readonly localeService: LocalizationService,
    private readonly redisService: RedisService,
  ) {}

  //<====================== Helper functions ======================>

  claimIt(claimStateMask: number, day: number): number {
    return claimStateMask | (1 << (day - 1));
  }

  isClaimed(claimStateMask: number, day: number): boolean {
    return (claimStateMask & (1 << (day - 1))) !== 0;
  }

  unclaimIt(claimStateMask: number, day: number): number {
    return claimStateMask & ~(1 << (day - 1));
  }

  countClaims(claimStateMask: number): number {
    let count: number = 0;

    while (claimStateMask > 0) {
      count += claimStateMask & 1;
      claimStateMask >>= 1;
    }

    return count;
  }

  //<====================== Helper functions ======================>

  async getUserRewardProgress(user_id: string) {
    const Today_Start = new Date(Date.now());
    Today_Start.setHours(0, 0, 0, 0);

    const userProgress = await this.rewardProgressService.findByUserId(user_id);

    return {
      data: userProgress.data,
    };
  }

  // async getDailyReward(user_id: string) {
  //   try {
  //     const userLang = await this.gameSettService.getUserLang(user_id);
  //
  //     //Get data from redis if exist
  //     const getDataFromRedis = await this.redisService.get(
  //       `getDailyReward:user:${user_id}:lang:${userLang}`,
  //     );
  //
  //     if (getDataFromRedis) {
  //       return JSON.parse(getDataFromRedis);
  //     }
  //
  //     const [dailyRewards, dailyProgress] = await Promise.all([
  //       this.dailyRewardService.getActiveCycle(userLang),
  //       this.getUserRewardProgress(user_id),
  //     ]);
  //
  //     let data: UserDailyRewardsType[] = await Promise.all(
  //       dailyRewards.data.rewards.map(async (rw, inx) => {
  //         let rewards: DailyRewardsInfoType[] = await Promise.all(
  //           rw.reward_ids.map(async (r) => {
  //             const findData = await this.gameDataService.getGameAndAssetData(
  //               String(r),
  //               userLang,
  //             );
  //
  //             return {
  //               assetType: findData.assetData.assetType,
  //               assetId: findData.assetData.assetId,
  //             };
  //           }),
  //         );
  //
  //         if (rewards.length > 1) {
  //           rewards = [
  //             {
  //               assetType: AssetType.COMBO,
  //               assetId: rewards[0].assetId,
  //             },
  //           ];
  //         }
  //
  //         return {
  //           day: inx + 1,
  //           reward_title_text: rw.reward_title_text,
  //           rewards,
  //           reward_amt_text: rw.reward_amt_text,
  //           isClaimed: this.isClaimed(
  //             dailyProgress.data.claimStateMask,
  //             inx + 1,
  //           ),
  //           isCurrentDay: dailyProgress.data.currentDay === inx + 1,
  //         };
  //       }),
  //     );
  //
  //     let bumper_rewards: UserDailyBmpRewardsType | null = null;
  //     const bumperReward =
  //       dailyRewards.data.rewards[dailyRewards.data.rewards.length - 1]
  //         .bumper_reward;
  //
  //     if (bumperReward) {
  //       let bumperRewardsInfo: DailyRewardsInfoType[] =
  //         bumperReward.bumper_reward_ids
  //           ? await Promise.all(
  //               bumperReward.bumper_reward_ids.map(async (brw) => {
  //                 const findData =
  //                   await this.gameDataService.getGameAndAssetData(
  //                     String(brw),
  //                     userLang,
  //                   );
  //
  //                 return {
  //                   assetType: findData.assetData.assetType,
  //                   assetId: findData.assetData.assetId,
  //                 };
  //               }),
  //             )
  //           : [];
  //
  //       if (bumperRewardsInfo.length > 1) {
  //         bumperRewardsInfo = [
  //           {
  //             assetType: AssetType.COMBO,
  //             assetId: bumperRewardsInfo[0].assetId,
  //           },
  //         ];
  //       }
  //
  //       bumper_rewards = {
  //         reward_title_text: bumperReward.bmp_title_text,
  //         rewards: bumperRewardsInfo,
  //         reward_amt_text: bumperReward.bmp_amt_text,
  //         isClaimed: dailyProgress.data.bumperRewardClaimed,
  //       };
  //     }
  //
  //     await this.redisService.set(
  //       `getDailyReward:user:${user_id}:lang:${userLang}`,
  //       {
  //         data,
  //         bumper_rewards,
  //       },
  //     );
  //
  //     return {
  //       data,
  //       bumper_rewards,
  //     };
  //   } catch (error) {
  //     console.log(error);
  //     throw error;
  //   }
  // }

  private mapRewardIdsToAssetInfo(
    rewardIds: string[],
    assetByGameDataId: Map<string, { assetType: AssetType; assetId: number }>,
  ): DailyRewardsInfoType[] {
    let rewards: DailyRewardsInfoType[] = rewardIds.map((id) => {
      const info = assetByGameDataId.get(String(id));
      if (!info) {
        throw new BadRequestException(`Reward asset not found for id ${id}`);
      }
      return {
        assetType: info.assetType,
        assetId: info.assetId,
      };
    });

    if (rewards.length > 1) {
      rewards = [
        {
          assetType: AssetType.COMBO,
          assetId: rewards[0].assetId,
        },
      ];
    }

    return rewards;
  }

  private async getResolvedCycleAssets(
    lang: Language,
  ): Promise<ResolvedCycleAssetsType> {
    const cacheKey = `dailyRewardData:resolvedCycle:lang:${lang}`;
    const cached = await this.redisService.get(cacheKey);
    if (cached) {
      return JSON.parse(cached);
    }

    const dailyRewards = await this.dailyRewardService.getActiveCycle(lang);

    const allRewardIds: string[] = [];
    for (const rw of dailyRewards.data.rewards) {
      allRewardIds.push(...rw.reward_ids.map(String));
      if (rw.bumper_reward?.bumper_reward_ids?.length) {
        allRewardIds.push(...rw.bumper_reward.bumper_reward_ids.map(String));
      }
    }

    const assetByGameDataId =
      await this.gameDataService.getAssetInfoByGameDataIds(allRewardIds);

    const days = dailyRewards.data.rewards.map((rw, inx) => ({
      day: inx + 1,
      reward_title_text: rw.reward_title_text,
      reward_amt_text: rw.reward_amt_text,
      rewards: this.mapRewardIdsToAssetInfo(rw.reward_ids, assetByGameDataId),
    }));

    let bumper: ResolvedCycleAssetsType['bumper'] = null;

    const bumperReward =
      dailyRewards.data.rewards[dailyRewards.data.rewards.length - 1]
        ?.bumper_reward;

    if (bumperReward) {
      bumper = {
        reward_title_text: bumperReward.bmp_title_text,
        reward_amt_text: bumperReward.bmp_amt_text,
        rewards: this.mapRewardIdsToAssetInfo(
          bumperReward.bumper_reward_ids ?? [],
          assetByGameDataId,
        ),
      };
    }

    const resolved = { days, bumper };
    await this.redisService.set(cacheKey, resolved);
    return resolved;
  }

  async getDailyReward(user_id: string) {
    try {
      const userLang = await this.gameSettService.getUserLang(user_id);

      // Per-user response cache
      const getDataFromRedis = await this.redisService.get(
        `getDailyReward:user:${user_id}:lang:${userLang}`,
      );

      if (getDataFromRedis) {
        return JSON.parse(getDataFromRedis);
      }

      // Shared resolved cycle (assets batched) + user progress in parallel
      const [resolvedCycle, dailyProgress] = await Promise.all([
        this.getResolvedCycleAssets(userLang),
        this.getUserRewardProgress(user_id),
      ]);

      const data: UserDailyRewardsType[] = resolvedCycle.days.map((day) => ({
        day: day.day,
        reward_title_text: day.reward_title_text,
        reward_amt_text: day.reward_amt_text,
        rewards: day.rewards,
        isClaimed: this.isClaimed(dailyProgress.data.claimStateMask, day.day),
        isCurrentDay: dailyProgress.data.currentDay === day.day,
      }));

      const bumper_rewards: UserDailyBmpRewardsType | null =
        resolvedCycle.bumper
          ? {
              reward_title_text: resolvedCycle.bumper.reward_title_text,
              reward_amt_text: resolvedCycle.bumper.reward_amt_text,
              rewards: resolvedCycle.bumper.rewards,
              isClaimed: dailyProgress.data.bumperRewardClaimed,
            }
          : null;

      await this.redisService.set(
        `getDailyReward:user:${user_id}:lang:${userLang}`,
        {
          data,
          bumper_rewards,
        },
      );

      return {
        data,
        bumper_rewards,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async claimReward(user_id: string, isBumper: boolean = false) {
    try {
      const [userLang, userProgress] = await Promise.all([
        this.gameSettService.getUserLang(user_id),
        this.rewardProgressService.findByUserId(user_id),
      ]);

      let reward_date: Date = new Date(Date.now());

      //Check if user already claimed the reward or not!!
      if (isBumper) {
        if (userProgress.data.bumperRewardClaimed) {
          throw new BadRequestException('User already claimed reward!');
        }

        let steak = this.countClaims(userProgress.data.claimStateMask);

        // console.log('bumper-steak: ', steak);

        if (steak < 5) {
          throw new BadRequestException(
            'User is not eligible for bumper reward!',
          );
        }
      } else if (
        this.isClaimed(
          userProgress.data.claimStateMask,
          userProgress.data.currentDay,
        )
      ) {
        throw new BadRequestException('User already claimed reward!');
      }

      //Fetching reward IDs
      let getRewardIds: string[] = [];

      if (isBumper) {
        const getBumperReward =
          await this.dailyRewardService.findBumperReward(userLang);

        getRewardIds = getBumperReward?.bumper_reward?.bumper_reward_ids?.map(
          (brId) => String(brId),
        ) as string[];
      } else {
        const getDailyRewardData = await this.dailyRewardService.findByDay(
          userProgress.data.currentDay as number,
          Language.ENGLISH,
        );

        getRewardIds = getDailyRewardData.reward_ids.map((rwId) =>
          String(rwId),
        );
        reward_date = getDailyRewardData.date;
      }

      //Fetching rewards data
      const docData = await Promise.all(
        getRewardIds.map((rwdId) =>
          this.gameDataService.getGameAndAssetFullDoc(rwdId),
        ),
      );

      //giving rewards to User
      await Promise.all(
        docData.map(async (rwd) => {
          // create rewards transactions
          let payload: CreateGameDataTrxnDto = {
            userId: user_id,
            source: GameDataSource.REWARD_SYSTEM,
            assetName: rwd.assetData.assetName,
            assetType: rwd.assetData.assetType,
            assetId: rwd.assetData.assetId,
            assetDescription:
              rwd.assetData.description !== null
                ? rwd.assetData.description
                : undefined,
            quantity: rwd.gameData.quantity,
            transactionType: GameDataTrxnType.CREDIT,
            isConsumable: rwd.gameData.isConsumable,
            isTradable: rwd.gameData.isTradable,
            expiresAt: rwd.gameData.expiresAt,
          };

          if (rwd.assetData.currencyType !== undefined) {
            payload.currencyType = rwd.assetData.currencyType;
          }

          if (rwd.assetData.rarity !== undefined) {
            payload.rarity = rwd.assetData.rarity;
          }

          await this.gameDataTrxnService.create(payload);

          // update user reward progress
          if (isBumper) {
            userProgress.data.bumperRewardClaimed = true;
            await this.rewardProgressService.updateById(
              String(userProgress.data._id),
              {
                lastClaimedAt: new Date(Date.now()),
                bumperRewardClaimed: true,
              },
            );
          } else {
            await this.rewardProgressService.updateById(
              String(userProgress.data._id),
              {
                lastClaimedAt: new Date(Date.now()),
                claimStateMask: this.claimIt(
                  userProgress.data.claimStateMask,
                  userProgress.data.currentDay,
                ),
              },
            );
          }

          await Promise.all([
            this.redisService.delPattern(`getDailyReward:user:${user_id}:*`),
            this.redisService.del(`dailyRewardProgressData:user:${user_id}`),
          ]);
        }),
      );

      return { message: 'Reward claimed successfully!' };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async seedReward() {
    const findUsers = await this.userService.findAll({ _id: 1 });

    if (!findUsers) {
      return { ok: true };
    }

    await Promise.all(
      findUsers.map((usr) =>
        this.rewardProgressService.create({ userId: String(usr._id) }),
      ),
    );

    return { ok: true };
  }

  async resetReward() {
    await this.rewardProgressService.resetAllUserDailyReward();

    return { ok: true };
  }
}
