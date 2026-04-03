import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CreateRecentPlayerDto } from './dto/create-recent-player.dto';
import { UpdateRecentPlayerDto } from './dto/update-recent-player.dto';
import { RecentPlayerRepository } from './repositories/recent-player.repository';
import { UserService } from '../user/user.service';
import { FriendReqService } from '../friend-req/friend-req.service';
import Redis from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.constant';
import { RecentPlayersDataType } from './types/recent-player.types';

@Injectable()
export class RecentPlayerService {
  constructor(
    private readonly recentPlayerRepo: RecentPlayerRepository,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    @Inject(forwardRef(() => FriendReqService))
    private readonly friendReqService: FriendReqService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
  ) {}

  async findAllRecentPlayers(user_id: string, limit: number, page: number) {
    try {
      //Get data from redis if exist
      const getDataFromRedis = await this.redis.get(
        `recentPlayerData:all:user:${user_id}`,
      );

      if (getDataFromRedis) {
        // console.log('From redis');
        const data = JSON.parse(getDataFromRedis);

        return data;
      }

      const findPlayers = await this.recentPlayerRepo.findAllRecentPlayers(
        user_id,
        limit,
        page,
      );

      if (!findPlayers || !findPlayers.data || findPlayers.data.length <= 0) {
        return {
          total: 0,
          data: [],
        };
      }

      const data = await Promise.all(
        findPlayers.data.map(async (pl) => {
          let recent_player_id: string = '';

          if (String(pl.user_id) === user_id) {
            recent_player_id = String(pl.recent_player_id);
          } else {
            recent_player_id = String(pl.user_id);
          }

          const findUser = await this.userService.findById(
            String(recent_player_id),
            true,
          );

          if (!findUser || !findUser.data) {
            throw new NotFoundException('User do not found!');
          }

          return {
            id: findUser.data.id,
            first_name: findUser.data.first_name,
            last_name: findUser.data.last_name,
            email: findUser.data.email,
            picture: findUser.data.picture,
            avatar_id: findUser.data.avatar_id,
            live_status: findUser.data.live_status,
          };
        }),
      );

      //Store data in redis for 4 hr
      await this.redis.set(
        `recentPlayerData:all:user:${user_id}`,
        JSON.stringify({
          total: findPlayers.total,
          data,
          limit,
          page,
        }),
        'EX',
        4 * 60 * 60,
      );

      return { total: findPlayers.total, data, limit, page };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(user_id: string, createRecentPlayerDto: CreateRecentPlayerDto) {
    try {
      const MAX_RECENT_PLAYERS_ALLOWED: number = 50;

      if (user_id === createRecentPlayerDto.recent_player_id) {
        return {
          status: false,
          message: 'Player itself',
        };
      }

      const findPlayer = await this.userService.findById(
        createRecentPlayerDto.recent_player_id,
      );

      if (!findPlayer) {
        throw new NotFoundException('User do not found!');
      }

      // check if recent player is friend or not
      const getUserFriends = await this.friendReqService.getAllFriend(user_id);

      const isFriend = getUserFriends.data.filter(
        (frn) => frn.friend_id === createRecentPlayerDto.recent_player_id,
      );

      if (isFriend && isFriend.length > 0) {
        return {
          status: false,
          message: 'Recent Player is friend',
        };
      }

      const currRecentPlayers =
        await this.recentPlayerRepo.findAllRecentPlayers(user_id, 50, 1);

      // console.log('currRecentPlayers: ', currRecentPlayers);

      const isExit = currRecentPlayers.data.filter(
        (pl) =>
          String(pl.recent_player_id) ===
            createRecentPlayerDto.recent_player_id ||
          String(pl.user_id) === createRecentPlayerDto.recent_player_id,
      );

      // console.log('isExit: ', isExit);

      if (isExit && isExit.length > 0) {
        return {
          status: false,
          message: 'Recent Player already exist',
        };
      }

      if (
        currRecentPlayers.total === MAX_RECENT_PLAYERS_ALLOWED ||
        currRecentPlayers.data.length === MAX_RECENT_PLAYERS_ALLOWED
      ) {
        const lastPlayer =
          currRecentPlayers.data[currRecentPlayers.data.length - 1];

        await this.recentPlayerRepo.delete(lastPlayer.id);
      }

      await this.recentPlayerRepo.create({ user_id, ...createRecentPlayerDto });

      //Remove data in redis
      await this.redis.del(
        `recentPlayerData:${user_id}:${createRecentPlayerDto.recent_player_id}`,
      );

      await this.redis.del(
        `recentPlayerData:${createRecentPlayerDto.recent_player_id}:${user_id}`,
      );

      await this.redis.del(`recentPlayerData:all:user:${user_id}`);
      await this.redis.del(
        `recentPlayerData:all:user:${createRecentPlayerDto.recent_player_id}`,
      );

      return {
        status: true,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findById(id: string) {
    try {
      //Get data from redis if exist
      const getDataFromRedis = await this.redis.get(`recentPlayerData:${id}`);

      if (getDataFromRedis) {
        // console.log('From redis');
        const data = JSON.parse(getDataFromRedis);

        return { data };
      }

      const findPlayer = await this.recentPlayerRepo.findById(id);

      if (!findPlayer) {
        throw new NotFoundException('User do not found!');
      }

      const data: RecentPlayersDataType = {
        id: findPlayer.id,
        user_id: String(findPlayer.user_id),
        recent_player_id: String(findPlayer.recent_player_id),
        recent_activity: findPlayer.recent_activity,
        meta_data: findPlayer.meta_data,
        createdAt: findPlayer.createdAt,
      };

      //Store data in redis for 4 hr
      await this.redis.set(
        `recentPlayerData:${id}`,
        JSON.stringify(data),
        'EX',
        4 * 60 * 60,
      );

      return { data };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByRecentPlayerId(user_id: string, recent_player_id: string) {
    try {
      //Get data from redis if exist
      const getDataFromRedis = await this.redis.get(
        `recentPlayerData:${user_id}:${recent_player_id}`,
      );

      if (getDataFromRedis) {
        // console.log('From redis');
        const data = JSON.parse(getDataFromRedis);

        return { data };
      }

      const findPlayer = await this.recentPlayerRepo.findByRecentPlayerId(
        user_id,
        recent_player_id,
      );

      if (!findPlayer) {
        return {
          data: null,
        };
      }

      const data: RecentPlayersDataType = {
        id: findPlayer.id,
        user_id: String(findPlayer.user_id),
        recent_player_id: String(findPlayer.recent_player_id),
        recent_activity: findPlayer.recent_activity,
        meta_data: findPlayer.meta_data,
        createdAt: findPlayer.createdAt,
      };

      //Store data in redis for 4 hr
      await this.redis.set(
        `recentPlayerData:${user_id}:${recent_player_id}`,
        JSON.stringify(data),
        'EX',
        4 * 60 * 60,
      );

      return { data };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async update(id: string, updateRecentPlayerDto: UpdateRecentPlayerDto) {
    try {
      const findDoc = await this.recentPlayerRepo.findById(id);

      // console.log('findDoc: ', findDoc);

      if (!findDoc) {
        throw new NotFoundException('User do not found!');
      }

      await this.recentPlayerRepo.update(id, updateRecentPlayerDto);

      //Remove data in redis
      await this.redis.del(`recentPlayerData:${id}`);

      await this.redis.del(
        `recentPlayerData:${findDoc.user_id}:${findDoc.recent_player_id}`,
      );

      await this.redis.del(
        `recentPlayerData:${findDoc.recent_player_id}:${findDoc.user_id}`,
      );

      await this.redis.del(`recentPlayerData:all:user:${findDoc.user_id}`);
      await this.redis.del(
        `recentPlayerData:all:user:${findDoc.recent_player_id}`,
      );

      return {
        message: 'Recent player updated successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      // console.log('UpdateId: ', id);
      const findDoc = await this.findById(id);

      await this.recentPlayerRepo.delete(findDoc.data.id);

      //Remove data in redis
      await this.redis.del(`recentPlayerData:${id}`);

      await this.redis.del(
        `recentPlayerData:${findDoc.data.user_id}:${findDoc.data.recent_player_id}`,
      );

      await this.redis.del(
        `recentPlayerData:${findDoc.data.recent_player_id}:${findDoc.data.user_id}`,
      );

      await this.redis.del(`recentPlayerData:all:user:${findDoc.data.user_id}`);
      await this.redis.del(
        `recentPlayerData:all:user:${findDoc.data.recent_player_id}`,
      );

      return {
        message: 'Recent player deleted successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
