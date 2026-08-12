import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
} from '@nestjs/common';
import { StoreRepository } from './repositories/store.repository';
import { RedisService } from '../redis/redis.service';
import { GameDataService } from '../gameData/gameData.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { StoreListItemType } from './types/store.type';
import { GameSettingService } from '../game-setting/game-setting.service';
import { AssetType } from '../assetData/schemas/assetData.schema';

@Injectable()
export class StoreService {
  constructor(
    private readonly storeRepo: StoreRepository,
    private readonly gameDataService: GameDataService,
    private readonly gameSettingService: GameSettingService,
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
  ) {}

  private async resolveLang(userId?: string): Promise<Language> {
    if (!userId) return Language.ENGLISH;
    return this.gameSettingService.getUserLang(userId);
  }

  async getStoreList(
    userId: string,
    assetType: AssetType,
  ): Promise<{ data: StoreListItemType[] }> {
    try {
      const lang = await this.resolveLang(userId);

      const cached = await this.redisService.get(
        `store:list:${assetType}:${lang}`,
      );

      if (cached) {
        return { data: JSON.parse(cached) };
      }

      const docs = await this.storeRepo.findActive(assetType, lang);

      await this.redisService.set(`store:list:${assetType}:${lang}`, docs);

      return { data: docs };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
