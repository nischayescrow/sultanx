import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
} from '@nestjs/common';
import { isObjectIdOrHexString } from 'mongoose';
import {
  GameDataDocType,
  GetRewardItemFullDocType,
  GetRewardItemResType,
} from './types/gameData.type';
import { RedisService } from '../redis/redis.service';
import { LocalizationService } from '../localization/localization.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { GameDataRepository } from './repositories/gameData.repository';
import { AssetDataService } from '../assetData/assetData.service';

@Injectable()
export class GameDataService {
  constructor(
    private readonly gameDataRepo: GameDataRepository,
    private readonly assetDataService: AssetDataService,
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
    private readonly localService: LocalizationService,
  ) {}

  async findById(id: string, lang: Language) {
    try {
      const isObjectId = isObjectIdOrHexString(id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid game data id!');
      }

      //Get data from redis if exist
      const getDataFromRedis = await this.redisService.get(
        `gameData:${id}:lang:${lang}`,
      );

      if (getDataFromRedis) {
        // console.log('From redis');
        const data: GameDataDocType = JSON.parse(getDataFromRedis);

        return {
          data,
        };
      }

      const findDoc = await this.gameDataRepo.findById(id);

      const data: GameDataDocType = {
        id: findDoc.id,
        systemType: findDoc.systemType,
        assetRefId: findDoc.assetRefId,
        quantity: findDoc.quantity,
        isConsumable: findDoc.isConsumable,
        isTradable: findDoc.isTradable,
        expiresAt: findDoc.expiresAt,
        isActive: findDoc.isActive,
        createdAt: findDoc.createdAt,
        updatedAt: findDoc.updatedAt,
      };

      if (findDoc.currencyType !== undefined) {
        data.currencyType = findDoc.currencyType;
      }

      //Store data in redis for 4 hr
      await this.redisService.set(`gameData:${id}:lang:${lang}`, data);

      return { data };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async getRewardAndItem(
    reward_id: string,
    lang: Language,
  ): Promise<GetRewardItemResType> {
    try {
      const findGameData = await this.findById(reward_id, lang);

      const findAssetData = await this.assetDataService.findById(
        String(findGameData.data.assetRefId),
        lang,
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

  async getRewardAndItemFullDoc(
    reward_id: string,
  ): Promise<GetRewardItemFullDocType> {
    try {
      const findGameData = await this.gameDataRepo.findById(reward_id);

      const findAssetData = await this.assetDataService.findByIdFullDoc(
        String(findGameData.assetRefId),
      );

      return {
        gameData: findGameData,
        assetData: findAssetData,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
