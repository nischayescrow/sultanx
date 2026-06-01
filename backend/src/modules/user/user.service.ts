import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { CreateUserDto, UpdateUserDto } from './dto/create-user.dto';
import {
  PlayerRankArr,
  UserAccStatus,
  UserDocument,
  UserLiveStatus,
} from './schemas/user.schema';
import * as bcrypt from 'bcrypt';
import { SearchUserDocType, UserDocType } from './types/user.type';
import { UserRepository } from './repositories/user.repository';
import { REDIS_CLIENT } from '../redis/redis.constant';
import Redis from 'ioredis';
import { isObjectIdOrHexString } from 'mongoose';
import { LeaderboardService } from '../leaderboard/leaderboard.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { DefaultGameSetting } from '../game-setting/schemas/game-setting.schema';
import { Server } from 'socket.io';
import { FriendReqService } from '../friend-req/friend-req.service';
import { RewardProgressService } from '../daily-reward/reward-progress.service';
import { AchievementProgressService } from '../achievement-progress/achievement-progress.service';
import { LevelProgressService } from '../level-progress/level-progress.service';
import { PlayerlevelService } from '../playerlevel/playerlevel.service';
import { PlayerInventoryService } from '../player-inventory/player-inventory.service';
import { PlayerRankService } from '../player-rank/player-rank.service';

@Injectable()
export class UserService {
  constructor(
    private readonly userRepo: UserRepository,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(forwardRef(() => GameSettingService))
    private readonly gameSettingService: GameSettingService,
    @Inject(forwardRef(() => LeaderboardService))
    private readonly leaderBoardService: LeaderboardService,
    @Inject(forwardRef(() => FriendReqService))
    private readonly friendReqService: FriendReqService,
    @Inject(forwardRef(() => RewardProgressService))
    private readonly rewardProgressService: RewardProgressService,
    @Inject(forwardRef(() => AchievementProgressService))
    private readonly achmtProgressService: AchievementProgressService,
    @Inject(forwardRef(() => LevelProgressService))
    private readonly levelProgressService: LevelProgressService,
    @Inject(forwardRef(() => PlayerlevelService))
    private readonly playerLevelService: PlayerlevelService,
    @Inject(forwardRef(() => PlayerInventoryService))
    private readonly playerInvService: PlayerInventoryService,
    @Inject(forwardRef(() => PlayerRankService))
    private readonly playerRankService: PlayerRankService,
  ) {}

  async findById(
    id: string,
    all: boolean = false,
  ): Promise<{ data: UserDocType } | null> {
    try {
      const isObjectId = isObjectIdOrHexString(id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid user id!');
      }

      //Get data from redis if exist
      const getDataFromRedis = await this.redis.get(`userData:${id}`);

      if (getDataFromRedis) {
        // console.log('From redis');
        const data: UserDocType = JSON.parse(getDataFromRedis);

        return {
          data: {
            id: data.id,
            first_name: data.first_name,
            last_name: data.last_name,
            picture: data.picture,
            avatar_id: data.avatar_id,
            totalCoins: data.totalCoins,
            totalTickets: data.totalTickets,
            totalXp: data.totalXp,
            totalDriftScore: data.totalDriftScore,
            rank_text: data.rank_text,
            rank_id: data.rank_id,
            level: data.level,
            level_target: data.level_target,
            currentBase_XP: data.currentBase_XP,
            xpFillImage_Percentage: data.xpFillImage_Percentage,
            tutorial_progress: data.tutorial_progress,
            live_status: data.live_status,
          },
        };
      }

      const findUser = await this.userRepo.findById(id, all);

      // console.log('findUser-findById', findUser);

      if (!findUser) {
        return null;
      }

      const currLevel = await this.playerLevelService.getPlayerLevelInfo(
        findUser.level - 1,
      );

      const xpFillImage_Percentage =
        (findUser.totalXp - currLevel.requiredXp) /
        (findUser.level_target - currLevel.requiredXp);

      let data: UserDocType = {
        id: findUser.id,
        first_name: findUser.first_name,
        last_name: findUser.last_name,
        picture: findUser.picture,
        avatar_id: findUser.avatar_id,
        totalCoins: findUser.totalCoins,
        totalTickets: findUser.totalTickets,
        totalXp: findUser.totalXp,
        totalDriftScore: findUser.totalDriftScore,
        rank_text: PlayerRankArr[findUser.rank],
        rank_id: findUser.rank,
        level: findUser.level,
        level_target: findUser.level_target,
        currentBase_XP: currLevel.requiredXp,
        xpFillImage_Percentage: Math.round(xpFillImage_Percentage * 100) / 100,
        tutorial_progress: findUser.tutorial_progress,
        live_status: findUser.live_status,
      };

      //Store data in redis for 4 hr
      await this.redis.set(
        `userData:${findUser.id}`,
        JSON.stringify({
          ...data,
          auth_type: findUser.auth_type,
          auth_id: findUser.auth_id,
          auth_id_verified: findUser.auth_id_verified,
          acc_status: findUser.acc_status,
        }),
        'EX',
        4 * 60 * 60,
      );

      return { data };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findAll(): Promise<{ data: UserDocType[] | null }> {
    try {
      const findUsers = await this.userRepo.findAll();

      const data: UserDocType[] = findUsers.map((usr) => {
        return {
          id: usr.id,
          first_name: usr.first_name,
          last_name: usr.last_name,
          auth_id: usr.auth_id,
          auth_id_verified: usr.auth_id_verified,
          picture: usr.picture,
          avatar_id: usr.avatar_id,
          totalCoins: usr.totalCoins,
          totalTickets: usr.totalTickets,
          totalXp: usr.totalXp,
          totalDriftScore: usr.totalDriftScore,
          rank_text: PlayerRankArr[usr.rank],
          rank_id: usr.rank,
          level: usr.level,
          level_target: usr.level_target,
          tutorial_progress: usr.tutorial_progress,
          acc_status: usr.acc_status,
          live_status: usr.live_status,
        };
      });

      return { data };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByAuthId(
    auth_id: string,
    all: boolean = false,
    pass: boolean = false,
  ) {
    try {
      const findUser = await this.userRepo.findByAuthId(auth_id, all);

      if (!findUser) {
        return { data: null };
      }

      const currLevel = await this.playerLevelService.getPlayerLevelInfo(
        findUser.level - 1,
      );

      const xpFillImage_Percentage =
        (findUser.totalXp - currLevel.requiredXp) /
        (findUser.level_target - currLevel.requiredXp);

      const data: UserDocType = {
        id: findUser.id,
        first_name: findUser.first_name,
        last_name: findUser.last_name,
        auth_id: findUser.auth_id,
        auth_id_verified: findUser.auth_id_verified,
        picture: findUser.picture,
        avatar_id: findUser.avatar_id,
        totalCoins: findUser.totalCoins,
        totalTickets: findUser.totalTickets,
        totalXp: findUser.totalXp,
        totalDriftScore: findUser.totalDriftScore,
        rank_text: PlayerRankArr[findUser.rank],
        rank_id: findUser.rank,
        level: findUser.level,
        level_target: findUser.level_target,
        currentBase_XP: currLevel.requiredXp,
        xpFillImage_Percentage: Math.round(xpFillImage_Percentage * 100) / 100,
        tutorial_progress: findUser.tutorial_progress,
        acc_status: findUser.acc_status,
        live_status: findUser.live_status,
      };

      //Store data in redis for 4 hr
      await this.redis.set(
        `userData:${findUser.id}`,
        JSON.stringify({
          ...data,
          auth_type: findUser.auth_type,
        }),
        'EX',
        4 * 60 * 60,
      );

      if (pass) data.password = findUser.password;

      return { data };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async search(
    user_id: string,
    text: string,
    limit: number = 10,
    page: number = 1,
    all: boolean = false,
  ) {
    try {
      const findUsers = await this.userRepo.search(
        user_id,
        text,
        limit,
        page,
        all,
      );

      console.log('Search: ', findUsers);

      if (!findUsers.users || findUsers.users.length <= 0) {
        return { data: [], total: 0, page, limit };
      }

      const data: SearchUserDocType[] = await Promise.all(
        findUsers.users.map(async (usr) => {
          const userInventory = await this.playerInvService.findByUserId(
            usr.id,
          );

          return {
            id: usr.id,
            first_name: usr.first_name,
            avatar_id: usr.avatar_id,
            picture: usr.picture,
            equipped_avatarFrame: userInventory.data.equipped_avatarFrame ?? 0,
            equipped_nameFrame: userInventory.data.equipped_avatarFrame ?? 0,
            rank_text: PlayerRankArr[usr.rank],
            rank_id: usr.rank,
            level: usr.level,
            live_status: usr.live_status,
          };
        }),
      );

      return {
        data,
        total: findUsers.total,
        page,
        limit,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(createUserDto: CreateUserDto): Promise<UserDocument> {
    try {
      const findUser = await this.findByAuthId(createUserDto.auth_id, true);

      if (findUser.data) {
        throw new BadRequestException('User already registered!');
      }

      if (createUserDto.password) {
        createUserDto.password = await bcrypt.hash(createUserDto.password, 10);
      }

      createUserDto.acc_status = UserAccStatus.ACTIVE;

      const created = await this.userRepo.create(createUserDto);

      // console.log('Created-USer: ', created);

      // create user default Game settings
      await this.gameSettingService.create(created.id, DefaultGameSetting);

      // create user default leaderboards
      await this.leaderBoardService.createUserLeaderBoards(created.id);

      // create user default daily-reward-progress
      await this.rewardProgressService.create({ user_id: created.id });

      //Create user deafult achievement progress
      await this.achmtProgressService.createUserAchievements(created.id);

      //create player default inventory
      await this.playerInvService.create(created.id);

      return created;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updateById(id: string, updateUserDto: UpdateUserDto) {
    try {
      await this.findById(id, true);

      if (updateUserDto.password) {
        updateUserDto.password = await bcrypt.hash(updateUserDto.password, 10);
      }

      // console.log('updateUserDto: ', updateUserDto);
      let updated: UserDocument | UserDocType | null =
        await this.userRepo.update(id, updateUserDto);

      if (!updated) {
        throw new InternalServerErrorException(
          'Error occured while updating user!',
        );
      }

      //remove data from redis
      await this.redis.del(`userData:${updated.id}`);

      //Update user level
      if (updateUserDto.totalXp !== undefined && updateUserDto.totalXp > 0) {
        await this.levelProgressService.updatePlayerLevel(id);
      }

      //Update user Rank
      await this.playerRankService.updatePlayerRank(id);

      //fetch latest user
      const updatedUser = await this.findById(id, true);

      if (!updatedUser || !updatedUser.data) {
        throw new NotFoundException('User do not found!');
      }

      const currLevel = await this.playerLevelService.getPlayerLevelInfo(
        updatedUser.data.level - 1,
      );

      const xpFillImage_Percentage =
        (updatedUser.data.totalXp - currLevel.requiredXp) /
        ((updatedUser.data.level_target as number) - currLevel.requiredXp);

      let data: UserDocType = {
        id: updatedUser.data.id,
        first_name: updatedUser.data.first_name,
        last_name: updatedUser.data.last_name,
        picture: updatedUser.data.picture,
        avatar_id: updatedUser.data.avatar_id,
        totalCoins: updatedUser.data.totalCoins,
        totalTickets: updatedUser.data.totalTickets,
        totalXp: updatedUser.data.totalXp,
        totalDriftScore: updatedUser.data.totalDriftScore,
        rank_text: updatedUser.data.rank_text,
        rank_id: updatedUser.data.rank_id,
        level: updatedUser.data.level,
        level_target: updatedUser.data.level_target,
        currentBase_XP: currLevel.requiredXp,
        xpFillImage_Percentage: Math.round(xpFillImage_Percentage * 100) / 100,
        tutorial_progress: updatedUser.data.tutorial_progress,
        live_status: updatedUser.data.live_status,
      };

      return {
        message: 'User updated successfully',
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      // console.log('UpdateId: ', id);
      const findUser = await this.findById(id, true);

      if (!findUser || !findUser.data) {
        throw new NotFoundException('User do not found!');
      }

      await this.updateById(findUser.data.id, {
        acc_status: UserAccStatus.DELETED,
      });

      //remove data from redis
      await this.redis.del(`userData:${findUser.data.id}`);

      return {
        message: 'User deleted successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async broadcastUserStatus(
    server: Server,
    user_id: string,
    user_first_name: string,
  ) {
    const getAllFriends = await this.friendReqService.getAllFriend(user_id);

    // console.log('getAllFriends: ', getAllFriends);

    if (getAllFriends.data && getAllFriends.data.length > 0) {
      await Promise.all(
        getAllFriends.data.map(async (frn) => {
          if (frn.live_status === UserLiveStatus.ONLINE) {
            const socket = await this.redis.hget(
              `sessions:${frn.friend_id}`,
              'socket_id',
            );

            // console.log('Friend-Socket: ', socket);

            if (socket) {
              server
                .to(socket)
                .emit('message', { message: `${user_first_name} is Online.` });
            } else {
              console.log('Frined is not live!');
            }
          }
        }),
      );
    }
  }

  async getUserLiveStatus(user_id: string) {
    const user = await this.findById(user_id, true);

    if (!user || !user.data) {
      throw new NotFoundException('User do not found!');
    }

    const socket = await this.redis.hget(
      `sessions:${user.data.id}`,
      'socket_id',
    );

    return {
      socket_id: socket,
      live_status: user.data.live_status,
    };
  }

  async getUserFcmToken(id: string): Promise<string | null> {
    try {
      const isObjectId = isObjectIdOrHexString(id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid user id!');
      }

      const findUser = await this.userRepo.findById(id);

      // console.log('findUser-findById', findUser);

      if (!findUser) {
        throw new NotFoundException('User do not found!');
      }
      return findUser.fcmToken;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findAllFcmToken(): Promise<{ data: string[] }> {
    try {
      const findUsers = await this.userRepo.findAll();

      const tokens = findUsers
        .filter((usr) => usr.fcmToken)
        .map((usr) => usr.fcmToken);

      return { data: tokens };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
