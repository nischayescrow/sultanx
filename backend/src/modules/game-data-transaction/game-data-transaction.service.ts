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
import { UpdatePlayerInventoryDto } from '../player-inventory/dto/create-player-inventory.dto';
import { RedisService } from '../redis/redis.service';
import { GameDataTrxnRepository } from './repositories/game-data-transaction.repository';
import {
  CreateGameDataTrxnDto,
  GameDataTrxnCreatePayload,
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

  /** Loads an audit transaction row with optional Redis cache. */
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

  /** Records a credit/debit row and applies inventory/wallet grants. */
  async create(createGameDataTrxnDto: GameDataTrxnCreatePayload) {
    try {
      const created = await this.gameDataTrxnRepo.create(createGameDataTrxnDto);
      await this.grantInventoryCredits([createGameDataTrxnDto]);
      return created;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Sequentially creates multiple transactions (each triggers grant logic). */
  async createMany(trxns: GameDataTrxnCreatePayload[]) {
    for (const trxn of trxns) {
      await this.create(trxn);
    }
    return { status: true };
  }

  /** Audit-only insert. Does not grant inventory (caller already granted sync). */
  async createAuditOnlyMany(trxns: GameDataTrxnCreatePayload[]) {
    for (const trxn of trxns) {
      if (trxn._id) {
        const existing = await this.gameDataTrxnRepo.findDocumentById(trxn._id);
        if (existing) continue;
      }
      await this.gameDataTrxnRepo.create(trxn);
    }
    return { status: true };
  }

  /**
   * Grant owned inventory / wallet effects in the request (idempotent).
   * Used by level-up and achievement unlocks; game-data-trxn rows stay queued.
   */
  async grantInventoryCredits(
    payloads: GameDataTrxnCreatePayload[],
  ): Promise<void> {
    if (!payloads.length) return;

    const userId = String(payloads[0].userId);
    const findInvetory = await this.playerInvService.findByUserIdMongoDoc(
      userId,
    );
    const owned = findInvetory as unknown as Record<string, PlayerAsset[]>;
    const patch: UpdatePlayerInventoryDto = {};

    const currentOwned = (fieldName: keyof UpdatePlayerInventoryDto): PlayerAsset[] =>
      (patch[fieldName] as PlayerAsset[] | undefined) ??
      [...((owned[fieldName as string] ?? []) as PlayerAsset[])];

    const carConfigJobs: Promise<unknown>[] = [];
    let coins = 0;
    let xp = 0;

    for (const payload of payloads) {
      const txType =
        payload.transactionType ?? GameDataTrxnType.CREDIT;
      const grantField = FIELD_BY_TYPE.get(payload.assetType);

      if (txType === GameDataTrxnType.CREDIT && grantField) {
        const list = currentOwned(grantField.own);
        if (!list.some((asset) => asset.assetId === payload.assetId)) {
          list.push({ assetId: payload.assetId, isNew: true });
          patch[grantField.own] = list;
        }

        if (payload.assetType === AssetType.CAR_SKIN) {
          const carAssetId = await this.assetDataService.getParentAssetId(
            AssetType.CAR_SKIN,
            payload.assetId,
          );

          if (carAssetId === undefined) {
            throw new BadRequestException(
              `Car skin ${payload.assetId} has no parent car!`,
            );
          }

          const cars = currentOwned('ownCars');
          if (!cars.some((car) => car.assetId === carAssetId)) {
            cars.push({ assetId: carAssetId, isNew: true });
            patch.ownCars = cars;
          }

          carConfigJobs.push(
            this.carConfigService.create({
              userId,
              carAssetId,
              skinAssetId: payload.assetId,
            }),
          );
        }
      } else if (
        payload.assetType === AssetType.CURRENCY &&
        payload.currencyType === CurrencyType.COIN
      ) {
        coins += payload.quantity;
      } else if (payload.assetType === AssetType.XP) {
        xp += payload.quantity;
      }
    }

    const writes: Promise<unknown>[] = [];
    if (Object.keys(patch).length) {
      writes.push(
        this.playerInvService.updateById(String(findInvetory._id), patch),
      );
    }
    if (coins > 0) {
      writes.push(
        this.userService.incrementWallet(userId, { totalCoins: coins }),
      );
    }
    if (xp > 0) {
      writes.push(this.userService.incrementWallet(userId, { totalXp: xp }));
    }
    writes.push(...carConfigJobs);

    if (writes.length) {
      await Promise.all(writes);
    }
  }

  /** Updates a transaction row and clears related inventory/trxn caches. */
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
        this.redisService.delLangKeys(
          `playerInventoryData:user:${updated.userId}`,
        ),
      ]);

      return updated;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Deletes one transaction and invalidates cached inventory views. */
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
        this.redisService.delLangKeys(
          `playerInventoryData:user:${findTrnx.userId}`,
        ),
      ]);

      return deleted;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Removes all transaction history for a user (account cleanup). */
  async deleteByUserId(userId: string) {
    try {
      await this.gameDataTrxnRepo.deleteByUserId(userId);

      return { status: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Seeds audit rows for default starter assets without re-granting inventory. */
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
