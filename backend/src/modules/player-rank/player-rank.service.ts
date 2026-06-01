import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { RewardService } from '../reward/reward.service';
import Redis from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.constant';
import { PlayerRankRepository } from './repository/player-rank.repository';
import {
  PlayerRankConfigType,
  PlayerRankDocType,
} from './types/player-rank.type';
import { UserService } from '../user/user.service';
import { MatchPlayerDataService } from '../match-player-data/match-player-data.service';
import { PlayerRank } from '../user/schemas/user.schema';

@Injectable()
export class PlayerRankService {
  constructor(
    @Inject(REDIS_CLIENT)
    private readonly redis: Redis,
    private readonly playerRankRepo: PlayerRankRepository,
    private readonly rewardService: RewardService,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    private readonly mtPlDataService: MatchPlayerDataService,
  ) {}

  async findById(id: string) {
    try {
      const findPlayerLevel = await this.playerRankRepo.findById(id);

      // console.log('findById', findConfig);

      if (!findPlayerLevel) {
        throw new NotFoundException('Player rank do not found!');
      }

      const data: PlayerRankDocType = {
        id: findPlayerLevel.id,
        rank: findPlayerLevel.rank,
        displayName: findPlayerLevel.displayName,
        xpToRank: findPlayerLevel.xpToRank,
        reward_id: findPlayerLevel.reward_id,
        status: findPlayerLevel.status,
      };

      return {
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findAll(limit: number = 10, page: number = 0) {
    try {
      const findPlayerRank = await this.playerRankRepo.findAll(limit, page);

      const data: PlayerRankDocType[] = await Promise.all(
        findPlayerRank.data.map(async (doc) => {
          const findReward = await this.rewardService.getRewardAndItem(
            String(doc.reward_id),
          );

          return {
            id: doc.id,
            rank: doc.rank,
            displayName: doc.displayName,
            xpToRank: doc.xpToRank,
            reward_id: doc.reward_id,
            reward_name: (findReward.item?.name ??
              findReward.reward?.currency_name) as string,
            quantity: findReward.reward.quantity,
            status: doc.status,
            createdAt: doc.createdAt,
            updatedAt: doc.updatedAt,
          };
        }),
      );

      return {
        data,
        total: findPlayerRank.total,
        page,
        limit,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updatePlayerRank(user_id: string) {
    const MAX_DRIFT = 50000;

    const PlayerRankConfig: PlayerRankConfigType[] = [
      { rank: PlayerRank.SALIK, min: 0, max: 1499 },
      { rank: PlayerRank.SAQR, min: 1500, max: 3199 },
      { rank: PlayerRank.FURSAN, min: 3200, max: 5199 },
      { rank: PlayerRank.AMEER, min: 5200, max: 7199 },
      { rank: PlayerRank.MALIK, min: 7200, max: 8499 },
      { rank: PlayerRank.SULTAN_X, min: 8500, max: 9000 },
    ];

    const findUser = await this.userService.findById(user_id);

    if (!findUser || !findUser.data) {
      throw new NotFoundException('User do not found!');
    }

    let userNewRank: PlayerRank = PlayerRank.SALIK;

    const findMatchs = await this.mtPlDataService.findAllByUserId(user_id);

    const wins = findMatchs.data.filter((match) => match.position === 1);

    const AdjustedWinRate = ((wins.length + 3) / (findMatchs.total + 6)) * 4000;

    const avgDriftPerMatch = findUser.data.totalDriftScore / findMatchs.total;

    const DriftPoints = Math.min(avgDriftPerMatch / MAX_DRIFT, 1.0) * 3000;

    const LevelPoints = Math.sqrt((findUser.data.level - 1) / 49) * 1000;

    let streak = 0;

    findMatchs.data.some((mtc) => {
      if (mtc.position === 1) {
        streak++;
      } else {
        return true;
      }
    });

    const StreakPoints =
      Math.min(Math.log2(streak + 1) / Math.log2(11), 1.0) * 1000;

    const RankScore =
      AdjustedWinRate + DriftPoints + LevelPoints + StreakPoints;

    PlayerRankConfig.some((tier) => {
      if (RankScore >= tier.min && RankScore <= tier.max) {
        userNewRank = tier.rank;
      }
    });

    await this.userService.updateById(user_id, { rank: userNewRank });

    const currRankInx = PlayerRankConfig.findIndex(
      (r) => r.rank === userNewRank,
    );

    const progressPerc =
      (RankScore - PlayerRankConfig[currRankInx].min) /
      (PlayerRankConfig[currRankInx].max - PlayerRankConfig[currRankInx].min);

    return {
      currRank: userNewRank,
      progressPerc,
    };
  }
}
