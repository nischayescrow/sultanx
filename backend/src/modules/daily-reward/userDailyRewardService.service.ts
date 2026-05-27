import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
} from '@nestjs/common';
import { DailyRewardService } from './daily-reward.service';
import { RewardProgressService } from './reward-progress.service';
import { UserService } from '../user/user.service';
import { WeekDay } from '@/constants/Constants';
import { RewardTransactionService } from '../reward-transaction/reward-transaction.service';
import { RewardService } from '../reward/reward.service';
import { RewardReason } from '../reward-transaction/schemas/reward-transaction.schema';
import { RewardItemService } from '../reward-item/reward-item.service';
import { removeUndefined } from '@/utils/helperFunctions';
import { CreateRewardTrxnDto } from '../reward-transaction/dto/reward-transaction.dto';
import { RewardCurrType, RewardType } from '../reward/schemas/reward.schema';
import { GameSettingService } from '../game-setting/game-setting.service';
import { LocalizationService } from '../localization/localization.service';
import {
  DailyRewardsInfoType,
  UserDailyBmpRewardsType,
  UserDailyRewardsType,
} from './types/daily-reward.type';
import Redis from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.constant';
import { ItemType } from '../reward-item/schemas/reward-item.schema';
import { RewardDay } from './schemas/daily-reward.schema';
import { Types } from 'mongoose';

@Injectable()
export class UserDailyRewardService {
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly dailyRewardService: DailyRewardService,
    private readonly rewardProgressService: RewardProgressService,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    private readonly rewardService: RewardService,
    private readonly rewardTrxnService: RewardTransactionService,
    private readonly rewardItemService: RewardItemService,
    private readonly gameSettService: GameSettingService,
    private readonly localeService: LocalizationService,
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
      let bumper_reward: Partial<UserDailyRewardsType> = {};
      const userLang = await this.gameSettService.getUserLang(user_id);

      //Get data from redis if exist
      const getDataFromRedis = await this.redis.get(
        `getDailyReward:user:${user_id}`,
      );

      if (getDataFromRedis) {
        return JSON.parse(getDataFromRedis);
      }

      const dailyRewards = await this.dailyRewardService.getActiveCycle();

      // console.log('dailyRewards: ', JSON.stringify(dailyRewards));

      const dailyProgress = await this.getUserRewardProgress(user_id);

      // console.log('dailyProgress: ', dailyRewards.data.rewards);

      let data: UserDailyRewardsType[] = await Promise.all(
        dailyRewards.data.rewards.map(async (rw, inx) => {
          const rewards = await Promise.all(
            rw.reward_ids.map(async (r) => {
              const findReward = await this.rewardService.getRewardAndItem(
                String(r),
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

          return {
            day: inx + 1,
            reward_title_text: rw.reward_title_text,
            rewards: rewards.map((rwds) => ({
              reward_type: rwds.reward_type,
              image_no: rwds.image_no,
            })),
            reward_amt_text: rw.reward_amt_text,
            isClaimed: dailyProgress.data.claimState[`day${inx + 1}`],
            isCurrentDay: dailyProgress.data.currentDay === inx + 1,
          };
        }),
      );

      const bumperReward =
        dailyRewards.data.rewards[dailyRewards.data.rewards.length - 1]
          ?.bumper_reward;

      let bumperRewardsInfo: DailyRewardsInfoType[] =
        bumperReward?.bumper_reward_ids
          ? await Promise.all(
              bumperReward?.bumper_reward_ids.map(async (brw, inx) => {
                const findReward = await this.rewardService.getRewardAndItem(
                  String(brw),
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

      const bumper_rewards: UserDailyBmpRewardsType = {
        reward_title_text: bumperReward?.bmp_title_text as string,
        rewards: bumperRewardsInfo,
        reward_amt_text: bumperReward?.bmp_amt_text as string,
        isClaimed: dailyProgress.data.claimState.bumper_reward_claimed,
      };

      //Store data in redis for 4 hr
      await this.redis.set(
        `getDailyReward:user:${user_id}`,
        JSON.stringify({
          data,
          bumper_reward,
        }),
        'EX',
        4 * 60 * 60,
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
    const userProgress = await this.rewardProgressService.findByUserId(user_id);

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

      console.log('bumper-steak: ', steak);

      if (steak < 5) {
        throw new BadRequestException(
          'User is not eligible for bumper reward!',
        );
      }
    } else if (userProgress.data.claimedToday) {
      throw new BadRequestException('User already claimed reward!');
    }

    const getRewardData = await this.dailyRewardService.findByDay(
      userProgress.data.currentDay as number,
    );

    const getBumperRewardData = isBumper
      ? await this.dailyRewardService.findBumperRewardIds()
      : null;

    const rewardDoc = await this.rewardService.findById(
      String(
        isBumper ? getBumperRewardData?.reward_ids : getRewardData.reward_ids,
      ),
    );

    const itemDoc = rewardDoc.data.item_id
      ? await this.rewardItemService.findById(String(rewardDoc.data.item_id))
      : null;

    // create reward history transaction
    let payload: CreateRewardTrxnDto = {
      user_id,
      cycle_id: userProgress.data.cycle_id,
      reward_date: isBumper ? new Date(Date.now()) : getRewardData.date,
      reward_name: itemDoc
        ? itemDoc.data.name
        : (rewardDoc.data.currency_name as string),
      reward_type: rewardDoc.data.reward_type,
      reward_reason: RewardReason.DAILY_REWARD,
      item_type: itemDoc ? itemDoc.data.type : undefined,
      currency_type: rewardDoc.data.currency_type,
      image_no: rewardDoc.data.image_no,
      reward_description: itemDoc
        ? itemDoc.data.description
        : rewardDoc.data.currency_name,
      item_rarity: itemDoc ? itemDoc.data.rarity : undefined,
      quantity: rewardDoc.data.quantity,
      isConsumable: rewardDoc.data.isConsumable,
      isTradable: rewardDoc.data.isTradable,
      expiresAt: rewardDoc.data.expiresAt,
    };

    payload = removeUndefined(payload) as CreateRewardTrxnDto;

    await this.rewardTrxnService.create(payload);

    if (isBumper) {
      userProgress.data.claimState.bumper_reward_claimed = true;
    } else {
      userProgress.data.claimState[`day${userProgress.data.currentDay}`] = true;
    }

    // update user reward progress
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

    if (
      rewardDoc.data.reward_type === RewardType.CURRENCY &&
      rewardDoc.data.currency_type === RewardCurrType.COIN
    ) {
      await this.userService.updateById(user_id, {
        totalCoins: (getUser.data.totalCoins ?? 0) + rewardDoc.data.quantity,
      });
    }

    //remove data from redis
    await this.redis.del(`getDailyReward:user:${user_id}`);
    await this.redis.del(`dailyRewardProgressData:user:${user_id}`);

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
