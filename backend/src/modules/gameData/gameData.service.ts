import { forwardRef, Inject, Injectable } from '@nestjs/common';
import {
  GameDataPopDocType,
  GetGameAssetDataType,
  GetGameAssetFullDataType,
} from './types/gameData.type';
import { RedisService } from '../redis/redis.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { GameDataRepository } from './repositories/gameData.repository';
import { AssetDataService } from '../assetData/assetData.service';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { GameData } from './schemas/gameData.schema';
import { AssetType } from '../assetData/schemas/assetData.schema';

@Injectable()
export class GameDataService {
  constructor(
    private readonly gameDataRepo: GameDataRepository,
    private readonly assetDataService: AssetDataService,
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
  ) {}

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<GameData> }> {
    try {
      if (!projection) {
        //Get data from redis if exist
        const getDataFromRedis = await this.redisService.get(`gameData:${id}`);

        if (getDataFromRedis) {
          // console.log('From redis');
          const data: MongoEntity<GameData> = JSON.parse(getDataFromRedis);

          return {
            data,
          };
        }
      }

      const findDoc = await this.gameDataRepo.findById(id, projection);

      if (!projection) {
        //Store data in redis for 4 hr
        await this.redisService.set(`gameData:${id}`, findDoc);
      }

      return { data: findDoc };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async getGameAndAssetData(
    reward_id: string,
    lang: Language,
    gameDataProj?: MongoProjection,
    assetDataProj?: MongoProjection,
  ): Promise<GetGameAssetDataType> {
    try {
      const findGameData = await this.findById(reward_id, gameDataProj);

      const findAssetData = await this.assetDataService.findById(
        String(findGameData.data.assetRefId),
        lang,
        assetDataProj,
      );

      return {
        gameData: findGameData.data,
        assetData: findAssetData.data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async getGameAndAssetFullDoc(
    reward_id: string,
    gameDataProj?: MongoProjection,
    assetDataProj?: MongoProjection,
  ): Promise<GetGameAssetFullDataType> {
    try {
      const findGameData = await this.findById(reward_id, gameDataProj);

      const findAssetData = await this.assetDataService.findByIdFullDoc(
        String(findGameData.data.assetRefId),
        assetDataProj,
      );

      return {
        gameData: findGameData.data,
        assetData: findAssetData,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async getAllDefaultAsset(
    projection?: MongoProjection,
  ): Promise<GameDataPopDocType[]> {
    try {
      if (!projection) {
        //Get data from redis if exist
        const getDataFromRedis =
          await this.redisService.get(`gameData:default`);

        if (getDataFromRedis) {
          // console.log('From redis');
          const data: GameDataPopDocType[] = JSON.parse(getDataFromRedis);

          return data;
        }
      }

      const findDocs = await this.gameDataRepo.getAllDefaultAssets(projection);

      if (!projection) {
        //Store data in redis for 4 hr
        await this.redisService.set(`gameData:default`, findDocs);
      }

      return findDocs;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
