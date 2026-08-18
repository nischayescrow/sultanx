import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
} from '@nestjs/common';
import { removeUndefined } from '@/utils/helperFunctions';
import { PlayerInventoryService } from '../player-inventory/player-inventory.service';
import { PlayerAsset } from '../player-inventory/schema/player-inventory.schema';
import { FIELD_BY_TYPE } from '../player-inventory/inventory.fields';
import { RedisService } from '../redis/redis.service';
import { GameDataTrxnRepository } from './repositories/game-data-transaction.repository';
import {
  CreateGameDataTrxnDto,
  UpdateGameDataTrxnDto,
} from './dto/game-data-transaction.dto';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import {
  GameDataTrxn,
  GameDataTrxnType,
} from './schemas/game-data-transaction.schema';
import { AssetType, CurrencyType } from '../assetData/schemas/assetData.schema';
import { CarConfigService } from '../car-config/car-config.service';
import { GameDataService } from '../gameData/gameData.service';
import { GameDataSource } from '../gameData/schemas/gameData.schema';
import { UserService } from '../user/user.service';
import { AssetDataService } from '../assetData/assetData.service';

@Injectable()
export class GameDataTrxnService {
  constructor(
    private readonly gameDataTrxnRepo: GameDataTrxnRepository,
    @Inject(forwardRef(() => PlayerInventoryService))
    private readonly playerInvService: PlayerInventoryService,
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
    @Inject(forwardRef(() => CarConfigService))
    private readonly carConfigService: CarConfigService,
    private readonly gameDataService: GameDataService,
    @Inject(forwardRef(() => AssetDataService))
    private readonly assetDataService: AssetDataService,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
  ) {}

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<GameDataTrxn>> {
    try {
      if (!projection) {
        //Get data from redis if exist
        const getDataFromRedis = await this.redisService.get(
          `gameDataTrxn:${id}`,
        );

        if (getDataFromRedis) {
          const data: MongoEntity<GameDataTrxn> = JSON.parse(getDataFromRedis);

          return data;
        }
      }

      const findDoc = await this.gameDataTrxnRepo.findById(id, projection);

      if (!projection) {
        //Store data in redis for 4 hr
        await this.redisService.set(`gameDataTrxn:${id}`, findDoc);
      }

      return findDoc;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(createGameDataTrxnDto: CreateGameDataTrxnDto) {
    try {
      const findInvetory = await this.playerInvService.findByUserIdMongoDoc(
        String(createGameDataTrxnDto.userId),
      );

      const created = await this.gameDataTrxnRepo.create(createGameDataTrxnDto);

      //assign reward item into player inventory:
      const grantField = FIELD_BY_TYPE.get(created.assetType);

      if (created.transactionType === GameDataTrxnType.CREDIT && grantField) {
        const owned =
          ((findInvetory as unknown as Record<string, PlayerAsset[]>)[
            grantField.own
          ] ?? []) as PlayerAsset[];

        const alreadyOwned = owned.some(
          (asset) => asset.assetId === created.assetId,
        );

        if (!alreadyOwned) {
          await this.playerInvService.updateById(String(findInvetory._id), {
            [grantField.own]: [
              ...owned,
              { assetId: created.assetId, isNew: true },
            ],
          });
        }

        if (createGameDataTrxnDto.assetType === AssetType.CAR_SKIN) {
          const carAssetId = await this.assetDataService.getParentAssetId(
            AssetType.CAR_SKIN,
            created.assetId,
          );

          if (carAssetId === undefined) {
            throw new BadRequestException(
              `Car skin ${created.assetId} has no parent car!`,
            );
          }

          const ownedCars = findInvetory.ownCars ?? [];
          if (!ownedCars.some((car) => car.assetId === carAssetId)) {
            await this.playerInvService.updateById(String(findInvetory._id), {
              ownCars: [
                ...ownedCars,
                { assetId: carAssetId, isNew: true },
              ],
            });
          }

          await this.carConfigService.create({
            userId: String(created.userId),
            carAssetId,
            skinAssetId: created.assetId,
          });
        }
      } else if (
        createGameDataTrxnDto.assetType === AssetType.CURRENCY &&
        createGameDataTrxnDto.currencyType !== undefined &&
        createGameDataTrxnDto.currencyType === CurrencyType.COIN
      ) {
        // update user profile
        const getUser = await this.userService.findByIdFullDoc(
          createGameDataTrxnDto.userId,
        );

        await this.userService.updateById(createGameDataTrxnDto.userId, {
          totalCoins:
            (getUser.totalCoins ?? 0) + createGameDataTrxnDto.quantity,
        });
      } else if (createGameDataTrxnDto.assetType === AssetType.XP) {
        const getUser = await this.userService.findByIdFullDoc(
          createGameDataTrxnDto.userId,
        );

        await this.userService.updateById(createGameDataTrxnDto.userId, {
          totalXp: (getUser.totalXp ?? 0) + createGameDataTrxnDto.quantity,
        });
      }

      return created;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updateById(id: string, updateGameDataTrxnDto: UpdateGameDataTrxnDto) {
    try {
      // await this.findById(id);

      updateGameDataTrxnDto = removeUndefined<UpdateGameDataTrxnDto>(
        updateGameDataTrxnDto,
      );

      const updated = await this.gameDataTrxnRepo.update(
        id,
        updateGameDataTrxnDto,
      );

      const findInvetory = await this.playerInvService.findByUserIdMongoDoc(
        String(updated.userId),
        { _id: 1 },
      );

      //remove data from redis
      await Promise.all([
        this.redisService.del(`gameDataTrxn:${id}`),
        this.redisService.del(`playerInventoryData:${findInvetory._id}`),
        this.redisService.del(
          `playerInventoryData:user:mongo:${updated.userId}`,
        ),
        this.redisService.delPattern(
          `playerInventoryData:user:${updated.userId}:*`,
        ),
      ]);

      return updated;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      const findTrnx = await this.findById(id, { userId: 1 });

      const [deleted, findInvetory] = await Promise.all([
        this.gameDataTrxnRepo.delete(id),
        this.playerInvService.findByUserIdMongoDoc(String(findTrnx.userId), {
          _id: 1,
        }),
      ]);

      //remove data from redis
      await Promise.all([
        this.redisService.del(`gameDataTrxn:${id}`),
        this.redisService.del(`playerInventoryData:${findInvetory._id}`),
        this.redisService.del(
          `playerInventoryData:user:mongo:${findTrnx.userId}`,
        ),
        this.redisService.delPattern(
          `playerInventoryData:user:${findTrnx.userId}:*`,
        ),
      ]);

      return deleted;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteByUserId(userId: string) {
    try {
      await this.gameDataTrxnRepo.deleteByUserId(userId);

      return { status: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async createDefaultAstTrxns(userId: string) {
    try {
      const defaultAssetArr = await this.gameDataService.getAllDefaultAsset();

      // console.log('defaultAssetArr: ', defaultAssetArr);

      await Promise.all(
        defaultAssetArr.map(async (asset) => {
          let trxnPayload: CreateGameDataTrxnDto = {
            userId,
            source: GameDataSource.DEFAULT_SYSTEM,
            assetName: asset.assetRefId.assetName,
            assetType: asset.assetRefId.assetType,
            assetId: asset.assetRefId.assetId,
            assetDescription:
              asset.assetRefId.description !== null
                ? asset.assetRefId.description
                : undefined,
            quantity: asset.quantity,
            transactionType: GameDataTrxnType.CREDIT,
            isConsumable: asset.isConsumable,
            isTradable: asset.isTradable,
            expiresAt: asset.expiresAt,
          };

          if (asset.assetRefId.currencyType !== undefined) {
            trxnPayload.currencyType = asset.assetRefId.currencyType;
          }

          if (asset.assetRefId.rarity !== undefined) {
            trxnPayload.rarity = asset.assetRefId.rarity;
          }

          await this.gameDataTrxnRepo.create(trxnPayload);
        }),
      );

      return { status: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
