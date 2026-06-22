import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
} from '@nestjs/common';
import { DailyRewardService } from './daily-reward.service';
import { RewardProgressService } from './reward-progress.service';
import { UserService } from '../user/user.service';
import { RewardTransactionService } from '../reward-transaction/reward-transaction.service';
import { RewardService } from '../gameData/gameData.service';
import { RewardReason } from '../reward-transaction/schemas/reward-transaction.schema';
import { removeUndefined } from '@/utils/helperFunctions';
import { CreateRewardTrxnDto } from '../reward-transaction/dto/reward-transaction.dto';
import {
  RewardCurrType,
  RewardType,
} from '../gameData/schemas/gameData.schema';
import { GameSettingService } from '../game-setting/game-setting.service';
import { LocalizationService } from '../localization/localization.service';
import {
  DailyRewardsInfoType,
  UserDailyBmpRewardsType,
  UserDailyRewardsType,
} from './types/daily-reward.type';
import { ItemType } from '../assetData/schemas/item.schema';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { RedisService } from '../redis/redis.service';
import { GameLangauges } from '@/constants/Constants';
import { LocalizedTextType } from '../localization/types/localized.type';

@Injectable()
export class UserDailyRewardService {
  constructor(
    private readonly dailyRewardService: DailyRewardService,
    private readonly rewardProgressService: RewardProgressService,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    private readonly rewardService: RewardService,
    private readonly rewardTrxnService: RewardTransactionService,
    private readonly gameSettService: GameSettingService,
    private readonly localeService: LocalizationService,
    private readonly redisService: RedisService,
  ) {}

  async getUserRewardProgress(user_id: string) {
    const Today_Start = new Date(Date.now());
    Today_Start.setHours(0, 0, 0, 0);

    const userProgress = await this.rewardProgressService.findByUserId(
      user_id,
      true,
    );

    return {
      data: userProgress.data,
    };
  }

  async getDailyReward(user_id: string) {
    try {
      const userLang = await this.gameSettService.getUserLang(user_id);

      //Get data from redis if exist
      const getDataFromRedis = await this.redisService.get(
        `getDailyReward:user:${user_id}:lang:${userLang}`,
      );

      if (getDataFromRedis) {
        return JSON.parse(getDataFromRedis);
      }

      const dailyRewards =
        await this.dailyRewardService.getActiveCycle(userLang);

      // console.log('dailyRewards: ', JSON.stringify(dailyRewards));

      const dailyProgress = await this.getUserRewardProgress(user_id);

      // console.log('dailyProgress: ', dailyRewards.data.rewards);

      let data: UserDailyRewardsType[] = await Promise.all(
        dailyRewards.data.rewards.map(async (rw, inx) => {
          let rewards: DailyRewardsInfoType[] = await Promise.all(
            rw.reward_ids.map(async (r) => {
              const findReward = await this.rewardService.getRewardAndItem(
                String(r),
                userLang,
              );

              const isItem = findReward.reward.reward_type === RewardType.ITEM;

              return {
                reward_type: isItem
                  ? (findReward.item?.type as ItemType)
                  : (findReward.reward.currency_type as RewardCurrType),
                image_no: findReward.reward.image_no,
              };
            }),
          );

          if (rewards.length > 1) {
            rewards = [
              {
                reward_type: ItemType.COMBO,
                image_no: rewards[0].image_no,
              },
            ];
          }

          return {
            day: inx + 1,
            reward_title_text: rw.reward_title_text,
            rewards,
            reward_amt_text: rw.reward_amt_text,
            isClaimed: dailyProgress.data.claimState[`day${inx + 1}`],
            isCurrentDay: dailyProgress.data.currentDay === inx + 1,
          };
        }),
      );

      let bumper_rewards: UserDailyBmpRewardsType | null = null;
      const bumperReward =
        dailyRewards.data.rewards[dailyRewards.data.rewards.length - 1]
          .bumper_reward;

      // console.log('bumperReward: ', bumperReward);

      if (bumperReward) {
        let bumperRewardsInfo: DailyRewardsInfoType[] =
          bumperReward.bumper_reward_ids
            ? await Promise.all(
                bumperReward.bumper_reward_ids.map(async (brw) => {
                  const findReward = await this.rewardService.getRewardAndItem(
                    String(brw),
                    userLang,
                  );

                  return {
                    reward_type:
                      findReward.reward.reward_type === RewardType.CURRENCY
                        ? (findReward.reward.currency_type as RewardCurrType)
                        : (findReward.item?.type as ItemType),
                    image_no: findReward.reward.image_no,
                  };
                }),
              )
            : [];

        // console.log('bumperRewardsInfo: ', bumperRewardsInfo);

        if (bumperRewardsInfo.length > 1) {
          bumperRewardsInfo = [
            {
              reward_type: ItemType.COMBO,
              image_no: bumperRewardsInfo[0].image_no,
            },
          ];
        }

        bumper_rewards = {
          reward_title_text: bumperReward.bmp_title_text,
          rewards: bumperRewardsInfo,
          reward_amt_text: bumperReward.bmp_amt_text,
          isClaimed: dailyProgress.data.claimState.bumper_reward_claimed,
        };
      }

      // console.log('bumper_rewards: ', bumper_rewards);

      //Store data in redis for 4 hr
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
    const userLang = await this.gameSettService.getUserLang(user_id);
    const userProgress = await this.rewardProgressService.findByUserId(user_id);
    let reward_date: Date = new Date(Date.now());

    //Check if user already claimed the reward or not!!
    if (isBumper) {
      if (userProgress.data.claimState.bumper_reward_claimed) {
        throw new BadRequestException('User already claimed reward!');
      }

      let steak = Object.keys(userProgress.data.claimState).reduce(
        (acc, key) => {
          if (userProgress.data.claimState[key] === true) {
            return acc + 1;
          } else return acc;
        },
        0,
      );

      // console.log('bumper-steak: ', steak);

      if (steak < 5) {
        throw new BadRequestException(
          'User is not eligible for bumper reward!',
        );
      }
    } else if (userProgress.data.claimedToday) {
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

      getRewardIds = getDailyRewardData.reward_ids.map((rwId) => String(rwId));
      reward_date = getDailyRewardData.date;
    }

    //Fetching rewards data
    const rewardsData = await Promise.all(
      getRewardIds.map(async (rwdId) => {
        const findReward =
          await this.rewardService.getRewardAndItemFullDoc(rwdId);
        return findReward;
      }),
    );

    //giving rewards to User
    await Promise.all(
      rewardsData.map(async (rwd) => {
        const isItem = rwd.reward.reward_type === RewardType.ITEM;

        // create rewards transactions
        let payload: CreateRewardTrxnDto = {
          user_id,
          cycle_id: userProgress.data.cycle_id,
          reward_date,
          reward_name:
            isItem && rwd.item
              ? rwd.item.name
              : (rwd.reward.currency?.name as LocalizedTextType),
          reward_type: rwd.reward.reward_type,
          reward_reason: RewardReason.DAILY_REWARD,
          item_type: isItem && rwd.item ? rwd.item.type : undefined,
          currency_type: rwd.reward.currency?.type,
          image_no: rwd.reward.image_no,
          reward_description:
            isItem && rwd.item
              ? rwd.item.description
              : (rwd.reward.currency?.name as LocalizedTextType),
          item_rarity: isItem && rwd.item ? rwd.item.rarity : undefined,
          quantity: rwd.reward.quantity,
          isConsumable: rwd.reward.isConsumable,
          isTradable: rwd.reward.isTradable,
          expiresAt: rwd.reward.expiresAt,
        };

        payload = removeUndefined(payload) as CreateRewardTrxnDto;

        await this.rewardTrxnService.create(payload);

        // update user reward progress
        if (isBumper) {
          userProgress.data.claimState.bumper_reward_claimed = true;
        } else {
          userProgress.data.claimState[`day${userProgress.data.currentDay}`] =
            true;
        }

        await this.rewardProgressService.updateById(userProgress.data.id, {
          lastClaimedAt: new Date(Date.now()),
          claimedToday: true,
          claimState: userProgress.data.claimState,
        });

        // update user profile
        const getUser = await this.userService.findById(user_id);

        if (!getUser || !getUser.data) {
          throw new BadRequestException('User do not found!');
        }

        //give currency to user
        if (!isItem && rwd.reward.currency?.type === RewardCurrType.COIN) {
          await this.userService.updateById(user_id, {
            totalCoins: (getUser.data.totalCoins ?? 0) + rwd.reward.quantity,
          });
        } else if (!isItem && rwd.reward.currency?.type === RewardCurrType.XP) {
          await this.userService.updateById(user_id, {
            totalXp: (getUser.data.totalXp ?? 0) + rwd.reward.quantity,
          });
        }

        //remove data from redis
        await this.redisService.delPattern(`getDailyReward:user:${user_id}:*`);
        await this.redisService.del(`dailyRewardProgressData:user:${user_id}`);
      }),
    );

    return { message: 'Reward claimed successfully!' };
  }

  async seedReward() {
    const findUsers = await this.userService.findAll();

    if (!findUsers || !findUsers.data) {
      return;
    }

    await Promise.all(
      findUsers.data.map(async (usr) => {
        await this.rewardProgressService.create({ user_id: usr.id });
      }),
    );

    return { ok: true };
  }

  async resetReward() {
    await this.rewardProgressService.resetAllUserDailyReward();

    return { ok: true };
  }
}
