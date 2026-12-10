import {
  BadRequestException,
  ConflictException,
  forwardRef,
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { GameSettingRepository } from './repositories/game-setting.repository';
import { CreateGameSettingDto } from './dto/create-game-setting.dto';
import { UpdateGameSettingDto } from './dto/update-game-setting.dto';
import {
  DefaultGameSetting,
  GameSetting,
  HudLayout,
  Language,
} from './schemas/game-setting.schema';
import { UserService } from '../user/user.service';
import { GameSettDocType } from './types/gameSetting.type';
import { RedisService } from '../redis/redis.service';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { removeUndefined } from '@/utils/helperFunctions';
import {
  getContextLang,
  parseLanguage,
  requestContext,
  setContextLang,
} from '@/common/request-context/request-context';
import { LocalizationService } from '../localization/localization.service';

@Injectable()
export class GameSettingService {
  constructor(
    private readonly gameSettingRepo: GameSettingRepository,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
    private readonly localService: LocalizationService,
  ) {}

  /** Normalizes a Mongoose settings document for Redis storage. */
  private toCacheDoc(doc: any) {
    if (!doc) return doc;
    if (typeof doc.toObject === 'function') {
      return doc.toObject({ depopulate: true });
    }
    return doc;
  }

  /** Updates settings and language caches plus in-request context after writes. */
  private async writeThroughSetting(doc: any) {
    const cacheDoc = this.toCacheDoc(doc);
    const id = String(cacheDoc._id);
    const userId = String(cacheDoc.userId);
    const language =
      cacheDoc?.gameplay?.language ??
      (process.env.DEFAULT_LANGUAGE as Language) ??
      Language.ENGLISH;

    await Promise.all([
      this.redisService.set(`gameSettingData:${id}`, cacheDoc),
      this.redisService.set(`gameSettingData:user:${userId}`, cacheDoc),
      this.redisService.set(`userLang:user:${userId}`, language),
      this.syncSessionLang(userId, language),
    ]);

    setContextLang(userId, language);
  }

  /** Mirrors gameplay language into the live Redis session hash when present. */
  private async syncSessionLang(userId: string, language: Language) {
    const sessionKey = `sessions:${userId}`;
    if (await this.redisService.exists(sessionKey)) {
      await this.redisService.hset(sessionKey, { lang: language });
    }
  }

  /** Removes settings and language keys for a user after delete. */
  private async deleteSettingCaches(id: string, userId: string) {
    await Promise.all([
      this.redisService.del(`gameSettingData:${id}`),
      this.redisService.del(`gameSettingData:user:${userId}`),
      this.redisService.del(`userLang:user:${userId}`),
    ]);
  }

  /** Loads settings by document id with Redis cache. */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<GameSetting> }> {
    try {
      if (!projection) {
        //Get data from redis if exist
        const getDataFromRedis = await this.redisService.get(
          `gameSettingData:${id}`,
        );

        if (getDataFromRedis) {
          const data: MongoEntity<GameSetting> = JSON.parse(getDataFromRedis);

          return { data };
        }
      }

      const findSetting = await this.gameSettingRepo.findById(id, projection);

      if (!projection) {
        //Store data in redis for 4 hr
        await this.redisService.set(`gameSettingData:${id}`, findSetting);
      }

      return {
        data: findSetting,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Client settings payload keyed by user id (gameplay/controls/graphics/sound/privacy). */
  async findByUserId(
    user_id: string,
    projection?: MongoProjection,
  ): Promise<{ data: Partial<GameSettDocType> }> {
    try {
      if (!projection) {
        //Get data from redis if exist
        const getDataFromRedis = await this.redisService.get(
          `gameSettingData:user:${user_id}`,
        );

        if (getDataFromRedis) {
          const cached = JSON.parse(getDataFromRedis) as GameSettDocType & {
            _id: string;
          };

          return {
            data: {
              id: String(cached._id),
              gameplay: cached.gameplay,
              controls: cached.controls,
              graphics: cached.graphics,
              sound: cached.sound,
              privacy: cached.privacy,
              hudLayout: cached.hudLayout ?? null,
            },
          };
        }
      }

      const findSetting = await this.gameSettingRepo.findByUserId(
        user_id,
        projection,
      );

      if (!projection) {
        //Store data in redis for 4 hr
        await Promise.all([
          this.redisService.set(`gameSettingData:user:${user_id}`, findSetting),
          this.redisService.set(
            `gameSettingData:${findSetting._id}`,
            findSetting,
          ),
        ]);
      }

      let data: Partial<GameSettDocType> = {
        id: String(findSetting._id),
        gameplay: findSetting.gameplay,
        controls: findSetting.controls,
        graphics: findSetting.graphics,
        sound: findSetting.sound,
        privacy: findSetting.privacy,
        hudLayout: findSetting.hudLayout ?? null,
      };

      data = removeUndefined<Partial<GameSettDocType>>(data);

      return {
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Resolves UI language from request context, Redis, or Mongo (with session backfill). */
  async getUserLang(user_id?: string): Promise<Language> {
    try {
      if (!user_id) {
        return Language.ENGLISH;
      }

      const fromContext = getContextLang(user_id);
      if (fromContext) {
        return fromContext;
      }

      const store = requestContext.getStore();
      const canBackfillSession = store?.userId === user_id;

      //Get data from redis if exist
      const getDataFromRedis = await this.redisService.get(
        `userLang:user:${user_id}`,
      );

      if (getDataFromRedis) {
        const data = parseLanguage(JSON.parse(getDataFromRedis));
        if (data) {
          setContextLang(user_id, data);
          if (canBackfillSession) {
            void this.redisService
              .hset(`sessions:${user_id}`, { lang: data })
              .catch((error) => console.log(error));
          }
          return data;
        }
      }

      const findLang = await this.gameSettingRepo.getUserLang(user_id);
      const language = findLang ?? Language.ENGLISH;

      await this.redisService.set(`userLang:user:${user_id}`, language);
      setContextLang(user_id, language);
      if (canBackfillSession) {
        void this.redisService
          .hset(`sessions:${user_id}`, { lang: language })
          .catch((error) => console.log(error));
      }

      return language;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Batch language lookup with env default for users without settings. */
  async getUsersLang(userIds: string[]): Promise<Map<string, Language>> {
    const defaultLanguage =
      (process.env.DEFAULT_LANGUAGE as Language) ?? Language.ENGLISH;
    const storedLanguages = await this.gameSettingRepo.getUsersLang(userIds);

    return new Map(
      userIds.map((userId) => [
        userId,
        storedLanguages.get(userId) ?? defaultLanguage,
      ]),
    );
  }

  /** Creates default game settings for a new user (one document per user). */
  async create(id: string, createGameSettingDto: CreateGameSettingDto) {
    try {
      try {
        const findSetting = await this.gameSettingRepo.findByUserId(id);

        if (findSetting) {
          throw new BadRequestException(
            'User already have Game settings document!',
          );
        }
      } catch (error) {
        if (!(error instanceof NotFoundException)) {
          throw error;
        }
      }

      try {
        const created = await this.gameSettingRepo.create(
          id,
          createGameSettingDto,
        );
        await this.writeThroughSetting(created);

        const userLang = await this.getUserLang(id);

        return {
          message: this.localService.translateByI18(
            'common.GameSettingCreatedSuccessfully',
            userLang,
          ),
        };
      } catch (error) {
        // Unique userId race: another request won the insert.
        if (error instanceof ConflictException) {
          const existing = await this.gameSettingRepo.findByUserId(id);
          await this.writeThroughSetting(existing);
          const userLang = await this.getUserLang(id);
          return {
            message: this.localService.translateByI18(
              'common.GameSettingCreatedSuccessfully',
              userLang,
            ),
          };
        }
        throw error;
      }
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /**
   * BF44 SET-06: stores the Captain's whole HUD layout unless the stored copy
   * is newer (Settings › HUD Layout › Editor rule 10: the newest copy wins).
   * One conditional write, so two phones saving at once keep the newer copy.
   * Returns whether this copy was stored.
   */
  async setHudLayout(
    id: string,
    userId: string,
    layout: HudLayout,
  ): Promise<boolean> {
    const updated = await this.gameSettingRepo.setHudLayoutIfNewer(
      id,
      userId,
      layout,
    );
    if (!updated) return false;
    await this.writeThroughSetting(updated);
    return true;
  }

  /** Patches settings owned by `userId` and refreshes language-related caches. */
  async updateById(
    id: string,
    userId: string,
    updateGameSettingDto: UpdateGameSettingDto,
  ) {
    try {
      const updated = await this.gameSettingRepo.update(
        id,
        userId,
        updateGameSettingDto,
      );

      if (!updated) {
        throw new NotFoundException('Game setting do not found!');
      }

      // Write-through: keep canonical setting + language caches warm
      await this.writeThroughSetting(updated);

      const userLang = await this.getUserLang(userId);

      return {
        status: true,
        message: this.localService.translateByI18(
          'common.GameSettingUpdatedSuccessfully',
          userLang,
        ),
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Deletes settings by Mongo id and clears caches. */
  async deleteById(id: string) {
    try {
      const deleted = await this.gameSettingRepo.delete(id);

      if (!deleted) {
        throw new InternalServerErrorException(
          'Error occurs while deleting game settings!',
        );
      }

      await this.deleteSettingCaches(
        String(deleted._id),
        String(deleted.userId),
      );

      const userLang = deleted.gameplay?.language ?? Language.ENGLISH;

      return {
        message: this.localService.translateByI18(
          'common.GameSettingDeletedSuccessfully',
          userLang,
        ),
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Removes settings during account deletion. */
  async deleteByUserId(user_id: string) {
    try {
      let settingId: string | undefined;
      try {
        const existing = await this.gameSettingRepo.findByUserId(user_id, {
          _id: 1,
        });
        settingId = String(existing._id);
      } catch (error) {
        if (!(error instanceof NotFoundException)) {
          throw error;
        }
      }

      await this.gameSettingRepo.deleteByUserId(user_id);

      if (settingId) {
        await this.deleteSettingCaches(settingId, user_id);
      } else {
        await Promise.all([
          this.redisService.del(`gameSettingData:user:${user_id}`),
          this.redisService.del(`userLang:user:${user_id}`),
        ]);
      }

      return { status: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Backfills default settings for every existing user (idempotent per user). */
  async seedSettings() {
    try {
      const findUsers = await this.userService.findAll({ _id: 1 });

      if (!findUsers) {
        return { ok: true };
      }

      await Promise.all(
        findUsers.map(async (usr) => {
          try {
            await this.create(String(usr._id), DefaultGameSetting);
          } catch (error) {
            if (!(
              error instanceof BadRequestException ||
              error instanceof NotFoundException
            )) {
              throw error;
            }
          }
        }),
      );

      return { ok: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** SET-14 data export hook (Legal Rule 2): this Captain's rows. */
  exportRows(userId: string): Promise<unknown[]> {
    return this.gameSettingRepo.findForExport(userId);
  }
}
