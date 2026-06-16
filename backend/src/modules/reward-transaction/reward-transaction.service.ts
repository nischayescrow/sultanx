import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
} from '@nestjs/common';
import { RewardTrxnRepository } from './repositories/reward-transaction.repository';
import { isObjectIdOrHexString } from 'mongoose';
import {
  CreateRewardTrxnDto,
  UpdateRewardTrxnDto,
} from './dto/reward-transaction.dto';
import { removeUndefined } from '@/utils/helperFunctions';
import { RewardTrnxDocType } from './types/reward-transaction.type';
import { PlayerInventoryService } from '../player-inventory/player-inventory.service';
import {
  ItemTypeAssetField,
  TrxnType,
} from '../player-inventory/schema/player-inventory.schema';
import { RedisService } from '../redis/redis.service';

@Injectable()
export class RewardTransactionService {
  constructor(
    private readonly rewardTrxnRepo: RewardTrxnRepository,
    @Inject(forwardRef(() => PlayerInventoryService))
    private readonly playerInvService: PlayerInventoryService,
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
  ) {}

  async findById(id: string) {
    try {
      const isObjectId = isObjectIdOrHexString(id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid reward trxn document id!');
      }

      //Get data from redis if exist
      const getDataFromRedis = await this.redisService.get(
        `rewardTrxnData:${id}`,
      );

      if (getDataFromRedis) {
        const data: RewardTrnxDocType = JSON.parse(getDataFromRedis);

        return data;
      }

      const findDoc: RewardTrnxDocType = await this.rewardTrxnRepo.findById(id);

      //Store data in redis for 4 hr
      await this.redisService.set(`rewardTrxnData:${id}`, findDoc);

      return findDoc;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(createRewardTrxnDto: CreateRewardTrxnDto) {
    try {
      const created = await this.rewardTrxnRepo.create(createRewardTrxnDto);

      // console.log('createdDeafultTrxn: ', created);

      //assign reward item into player inventory:
      if (
        created.item_type &&
        Object.hasOwn(ItemTypeAssetField, created.item_type)
      ) {
        const findInvetory = await this.playerInvService.findByUserIdFullDoc(
          String(createRewardTrxnDto.user_id),
        );

        // console.log("reward-trxn0-create:findInvetory: ", findInvetory._id)

        const updateInvRes = await this.playerInvService.updateById(
          String(findInvetory._id),
          {
            [ItemTypeAssetField[created.item_type]]: [
              ...findInvetory[ItemTypeAssetField[created.item_type]],
              {
                trxn_id: created.id,
                trxn_type: TrxnType.REWARD,
              },
            ],
          },
        );

        // console.log("updateInvRes: ", updateInvRes)
      }

      return created;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updateById(id: string, updateRewardTrxnDto: UpdateRewardTrxnDto) {
    try {
      await this.findById(id);

      updateRewardTrxnDto = removeUndefined(updateRewardTrxnDto);

      const updated = await this.rewardTrxnRepo.update(id, updateRewardTrxnDto);

      const findInvetory = await this.playerInvService.findByUserIdFullDoc(
        String(updated.user_id),
      );

      //remove data from redis
      await this.redisService.del(`rewardTrxnData:${id}`);
      await this.redisService.del(`playerInventoryData:${findInvetory._id}`);
      await this.redisService.del(
        `playerInventoryData:user:full:${updated.user_id}`,
      );
      await this.redisService.del(
        `playerInventoryData:user:${updated.user_id}`,
      );

      return updated;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      const findTrnx = await this.findById(id);

      const deleted = await this.rewardTrxnRepo.delete(id);

      const findInvetory = await this.playerInvService.findByUserIdFullDoc(
        String(findTrnx.user_id),
      );

      //remove data from redis
      await this.redisService.del(`rewardTrxnData:${id}`);
      await this.redisService.del(`playerInventoryData:${findInvetory._id}`);
      await this.redisService.del(
        `playerInventoryData:user:full:${findTrnx.user_id}`,
      );
      await this.redisService.del(
        `playerInventoryData:user:${findTrnx.user_id}`,
      );

      return deleted;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteByUserId(user_id: string) {
    try {
      const findTrxns = await this.rewardTrxnRepo.findByUserId(user_id);

      if (!findTrxns || findTrxns.length < 1) {
        return;
      }

      await Promise.all(
        findTrxns.map(async (trxn) => {
          await this.deleteById(trxn.id);
        }),
      );

      return { status: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
