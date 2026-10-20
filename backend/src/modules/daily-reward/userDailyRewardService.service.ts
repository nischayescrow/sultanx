import {
  BadRequestException,
  forwardRef,
  GoneException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { Types } from 'mongoose';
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
import { GameDataTrxnCreatePayload } from '../game-data-transaction/dto/game-data-transaction.dto';
import { LevelProgressService } from '../level-progress/level-progress.service';
import { LevelProgressPopUp } from '../level-progress/types/level-progress.type';
import { QueueService } from '../queue/queue.service';
import { JobName, QueueName } from '../queue/queue.constants';
import { RemoteConfigService } from '../config/config.service';
import { DailyCalendarService } from './daily-calendar.service';
import type { DailyClaimView } from './types/daily-calendar.types';

export const BUMPER_REMOVED = 'BUMPER_REMOVED';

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
    @Inject(forwardRef(() => LevelProgressService))
    private readonly levelProgressService: LevelProgressService,
    private readonly queueService: QueueService,
    private readonly dailyCalendar: DailyCalendarService,
    private readonly config: RemoteConfigService,
  ) {}

  //<====================== Helper functions ======================>

  claimIt(claimStateMask: number, day: number): number {
    return claimStateMask | (1 << (day - 1));
  }

  /** Returns whether is claimed. */
  isClaimed(claimStateMask: number, day: number): boolean {
    return (claimStateMask & (1 << (day - 1))) !== 0;
  }

  /** Unclaim It. */
  unclaimIt(claimStateMask: number, day: number): number {
    return claimStateMask & ~(1 << (day - 1));
  }

  /** Counts bitmask or collection entries. */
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

  /** Internal: map reward ids to asset info. */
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

  /** Get Resolved Cycle Assets for API or internal callers. */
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

  /** Get Daily Reward for API or internal callers. */
  async getDailyReward(user_id: string) {
    try {
      const userLang = await this.gameSettService.getUserLang(user_id);

      // Per-user response cache
      const getDataFromRedis = await this.redisService.get(
        `getDailyReward:user:${user_id}:lang:${userLang}`,
      );
      const { legacy_bumper } = await this.config.get('daily_reward');

      if (getDataFromRedis) {
        const cached = JSON.parse(getDataFromRedis) as {
          data: UserDailyRewardsType[];
          bumper_rewards: UserDailyBmpRewardsType | null;
        };
        return legacy_bumper ? cached : { ...cached, bumper_rewards: null };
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
        bumper_rewards: legacy_bumper ? bumper_rewards : null,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** LOB-03 calendar (`GET /reward/calendar`). */
  async getCalendar(user_id: string, week?: number) {
    const lang = await this.gameSettService.getUserLang(user_id);
    return { data: await this.dailyCalendar.calendar(user_id, lang, week) };
  }

  /**
   * `POST|GET /reward/claim`. A day claim is the GDD calendar claim (T27);
   * `isBumper` is the legacy bumper, kept for the shipped client while
   * `daily_reward.legacy_bumper` is on (P5.7.5), else 410 BUMPER_REMOVED.
   */
  async claimReward(
    user_id: string,
    isBumper: boolean = false,
  ): Promise<{
    message: string;
    data?: DailyClaimView;
    levelPopUp?: Partial<LevelProgressPopUp>;
  }> {
    const lang = await this.gameSettService.getUserLang(user_id);
    if (!isBumper) {
      const data = await this.dailyCalendar.claim(user_id, lang);
      return {
        message: this.localeService.translateByI18(
          'common.RewardClaimedSuccessfully',
          lang,
        ),
        data,
      };
    }

    const { legacy_bumper } = await this.config.get('daily_reward');
    if (!legacy_bumper) {
      throw new GoneException({
        statusCode: 410,
        code: BUMPER_REMOVED,
        message: this.localeService.translateByI18(
          'common.BumperRemoved',
          lang,
        ),
      });
    }
    return this.claimLegacyBumper(user_id);
  }

  /** Legacy bumper (P5.7.5): reserves the bumper flag, then grants its items. */
  private async claimLegacyBumper(user_id: string) {
    const isBumper = true;
    const t0 = performance.now();
    const mark = (label: string, since: number) => {
      const now = performance.now();
      console.log(
        `[claimReward] ${label}: ${Math.round(now - since)}ms (total ${Math.round(now - t0)}ms)`,
      );
      return now;
    };

    try {
      let t = t0;
      const [userProgress, activeCycle] = await Promise.all([
        this.rewardProgressService.findByUserId(user_id),
        this.dailyRewardService.getActiveCycle(Language.ENGLISH),
      ]);
      t = mark('1.loadProgress+activeCycle', t);

      if (userProgress.data.bumperRewardClaimed) {
        throw new BadRequestException('User already claimed reward!');
      }

      const streak = this.countClaims(userProgress.data.claimStateMask);
      if (streak < 5) {
        throw new BadRequestException(
          'User is not eligible for bumper reward!',
        );
      }

      const cycleRewards = activeCycle.data.rewards;
      const getRewardIds: string[] = (
        cycleRewards[cycleRewards.length - 1]?.bumper_reward
          ?.bumper_reward_ids ?? []
      ).map(String);

      if (!getRewardIds.length) {
        throw new BadRequestException('No rewards found to claim!');
      }

      t = mark('2.validate+resolveRewardIds', t);

      const docData =
        await this.gameDataService.getGameAndAssetFullDocs(getRewardIds);
      t = mark('3.getGameAndAssetFullDocs', t);

      const trxnPayloads: GameDataTrxnCreatePayload[] = docData.map((rwd) => {
        const payload: GameDataTrxnCreatePayload = {
          _id: String(new Types.ObjectId()),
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

        return payload;
      });
      t = mark('4.buildTrxnPayloads', t);

      const progressId = String(userProgress.data._id);
      const currentDay = userProgress.data.currentDay;
      const claimedAt = new Date();

      const reserved = await this.rewardProgressService.tryReserveClaim(
        progressId,
        {
          isBumper,
          day: currentDay,
          claimedAt,
        },
      );

      if (!reserved) {
        throw new BadRequestException('User already claimed reward!');
      }
      t = mark('5.reserveClaim', t);

      try {
        await this.gameDataTrxnService.grantInventoryCredits(trxnPayloads);
      } catch (grantError) {
        await this.rewardProgressService.releaseClaim(progressId, {
          isBumper,
          day: currentDay,
        });
        throw grantError;
      }
      t = mark('6.grantInventoryCredits', t);

      void this.enqueueRewardTrxns(user_id, trxnPayloads);
      t = mark('7.enqueueRewardTrxns(fire-and-forget)', t);

      let levelPopUp: Partial<LevelProgressPopUp> | undefined;
      const hasXp = trxnPayloads.some(
        (p) => p.assetType === AssetType.XP && p.quantity > 0,
      );

      if (hasXp) {
        const levelResult =
          await this.levelProgressService.updatePlayerLevel(user_id);
        levelPopUp = levelResult?.levelPopUp;
        t = mark('8.updatePlayerLevel', t);
      } else {
        t = mark('8.updatePlayerLevel(skipped-no-xp)', t);
      }

      mark('9.done', t);
      console.log(
        `[claimReward] DONE total=${Math.round(performance.now() - t0)}ms user=${user_id} bumper=${isBumper} rewards=${getRewardIds.length} hasXp=${hasXp}`,
      );

      const userLang = await this.gameSettService.getUserLang(user_id);

      return {
        message: this.localeService.translateByI18(
          'common.RewardClaimedSuccessfully',
          userLang,
        ),
        levelPopUp: levelPopUp ?? undefined,
      };
    } catch (error) {
      console.log(
        `[claimReward] FAILED after ${Math.round(performance.now() - t0)}ms`,
        error,
      );
      throw error;
    }
  }

  /** Queues async work for inventory/audit processing. */
  private async enqueueRewardTrxns(
    userId: string,
    trxns: GameDataTrxnCreatePayload[],
  ): Promise<void> {
    if (!trxns.length) return;

    const jobId = `daily-reward-${userId}-${trxns[0]?._id}-${trxns.length}`;

    try {
      await this.queueService.addJob(
        QueueName.GAME_DATA_TRXN,
        JobName.CREATE_ASSET_TRXNS,
        { userId, trxns },
        {
          jobId,
          attempts: 3,
          backoff: { type: 'exponential', delay: 1000 },
          removeOnComplete: 100,
          removeOnFail: 50,
        },
      );
    } catch (error) {
      const msg = String((error as Error)?.message ?? error).toLowerCase();
      if (msg.includes('already') || msg.includes('exists')) {
        return;
      }
      console.error(
        'enqueueRewardTrxns failed, inserting audit trxns inline',
        error,
      );
      await this.gameDataTrxnService.createAuditOnlyMany(trxns);
    }
  }

  /** Test/admin helper to backfill data for all users. */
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

  /** Reset Reward. */
  async resetReward() {
    await this.rewardProgressService.resetAllUserDailyReward();

    return { ok: true };
  }
}
