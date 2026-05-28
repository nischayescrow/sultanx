import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  CreatePlayerInventoryDto,
  UpdatePlayerInventoryDto,
} from './dto/create-player-inventory.dto';
import Redis from 'ioredis';
import { PlayerInventoryRepository } from './repository/player-inventory.repository';
import { REDIS_CLIENT } from '../redis/redis.constant';
import { isObjectIdOrHexString } from 'mongoose';
import {
  PlayerAssetResType,
  PlayerAssets,
  PlayerInventoryDocType,
  PlayerInvetoryByUser,
} from './types/player-inventory.type';
import { removeUndefined, toDotNotation } from '@/utils/helperFunctions';
import { UserService } from '../user/user.service';
import {
  OwnedAssetField,
  PlayerAsset,
  PlayerInventoryDocument,
  TrxnType,
} from './schema/player-inventory.schema';
import { RewardTransactionService } from '../reward-transaction/reward-transaction.service';
import { ItemType } from '../item/schemas/item.schema';
import { RewardCurrType, RewardType } from '../reward/schemas/reward.schema';
import { UpdatePlayerInvByUserDto } from './dto/update-player-inv-by-user.dto copy';

@Injectable()
export class PlayerInventoryService {
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly playerInvetoryRepo: PlayerInventoryRepository,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    private readonly rewardTrxnService: RewardTransactionService,
  ) {}

  async fetchAsset(asset: PlayerAsset): Promise<PlayerAssetResType> {
    if (asset.trxn_type === TrxnType.REWARD) {
      const findTrxn = await this.rewardTrxnService.findById(
        String(asset.trxn_id),
      );

      const isItem = findTrxn.data.reward_type === RewardType.ITEM;

      return {
        trxn_id: findTrxn.data.id,
        trxn_type: isItem
          ? (findTrxn.data.item_type as ItemType)
          : (findTrxn.data.currency_type as RewardCurrType),
        asset_no: findTrxn.data.image_no,
      };
    } else {
      return {
        trxn_id: '',
        trxn_type: ItemType.COMBO,
        asset_no: 0,
      };
    }
  }

  async findById(id: string): Promise<{ data: PlayerInventoryDocType }> {
    try {
      if (!isObjectIdOrHexString(id)) {
        throw new BadRequestException('Invalid Match Id!');
      }

      const findInvetory = await this.playerInvetoryRepo.findById(id);

      // console.log('findById', findInvetory);

      if (!findInvetory) {
        throw new NotFoundException('Playor inventory do not found!');
      }

      const data: PlayerInventoryDocType = {
        id: String(findInvetory.id),
        user_id: String(findInvetory.user_id),
        equipped_avatarFrame: findInvetory.equipped_avatarFrame,
        owned_avatarFrame: findInvetory.owned_avatarFrame,
        equipped_character: findInvetory.equipped_character,
        owned_character: findInvetory.owned_character,
        equipped_nameFrame: findInvetory.equipped_nameFrame,
        owned_nameFrame: findInvetory.owned_nameFrame,
        equipped_title: findInvetory.equipped_title,
        owned_titles: findInvetory.owned_titles,
        equipped_badges: findInvetory.equipped_badges,
        owned_badges: findInvetory.owned_badges,
        createdAt: findInvetory.createdAt,
        updatedAt: findInvetory.updatedAt,
      };

      return {
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByUserIdFullDoc(id: string): Promise<PlayerInventoryDocument> {
    try {
      const findInvetory = await this.playerInvetoryRepo.findByUserId(id);

      if (!findInvetory) {
        throw new NotFoundException('Player Inventory do not found!');
      }

      return findInvetory;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByUserId(id: string): Promise<{ data: PlayerInvetoryByUser }> {
    try {
      const findInvetory = await this.playerInvetoryRepo.findByUserId(id);

      // console.log('findById', findInvetory);

      if (!findInvetory) {
        throw new NotFoundException('Player Inventory do not found!');
      }

      let data: PlayerInvetoryByUser = {
        equipped_avatarFrame: null,
        owned_avatarFrame: [],
        equipped_character: null,
        owned_character: [],
        equipped_nameFrame: null,
        owned_nameFrame: [],
        equipped_title: null,
        owned_titles: [],
        equipped_badges: null,
        owned_badges: [],
      };

      const playerAssets: PlayerAssets = {
        equipped_avatarFrame: findInvetory.equipped_avatarFrame,
        owned_avatarFrame: findInvetory.owned_avatarFrame,
        equipped_character: findInvetory.equipped_character,
        owned_character: findInvetory.owned_character,
        equipped_nameFrame: findInvetory.equipped_nameFrame,
        owned_nameFrame: findInvetory.owned_nameFrame,
        equipped_title: findInvetory.equipped_title,
        owned_titles: findInvetory.owned_titles,
        equipped_badges: findInvetory.equipped_badges,
        owned_badges: findInvetory.owned_badges,
      };

      await Promise.all(
        Object.keys(playerAssets).map(async (aKey) => {
          if (Array.isArray(playerAssets[aKey])) {
            data[aKey] = await Promise.all(
              playerAssets[aKey].map(async (ast) => {
                return await this.fetchAsset(ast);
              }),
            );
          } else {
            data[aKey] = await this.fetchAsset(playerAssets[aKey]);
          }
        }),
      );

      return {
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(user_id: string) {
    // console.log('CreatePlayerInventoryDto: ', CreatePlayerInventoryDto);

    try {
      const findInvetory = await this.playerInvetoryRepo.findByUserId(user_id);

      if (findInvetory) {
        throw new BadRequestException('Player already have inventory!');
      }

      const createdInventory = await this.playerInvetoryRepo.create({
        user_id,
      });

      return createdInventory;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updateById(
    id: string,
    updatePlayerInventoryDto: UpdatePlayerInventoryDto,
  ) {
    // console.log('updatePlayerInventoryDto: ', updatePlayerInventoryDto);
    try {
      const findInvetory = await this.findById(id);

      if (
        updatePlayerInventoryDto.user_id &&
        findInvetory.data.user_id !== updatePlayerInventoryDto.user_id
      ) {
        const findInvetory = await this.findByUserId(
          updatePlayerInventoryDto.user_id,
        );

        if (findInvetory && findInvetory.data) {
          throw new BadRequestException('Player inventory already exist!');
        }
      }

      updatePlayerInventoryDto = toDotNotation(updatePlayerInventoryDto);

      await this.playerInvetoryRepo.update(id, updatePlayerInventoryDto);

      return {
        message: 'Inventory updated successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async isUserOwnAsset(ownField: PlayerAsset[], trxn_id: string) {
    const isOwn = Array.from(ownField).findIndex(
      (ast) => String(ast.trxn_id) === trxn_id,
    );

    if (isOwn === -1)
      throw new UnauthorizedException('User do not own the Asset!!');

    return isOwn;
  }

  async updateByUserId(user_id: string, updateDto: UpdatePlayerInvByUserDto) {
    try {
      const updatePlayerInventoryDto: UpdatePlayerInventoryDto = {};

      if (Object.keys(updateDto).length < 1) {
        return {
          message: 'Inventory updated successfully',
        };
      }

      const findInvetory = await this.findByUserIdFullDoc(user_id);

      updateDto = removeUndefined(updateDto);

      await Promise.all(
        Object.keys(updateDto).map(async (uKey) => {
          const getOwnField: string = OwnedAssetField[uKey];

          let equippedAssets: PlayerAsset | PlayerAsset[] = [];

          if (Array.isArray(updateDto[uKey])) {
            const indexs: number[] = await Promise.all(
              (updateDto[uKey] as string[]).map(async (k) => {
                return await this.isUserOwnAsset(
                  findInvetory[getOwnField] as PlayerAsset[],
                  k,
                );
              }),
            );

            updatePlayerInventoryDto[uKey] = indexs.map(
              (inx) => findInvetory[getOwnField][inx] as PlayerAsset,
            );
          } else {
            const index = await this.isUserOwnAsset(
              findInvetory[getOwnField] as PlayerAsset[],
              updateDto[uKey] as string,
            );

            updatePlayerInventoryDto[uKey] = findInvetory[getOwnField][index];
          }
        }),
      );

      await this.playerInvetoryRepo.update(
        findInvetory.id ?? findInvetory._id,
        updatePlayerInventoryDto,
      );

      return {
        message: 'Inventory updated successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      const findInvetory = await this.findById(id);

      await this.playerInvetoryRepo.delete(id);

      return {
        message: 'Player inventory deleted successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async seed() {
    const findUsers = await this.userService.findAll();

    if (!findUsers || !findUsers.data) {
      return;
    }

    await Promise.all(
      findUsers.data.map(async (usr) => {
        await this.create(usr.id);
      }),
    );

    return { ok: true };
  }
}
