import {
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CreateRecentPlayerDto,
  UpdateRecentPlayerDto,
} from './dto/create-recent-player.dto';
import { RecentPlayerRepository } from './repositories/recent-player.repository';
import { UserService } from '../user/user.service';
import { FriendReqService } from '../friend-req/friend-req.service';
import { RecentPlayerResType } from './types/recent-player.types';
import {
  RecentActivityType,
  RecentPlayer,
} from './schemas/recent-player.schema';
import { PlayerInventoryService } from '../player-inventory/player-inventory.service';
import { RedisService } from '../redis/redis.service';
import { LocalizationService } from '../localization/localization.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { MongoEntity, MongoProjection } from '@/types/common.type';

@Injectable()
export class RecentPlayerService {
  constructor(
    private readonly recentPlayerRepo: RecentPlayerRepository,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    @Inject(forwardRef(() => FriendReqService))
    private readonly friendReqService: FriendReqService,
    @Inject(forwardRef(() => PlayerInventoryService))
    private readonly playerInvService: PlayerInventoryService,
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
    @Inject(forwardRef(() => LocalizationService))
    private readonly localService: LocalizationService,
    @Inject(forwardRef(() => GameSettingService))
    private readonly gameSettingService: GameSettingService,
  ) {}

  async getCurrRecentPlayers(
    user_id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<RecentPlayer>[]> {
    try {
      let data: MongoEntity<RecentPlayer>[] = [];

      //Get data from redis if exist
      const getDataFromRedis = await this.redisService.get(
        `recentPlayersData:user:${user_id}`,
      );

      if (getDataFromRedis && !projection) {
        data = JSON.parse(getDataFromRedis);
      } else {
        const fetchPlayers = await this.recentPlayerRepo.findAllRecentPlayers(
          user_id,
          projection,
        );

        if (!fetchPlayers || fetchPlayers.length < 1) {
          data = [];
        }

        data = fetchPlayers;

        if (!projection) {
          //Store data in redis for 4 hr
          await this.redisService.set(
            `recentPlayersData:user:${user_id}`,
            data,
          );
        }
      }

      return data;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  //Projection is remains here
  async findAllRecentPlayers(
    user_id: string,
  ): Promise<{ data: RecentPlayerResType[] }> {
    try {
      let findPlayers = await this.getCurrRecentPlayers(user_id);

      const userLang = await this.gameSettingService.getUserLang(user_id);

      if (!findPlayers || findPlayers.length < 1) {
        return {
          data: [],
        };
      }

      const data: RecentPlayerResType[] = await Promise.all(
        findPlayers.map(async (pl) => {
          let recentPlayerId: string = '';

          if (String(pl.userId) === user_id) {
            recentPlayerId = String(pl.recentPlayerId);
          } else {
            recentPlayerId = String(pl.userId);
          }

          const data = await this.userService.getUserWithEqpInventory(
            String(recentPlayerId),
            userLang,
          );

          console.log('PlayerData: ', data);

          return data;
        }),
      );

      return { data };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<RecentPlayer>> {
    try {
      if (!projection) {
        //Get data from redis if exist
        const getDataFromRedis = await this.redisService.get(
          `recentPlayerData:${id}`,
        );

        if (getDataFromRedis) {
          // console.log('From redis');
          const data: MongoEntity<RecentPlayer> = JSON.parse(getDataFromRedis);

          return data;
        }
      }

      const findPlayer = await this.recentPlayerRepo.findById(id, projection);

      if (!projection) {
        //Store data in redis for 4 hr
        await this.redisService.set(`recentPlayerData:${id}`, findPlayer);
      }

      return findPlayer;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      // console.log('UpdateId: ', id);
      const findDoc = await this.findById(id, {
        _id: 1,
        userId: 1,
        recentPlayerId: 1,
      });

      await this.recentPlayerRepo.delete(String(findDoc._id));

      //Remove data from redis
      await this.redisService.del(`recentPlayerData:${id}`);
      await this.redisService.del(`recentPlayersData:user:${findDoc.userId}`);
      await this.redisService.del(
        `recentPlayersData:user:${findDoc.recentPlayerId}`,
      );

      return {
        message: 'Recent player deleted successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteByUserId(user_id: string) {
    try {
      const findDocs = await this.recentPlayerRepo.findAllRecentPlayers(
        user_id,
        { _id: 1 },
      );

      if (!findDocs || findDocs.length < 1) {
        return { status: true };
      }

      await Promise.all(
        findDocs.map(async (ply) => {
          await this.deleteById(String(ply._id));
        }),
      );

      return { status: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(userId: string, createRecentPlayerDto: CreateRecentPlayerDto) {
    try {
      const MAX_RECENT_PLAYERS_ALLOWED: number = 50;

      if (userId === createRecentPlayerDto.recentPlayerId) {
        console.log('Player itself');
        return;
      }

      // check if recent player is friend or not
      const getUserFriends =
        await this.friendReqService.getAllFriendIds(userId);

      if (getUserFriends.includes(createRecentPlayerDto.recentPlayerId)) {
        console.log('Recent Player is friend');
        return;
      }

      const currRecentPlayers = await this.getCurrRecentPlayers(userId, {
        recentPlayerId: 1,
        userId: 1,
      });

      const isExit = currRecentPlayers.filter(
        (pl) =>
          String(pl.recentPlayerId) === createRecentPlayerDto.recentPlayerId ||
          String(pl.userId) === createRecentPlayerDto.recentPlayerId,
      );

      // console.log('isExit: ', isExit);

      if (isExit && isExit.length > 0) {
        console.log('Recent Player already exist');
        return;
      }

      if (currRecentPlayers.length === MAX_RECENT_PLAYERS_ALLOWED) {
        const lastDoc = currRecentPlayers[currRecentPlayers.length - 1];

        let lastPlayerId: string = '';

        if (String(lastDoc.recentPlayerId) === userId) {
          lastPlayerId = String(lastDoc.userId);
        } else {
          lastPlayerId = String(lastDoc.recentPlayerId);
        }

        const lastPlayerRecPlys = await this.getCurrRecentPlayers(
          lastPlayerId,
          { _id: 1 },
        );

        if (lastPlayerRecPlys.length === MAX_RECENT_PLAYERS_ALLOWED) {
          await this.deleteById(String(lastDoc._id));
        }
      }

      await this.recentPlayerRepo.create({
        ...createRecentPlayerDto,
        userId,
      });

      //remove data from redis
      await this.redisService.del(`recentPlayersData:user:${userId}`);
      await this.redisService.del(
        `recentPlayersData:user:${createRecentPlayerDto.recentPlayerId}`,
      );

      return {
        status: true,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByRecentPlayerId(
    user_id: string,
    recent_player_id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<RecentPlayer> | undefined> {
    try {
      const findPlayer = await this.recentPlayerRepo.findByRecentPlayerId(
        user_id,
        recent_player_id,
        projection,
      );

      return findPlayer;
    } catch (error) {
      console.log(error);
      if (!(error instanceof NotFoundException)) {
        throw error;
      }
      return;
    }
  }

  async update(id: string, updateRecentPlayerDto: UpdateRecentPlayerDto) {
    try {
      const findDoc = await this.findById(id, { userId: 1, recentPlayerId: 1 });

      await this.recentPlayerRepo.update(id, updateRecentPlayerDto);

      //Remove data from redis
      await this.redisService.del(`recentPlayerData:${id}`);
      await this.redisService.del(`recentPlayersData:user:${findDoc.userId}`);
      await this.redisService.del(
        `recentPlayersData:user:${findDoc.recentPlayerId}`,
      );

      return {
        message: 'Recent player updated successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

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
