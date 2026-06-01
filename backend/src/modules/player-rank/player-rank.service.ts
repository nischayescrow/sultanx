import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { RewardService } from '../reward/reward.service';
import Redis from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.constant';
import { PlayerRankRepository } from './repository/player-rank.repository';
import { PlayerRankDocType } from './types/player-rank.type';
import { UserService } from '../user/user.service';
import { MatchPlayerDataService } from '../match-player-data/match-player-data.service';

@Injectable()
export class PlayerRankService {
  constructor(
    @Inject(REDIS_CLIENT)
    private readonly redis: Redis,
    private readonly playerRankRepo: PlayerRankRepository,
    private readonly rewardService: RewardService,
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
    const findUser = await this.userService.findById(user_id);

    if (!findUser || !findUser.data) {
      throw new NotFoundException('User do not found!');
    }

    const findMatchs = await this.mtPlDataService.findAllByUserId(user_id);
    const wins = findMatchs.data.filter((match) => match.position === 1);

    const AdjustedWinRate = (wins.length + 3) / (findMatchs.total + 6);
  }
}
