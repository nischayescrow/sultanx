import {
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
import {
  RecentPlayerDocType,
  RecentPlayersDataType,
} from './types/recent-player.types';
import { RecentPlayerDocument } from './schemas/recent-player.schema';
import { PlayerInventoryService } from '../player-inventory/player-inventory.service';
import { RedisService } from '../redis/redis.service';
import { LocalizationService } from '../localization/localization.service';
import { GameSettingService } from '../game-setting/game-setting.service';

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
  ): Promise<{ data: RecentPlayerDocType[] }> {
    try {
      let data: RecentPlayerDocType[] = [];

      //Get data from redis if exist
      const getDataFromRedis = await this.redisService.get(
        `recentPlayersData:user:${user_id}`,
      );

      if (getDataFromRedis) {
        data = JSON.parse(getDataFromRedis);
      } else {
        const fetchPlayers =
          await this.recentPlayerRepo.findAllRecentPlayers(user_id);

        if (
          !fetchPlayers ||
          !fetchPlayers.data ||
          fetchPlayers.data.length <= 0
        ) {
          data = [];
        }

        data = fetchPlayers.data;

        //Store data in redis for 4 hr
        await this.redisService.set(`recentPlayersData:user:${user_id}`, data);
      }

      return { data };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findAllRecentPlayers(user_id: string) {
    try {
      let findPlayers = await this.getCurrRecentPlayers(user_id);

      // console.log('findRecentPlayers: ', findPlayers);

      const userLang = await this.gameSettingService.getUserLang(user_id);

      const NoTitleRes = {
        20: await this.localService.translateByI18('common.NO_TITLE', userLang),
      };

      const NoBadgeRes = {
        20: await this.localService.translateByI18('common.NO_BADGE', userLang),
      };

      if (!findPlayers || !findPlayers.data || findPlayers.data.length < 1) {
        return {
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

          const userInventory = await this.playerInvService.findByUserIdEquipe(
            findUser.data.id,
          );

          return {
            id: findUser.data.id,
            first_name: findUser.data.first_name,
            last_name: findUser.data.last_name,
            equipped_avatarFrame: userInventory.data.equipped_avatarFrame ?? 0,
            equipped_nameFrame: userInventory.data.equipped_avatarFrame ?? 0,
            equipped_title: userInventory.data.equipped_title ?? NoTitleRes,
            equipped_badges: {
              1: userInventory.data.equipped_badges?.[1] ?? NoBadgeRes,
              2: userInventory.data.equipped_badges?.[2] ?? NoBadgeRes,
              3: userInventory.data.equipped_badges?.[3] ?? NoBadgeRes,
            },
            rank_text: findUser.data.rank_text,
            rank_id: findUser.data.rank_id,
            level: findUser.data.level,
            picture: findUser.data.picture,
            avatar_id: findUser.data.avatar_id,
            live_status: findUser.data.live_status,
          };
        }),
      );

      return { data };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findById(id: string) {
    try {
      //Get data from redis if exist
      const getDataFromRedis = await this.redisService.get(
        `recentPlayerData:${id}`,
      );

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
      await this.redisService.set(`recentPlayerData:${id}`, data);

      return { data };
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

      //Remove data from redis
      await this.redisService.del(`recentPlayerData:${id}`);
      await this.redisService.del(
        `recentPlayersData:user:${findDoc.data.user_id}`,
      );
      await this.redisService.del(
        `recentPlayersData:user:${findDoc.data.recent_player_id}`,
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
      const findDocs =
        await this.recentPlayerRepo.findAllRecentPlayers(user_id);

      if (!findDocs || !findDocs.data || findDocs.data.length < 1) {
        return;
      }

      await Promise.all(
        findDocs.data.map(async (ply) => {
          await this.deleteById(String(ply._id));
        }),
      );

      return { status: true };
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

      // const currRecentPlayers =
      //   await this.recentPlayerRepo.findAllRecentPlayers(user_id);
      const currRecentPlayers = await this.getCurrRecentPlayers(user_id);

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

      if (currRecentPlayers.data.length === MAX_RECENT_PLAYERS_ALLOWED) {
        const lastDoc =
          currRecentPlayers.data[currRecentPlayers.data.length - 1];

        let lastPlayerId: string = '';

        if (String(lastDoc.recent_player_id) === user_id) {
          lastPlayerId = String(lastDoc.user_id);
        } else {
          lastPlayerId = String(lastDoc.recent_player_id);
        }

        const lastPlayerRecPlys = await this.getCurrRecentPlayers(lastPlayerId);

        if (lastPlayerRecPlys.data.length === MAX_RECENT_PLAYERS_ALLOWED) {
          await this.deleteById(String(lastDoc._id));
        }
      }

      await this.recentPlayerRepo.create({ user_id, ...createRecentPlayerDto });

      //remove data from redis
      await this.redisService.del(`recentPlayersData:user:${user_id}`);
      await this.redisService.del(
        `recentPlayersData:user:${createRecentPlayerDto.recent_player_id}`,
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
  ): Promise<{ data: RecentPlayerDocument | null }> {
    try {
      const findPlayer = await this.recentPlayerRepo.findByRecentPlayerId(
        user_id,
        recent_player_id,
      );

      if (!findPlayer) {
        return {
          data: null,
        };
      }

      return { data: findPlayer };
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

      //Remove data from redis
      await this.redisService.del(`recentPlayerData:${id}`);
      await this.redisService.del(`recentPlayersData:user:${findDoc.user_id}`);
      await this.redisService.del(
        `recentPlayersData:user:${findDoc.recent_player_id}`,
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
    const fiftyUsers = await this.userService.findAll();

    if (fiftyUsers && fiftyUsers.data && fiftyUsers.data.length > 0) {
      const filteredUsers = fiftyUsers.data.filter(
        (user) => user.id !== user_id,
      );

      await Promise.all(
        filteredUsers.map(async (usr) => {
          await this.create(user_id, {
            recent_player_id: usr.id,
            recent_activity: 1,
          });
        }),
      );
    }
  }
}
