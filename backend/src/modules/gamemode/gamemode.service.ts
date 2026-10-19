import {
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { GameModeRepository } from './repository/gamemode.repository';
import {
  GameModeFindAllResType,
  GameModeResDoc,
} from './types/gamemode.type';
import { GameSettingService } from '../game-setting/game-setting.service';
import { RedisService } from '../redis/redis.service';
import { LocalizationService } from '../localization/localization.service';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { GameMode } from './schemas/gameMode.schema';
import { removeUndefined } from '@/utils/helperFunctions';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { Types } from 'mongoose';
import {
  GameModeCode,
  gameModeCodeForIdentity,
  legacyIdentitiesForCode,
} from './types/game-mode-code';

const IDENTITY_MAP_KEY = 'gameModeData:identityMap';
const DEFAULT_SESSION_TIME_MINUTES = 2;

type IdentityMaps = {
  identityToId: Record<string, string>;
  idToIdentity: Record<string, string>;
};

@Injectable()
export class GamemodeService implements OnModuleInit {
  private readonly logger = new Logger(GamemodeService.name);

  constructor(
    private readonly gameModeRepo: GameModeRepository,
    private readonly gamesettService: GameSettingService,
    private readonly redisService: RedisService,
    private readonly localService: LocalizationService,
  ) {}

  /** Warms gamemode list and identity-map caches at startup (fail-fast on error). */
  async onModuleInit() {
    try {
      await Promise.all([
        this.findAll(false, undefined, Language.ENGLISH),
        this.findAll(false, undefined, Language.ARABIC),
        this.getIdentityMaps(),
      ]);
    } catch (error) {
      this.logger.error(`onModuleInit failed: ${error}`);
      process.exit(1);
    }
  }

  /** Loads or builds Redis-backed maps between mode identity strings and Mongo ids. */
  private async getIdentityMaps(): Promise<IdentityMaps> {
    const cached = await this.redisService.get(IDENTITY_MAP_KEY);
    if (cached) {
      return JSON.parse(cached);
    }

    // Include inactive/deleted so historical mode ids still resolve.
    const all = await this.gameModeRepo.findAll(true, {
      identity: 1,
    });

    const maps: IdentityMaps = { identityToId: {}, idToIdentity: {} };
    for (const mode of all.data ?? []) {
      if (!mode?.identity) continue;
      const id = String(mode._id);
      maps.identityToId[mode.identity] = id;
      maps.idToIdentity[id] = mode.identity;
    }

    await this.redisService.set(IDENTITY_MAP_KEY, maps);
    return maps;
  }

  /** Updates identity maps when a mode id/identity pair is discovered. */
  private async rememberIdentity(id: string, identity?: string) {
    if (!id || !identity) return;
    const maps = await this.getIdentityMaps();
    if (
      maps.identityToId[identity] === id &&
      maps.idToIdentity[id] === identity
    ) {
      return;
    }

    maps.identityToId[identity] = id;
    maps.idToIdentity[id] = identity;
    await this.redisService.set(IDENTITY_MAP_KEY, maps);
  }

  /** Resolves stable mode identity (e.g. `ranked`) from a Mongo id. */
  async getIdentityById(id: string): Promise<string | undefined> {
    const maps = await this.getIdentityMaps();
    const cached = maps.idToIdentity[id];
    if (cached) return cached;

    const found = await this.findById(id, true, { identity: 1 });
    await this.rememberIdentity(id, found.data.identity);
    return found.data.identity;
  }

  /** Maps mode identity strings to Mongo ids for matchmaking and analytics. */
  async getIdsByIdentities(
    identities: string[],
  ): Promise<Map<string, string>> {
    const maps = await this.getIdentityMaps();
    const result = new Map<string, string>();

    for (const identity of identities) {
      let id = maps.identityToId[identity];
      if (!id) {
        const mode = await this.gameModeRepo.findByIdentity(identity, true, {
          _id: 1,
          identity: 1,
        });
        id = String(mode._id);
        await this.rememberIdentity(id, mode.identity);
      }
      result.set(identity, id);
    }

    return result;
  }

  /** Exposes the cached id → identity map for bulk lookups. */
  async getIdToIdentityMap(): Promise<Map<string, string>> {
    const maps = await this.getIdentityMaps();
    return new Map(Object.entries(maps.idToIdentity));
  }

  /** Loads one game mode document with optional Redis cache. */
  async findById(
    id: string,
    all: boolean = false,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<GameMode> }> {
    try {
      if (!projection && id && Types.ObjectId.isValid(id)) {
        const getDataFromRedis = await this.redisService.get(
          `gameModeData:${id}`,
        );

        if (getDataFromRedis) {
          const data: MongoEntity<GameMode> = JSON.parse(getDataFromRedis);
          return { data };
        }
      }

      const findGameMode = await this.gameModeRepo.findById(
        id,
        all,
        projection,
      );

      if (!projection) {
        await this.redisService.set(`gameModeData:${id}`, findGameMode);
      }

      return {
        data: findGameMode,
      };
    } catch (error) {
      this.logger.error(`findById failed id=${id}: ${error}`);
      throw error;
    }
  }

  /** Finds a mode by stable identity, preferring cached id shortcuts. */
  async findByIdentity(
    identity: string,
    all: boolean = false,
    projection?: MongoProjection,
  ): Promise<MongoEntity<GameMode>> {
    try {
      const maps = await this.getIdentityMaps();
      const cachedId = maps.identityToId[identity];

      if (cachedId) {
        const projectionKeys = projection ? Object.keys(projection) : [];
        const idOnly =
          projectionKeys.length > 0 &&
          projectionKeys.every((key) => key === '_id' || key === 'identity');

        if (idOnly) {
          return {
            _id: cachedId,
            identity,
          } as unknown as MongoEntity<GameMode>;
        }

        return (await this.findById(cachedId, all, projection)).data;
      }

      const findGameMode = await this.gameModeRepo.findByIdentity(
        identity,
        all,
        projection,
      );

      await this.rememberIdentity(
        String(findGameMode._id),
        findGameMode.identity,
      );
      return findGameMode;
    } catch (error) {
      this.logger.error(`findByIdentity failed identity=${identity}: ${error}`);
      throw error;
    }
  }

  /**
   * Finds a mode by canonical code. Falls back to the legacy identity for
   * documents the code migration has not reached yet.
   */
  async findByCode(
    code: GameModeCode,
    all: boolean = false,
    projection?: MongoProjection,
  ): Promise<MongoEntity<GameMode>> {
    const byCode = await this.gameModeRepo.findOneByCode(code, all, projection);
    if (byCode) return byCode;

    const [legacyIdentity] = legacyIdentitiesForCode(code);
    if (!legacyIdentity) {
      throw new NotFoundException('Game mode not found!');
    }
    return this.findByIdentity(legacyIdentity, all, projection);
  }

  /**
   * Localized full list of game modes for the client lobby.
   * Client path uses active-only (`all=false`) and caches the whole list per lang.
   */
  async findAll(
    all: boolean = false,
    user_id?: string,
    lang: Language = Language.ENGLISH,
    projection?: MongoProjection,
  ): Promise<GameModeFindAllResType> {
    try {
      const userLang = user_id
        ? await this.gamesettService.getUserLang(user_id)
        : lang;

      // Client list is active-only; cache that full response per language.
      if (!projection && !all) {
        const getDataFromRedis = await this.redisService.get(
          `gameModeData:all:lang:${userLang}`,
        );

        if (getDataFromRedis) {
          const cached: GameModeFindAllResType = JSON.parse(getDataFromRedis);
          return {
            ...cached,
            data: cached.data.map((row) => ({
              ...row,
              code: row.code ?? gameModeCodeForIdentity(row.identity),
              sessionTime: row.sessionTime ?? DEFAULT_SESSION_TIME_MINUTES,
            })),
          };
        }
      }

      const findGameModes = await this.gameModeRepo.findAll(all, projection);

      if (!findGameModes || findGameModes.total <= 0) {
        return {
          data: [],
          total: 0,
        };
      }

      const data: Partial<GameModeResDoc>[] = findGameModes.data.map((md) => {
        const response: Partial<GameModeResDoc> = {
          id: String(md._id),
          name: this.localService.translate(md.name, userLang),
          identity: md.identity,
          code: md.code ?? gameModeCodeForIdentity(md.identity),
          purpose: this.localService.translate(md.purpose, userLang),
          map: md.map,
          players: md.players,
          sessionTime: md.sessionTime ?? DEFAULT_SESSION_TIME_MINUTES,
        };

        return removeUndefined<Partial<GameModeResDoc>>(response);
      });

      const result: GameModeFindAllResType = {
        data,
        total: findGameModes.total,
      };

      if (!projection && !all) {
        await this.redisService.set(
          `gameModeData:all:lang:${userLang}`,
          result,
        );
      }

      return result;
    } catch (error) {
      this.logger.error(`findAll failed: ${error}`);
      throw error;
    }
  }
}
