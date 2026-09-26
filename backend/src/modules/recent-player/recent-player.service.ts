import {
  ConflictException,
  forwardRef,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { CreateRecentPlayerDto } from './dto/create-recent-player.dto';
import { RecentPlayerRepository } from './repositories/recent-player.repository';
import { UserService } from '../user/user.service';
import { FriendReqService } from '../friend-req/friend-req.service';
import { RecentPlayerResType } from './types/recent-player.types';
import {
  RecentActivityType,
  RecentPlayer,
} from './schemas/recent-player.schema';
import { RedisService } from '../redis/redis.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { LocalizationService } from '../localization/localization.service';

const MAX_RECENT_PLAYERS = 50;

@Injectable()
export class RecentPlayerService {
  private readonly logger = new Logger(RecentPlayerService.name);

  constructor(
    private readonly recentPlayerRepo: RecentPlayerRepository,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    @Inject(forwardRef(() => FriendReqService))
    private readonly friendReqService: FriendReqService,
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
    @Inject(forwardRef(() => GameSettingService))
    private readonly gameSettingService: GameSettingService,
    private readonly localService: LocalizationService,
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

  /**
   * Add opponent after match; skips friends/self.
   * Max 50 per user: if full, drop oldest (by createdAt) then insert newest.
   */
  async create(userId: string, createRecentPlayerDto: CreateRecentPlayerDto) {
    try {
      if (userId === createRecentPlayerDto.recentPlayerId) {
        return;
      }

      const getUserFriends =
        await this.friendReqService.getAllFriendIds(userId);

      if (getUserFriends.includes(createRecentPlayerDto.recentPlayerId)) {
        return;
      }

      // Mongo existence (both directions) — avoid stale Redis false-negatives.
      const alreadyLinked = await this.findByRecentPlayerId(
        userId,
        createRecentPlayerDto.recentPlayerId,
        { _id: 1 },
      );
      if (alreadyLinked) {
        return;
      }

      // Newest first; last entry is oldest LRU victim.
      const currRecentPlayers =
        await this.recentPlayerRepo.findAllRecentPlayers(userId, false, {
          _id: 1,
          userId: 1,
          recentPlayerId: 1,
        });

      if (currRecentPlayers.length >= MAX_RECENT_PLAYERS) {
        const oldest = currRecentPlayers[currRecentPlayers.length - 1];
        await this.deleteById(String(oldest._id));
      }

      try {
        await this.recentPlayerRepo.create({
          ...createRecentPlayerDto,
          userId,
        });
      } catch (error) {
        // Unique (userId, recentPlayerId) race: another request won.
        if (error instanceof ConflictException) {
          return { status: true };
        }
        throw error;
      }

      await Promise.all([
        this.redisService.del(`recentPlayersData:user:${userId}`),
        this.redisService.del(
          `recentPlayersData:user:${createRecentPlayerDto.recentPlayerId}`,
        ),
      ]);

      return { status: true };
    } catch (error) {
      this.logger.error(
        `create failed userId=${userId} recentPlayerId=${createRecentPlayerDto.recentPlayerId}: ${error}`,
      );
      throw error;
    }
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
