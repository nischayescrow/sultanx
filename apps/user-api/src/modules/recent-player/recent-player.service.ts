import {
  forwardRef,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { CreateRecentPlayerDto } from './dto/create-recent-player.dto';
import { RecentPlayerRepository } from './repositories/recent-player.repository';
import { UserService } from '../user/user.service';
import { RecentPlayerResType } from './types/recent-player.types';
import {
  RecentActivityType,
  RecentPlayer,
} from './schemas/recent-player.schema';
import { RedisService } from '../redis/redis.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { LocalizationService } from '../localization/localization.service';
import { BotLookupService } from '../bot/bot-lookup.service';

const MAX_RECENT_PLAYERS = 50;

@Injectable()
export class RecentPlayerService {
  private readonly logger = new Logger(RecentPlayerService.name);

  constructor(
    private readonly recentPlayerRepo: RecentPlayerRepository,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
    @Inject(forwardRef(() => GameSettingService))
    private readonly gameSettingService: GameSettingService,
    private readonly localService: LocalizationService,
    private readonly bots: BotLookupService,
  ) {}

  /** Raw recent-player docs for a user with Redis cache on full reads. */
  async getCurrRecentPlayers(
    user_id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<RecentPlayer>[]> {
    try {
      if (!projection) {
        const getDataFromRedis = await this.redisService.get(
          `recentPlayersData:user:${user_id}`,
        );

        if (getDataFromRedis) {
          return JSON.parse(getDataFromRedis);
        }
      }

      const fetchPlayers = await this.recentPlayerRepo.findAllRecentPlayers(
        user_id,
        false,
        projection,
      );

      const data = fetchPlayers ?? [];

      if (!projection) {
        await this.redisService.set(`recentPlayersData:user:${user_id}`, data);
      }

      return data;
    } catch (error) {
      this.logger.error(
        `getCurrRecentPlayers failed userId=${user_id}: ${error}`,
      );
      throw error;
    }
  }

  /** Hydrate recent entries with localized user + inventory display data. */
  async findAllRecentPlayers(
    user_id: string,
  ): Promise<{ data: RecentPlayerResType[] }> {
    try {
      const findPlayers = await this.getCurrRecentPlayers(user_id);

      if (!findPlayers || findPlayers.length < 1) {
        return { data: [] };
      }

      const userLang = await this.gameSettingService.getUserLang(user_id);
      const recentPlayerIds = findPlayers.map((pl) =>
        String(pl.userId) === user_id
          ? String(pl.recentPlayerId)
          : String(pl.userId),
      );

      const data = await this.userService.getUsersWithEqpInventory(
        recentPlayerIds,
        userLang,
      );

      return { data };
    } catch (error) {
      this.logger.error(
        `findAllRecentPlayers failed userId=${user_id}: ${error}`,
      );
      throw error;
    }
  }

  /** Single recent-player link by id with optional Redis cache. */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<RecentPlayer>> {
    try {
      if (!projection) {
        const getDataFromRedis = await this.redisService.get(
          `recentPlayerData:${id}`,
        );

        if (getDataFromRedis) {
          return JSON.parse(getDataFromRedis);
        }
      }

      const findPlayer = await this.recentPlayerRepo.findById(id, projection);

      if (!projection) {
        await this.redisService.set(`recentPlayerData:${id}`, findPlayer);
      }

      return findPlayer;
    } catch (error) {
      this.logger.error(`findById failed id=${id}: ${error}`);
      throw error;
    }
  }

  /** Remove one recent-player edge and bust list caches for both users. */
  async deleteById(id: string) {
    try {
      const findDoc = await this.findById(id, {
        _id: 1,
        userId: 1,
        recentPlayerId: 1,
      });

      await Promise.all([
        this.recentPlayerRepo.delete(String(findDoc._id)),
        this.redisService.del(`recentPlayerData:${id}`),
        this.redisService.del(`recentPlayersData:user:${findDoc.userId}`),
        this.redisService.del(
          `recentPlayersData:user:${findDoc.recentPlayerId}`,
        ),
      ]);

      const userLang = await this.gameSettingService.getUserLang(
        String(findDoc.userId),
      );

      return {
        message: this.localService.translateByI18(
          'common.RecentPlayerDeletedSuccessfully',
          userLang,
        ),
      };
    } catch (error) {
      this.logger.error(`deleteById failed id=${id}: ${error}`);
      throw error;
    }
  }

  /** Delete all recent-player records touching the user (bulk). */
  async deleteByUserId(user_id: string) {
    try {
      const existing = await this.recentPlayerRepo.findAllRecentPlayers(
        user_id,
        true,
        { _id: 1, userId: 1, recentPlayerId: 1 },
      );

      await this.recentPlayerRepo.deleteAllForUser(user_id);

      const counterpartKeys = new Set<string>([
        `recentPlayersData:user:${user_id}`,
      ]);
      const docKeys: string[] = [];

      for (const doc of existing) {
        docKeys.push(`recentPlayerData:${String(doc._id)}`);
        counterpartKeys.add(`recentPlayersData:user:${String(doc.userId)}`);
        counterpartKeys.add(
          `recentPlayersData:user:${String(doc.recentPlayerId)}`,
        );
      }

      await Promise.all([
        ...docKeys.map((key) => this.redisService.del(key)),
        ...[...counterpartKeys].map((key) => this.redisService.del(key)),
      ]);

      return { status: true };
    } catch (error) {
      this.logger.error(`deleteByUserId failed userId=${user_id}: ${error}`);
      throw error;
    }
  }

  /** Legacy entry point (dev seed): records one encounter between the two players. */
  async create(userId: string, createRecentPlayerDto: CreateRecentPlayerDto) {
    await this.recordEncounter(
      userId,
      createRecentPlayerDto.recentPlayerId,
      null,
      createRecentPlayerDto.metaData,
    );
    return { status: true };
  }

  /**
   * Two players shared a match (Friend System R16–R20, M10): each gets the
   * other at the top of their own list with the mode and time; each list
   * keeps its newest 50. Friends stay on the list (SOC-09f shows 'Friends');
   * neither player is told (R20).
   * Bots are never encounters (Game Modes #39: no Add friend, no Mini-Card on a
   * bot; Recent Players' only action is Add Friend, Friend System #19). The one
   * place this rule lives: every writer (match settle, custom rooms, the legacy
   * settle) comes through here (BF37).
   */
  async recordEncounter(
    userId: string,
    otherId: string,
    gameModeId: string | null,
    metaData?: Record<string, unknown>,
  ): Promise<void> {
    if (!userId || !otherId || userId === otherId) return;
    try {
      if ((await this.bots.botUserIds([userId, otherId])).size > 0) return;
      const now = new Date();
      await Promise.all([
        this.recentPlayerRepo.touch(userId, otherId, gameModeId, now, metaData),
        this.recentPlayerRepo.touch(otherId, userId, gameModeId, now, metaData),
      ]);
      await Promise.all([
        this.recentPlayerRepo.trimOwner(userId, MAX_RECENT_PLAYERS),
        this.recentPlayerRepo.trimOwner(otherId, MAX_RECENT_PLAYERS),
      ]);
      await Promise.all([
        this.redisService.del(`recentPlayersData:user:${userId}`),
        this.redisService.del(`recentPlayersData:user:${otherId}`),
      ]);
    } catch (error) {
      this.logger.error(
        `recordEncounter failed userId=${userId} otherId=${otherId}: ${error}`,
      );
      throw error;
    }
  }

  /** The player's own list, last encounter first (max 50), straight from Mongo. */
  async listOwnRows(userId: string): Promise<MongoEntity<RecentPlayer>[]> {
    return this.recentPlayerRepo.findAllRecentPlayers(userId, false, {
      recentPlayerId: 1,
      metAt: 1,
      gameModeId: 1,
      createdAt: 1,
    });
  }

  /** Bidirectional lookup of a recent-player relationship row. */
  async findByRecentPlayerId(
    user_id: string,
    recent_player_id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<RecentPlayer> | undefined> {
    try {
      return await this.recentPlayerRepo.findByRecentPlayerId(
        user_id,
        recent_player_id,
        projection,
      );
    } catch (error) {
      if (error instanceof NotFoundException) {
        return;
      }
      this.logger.error(
        `findByRecentPlayerId failed userId=${user_id} recentPlayerId=${recent_player_id}: ${error}`,
      );
      throw error;
    }
  }

  /** Seed recent list with every other user (local/dev — remove at prod deploy). */
  async seed(user_id: string) {
    const fiftyUsers = await this.userService.findAll({ _id: 1 });

    if (fiftyUsers && fiftyUsers.length > 0) {
      const filteredUsers = fiftyUsers.filter(
        (user) => String(user._id) !== user_id,
      );

      await Promise.all(
        filteredUsers.map(async (usr) => {
          await this.create(user_id, {
            recentPlayerId: String(usr._id),
            recentActivity: RecentActivityType.MATCH,
          });
        }),
      );
    }

    return { ok: true };
  }
}
