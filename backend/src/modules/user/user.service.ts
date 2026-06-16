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
  UserAccStatus,
  UserDocument,
  UserLiveStatus,
} from './schemas/user.schema';
import * as bcrypt from 'bcrypt';
import { SearchUserDocType, UserDocType } from './types/user.type';
import { UserRepository } from './repositories/user.repository';
import { isObjectIdOrHexString } from 'mongoose';
import { LeaderboardService } from '../leaderboard/leaderboard.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import {
  DefaultGameSetting,
  Language,
} from '../game-setting/schemas/game-setting.schema';
import { Server } from 'socket.io';
import { FriendReqService } from '../friend-req/friend-req.service';
import { RewardProgressService } from '../daily-reward/reward-progress.service';
import { AchievementProgressService } from '../achievement-progress/achievement-progress.service';
import { LevelProgressService } from '../level-progress/level-progress.service';
import { PlayerlevelService } from '../playerlevel/playerlevel.service';
import { PlayerInventoryService } from '../player-inventory/player-inventory.service';
import { PlayerRankService } from '../player-rank/player-rank.service';
import { DeleteAccReqService } from '../delete-acc-req/delete-acc-req.service';
import { DeleteAccReqStatus } from '../delete-acc-req/schema/delete-acc-req.schema';
import { FeedbackService } from '../feedback/feedback.service';
import { GameOpenService } from '../game-open/game-open.service';
import { MatchPlayerDataService } from '../match-player-data/match-player-data.service';
import { RankProgressService } from '../rank-progress/rank-progress.service';
import { RecentPlayerService } from '../recent-player/recent-player.service';
import { RewardTransactionService } from '../reward-transaction/reward-transaction.service';
import { RedisService } from '../redis/redis.service';
import { GameLangauges } from '@/constants/Constants';
import { LocalizationService } from '../localization/localization.service';

@Injectable()
export class UserService {
  constructor(
    private readonly userRepo: UserRepository,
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
    @Inject(forwardRef(() => DeleteAccReqService))
    private readonly delAccReqService: DeleteAccReqService,
    @Inject(forwardRef(() => FeedbackService))
    private readonly feedbackService: FeedbackService,
    @Inject(forwardRef(() => GameOpenService))
    private readonly gameOpenService: GameOpenService,
    @Inject(forwardRef(() => MatchPlayerDataService))
    private readonly matchPlayerDataService: MatchPlayerDataService,
    @Inject(forwardRef(() => RankProgressService))
    private readonly rankProgressService: RankProgressService,
    @Inject(forwardRef(() => RecentPlayerService))
    private readonly recentPlayerService: RecentPlayerService,
    @Inject(forwardRef(() => RewardTransactionService))
    private readonly rewardTransactionService: RewardTransactionService,
    private readonly redisService: RedisService,
    private readonly localService: LocalizationService,
  ) {}

  async findById(
    id: string,
    all: boolean = false,
    lang?: Language,
  ): Promise<{ data: UserDocType } | null> {
    try {
      const isObjectId = isObjectIdOrHexString(id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid user id!');
      }

      const userLang =
        lang !== undefined
          ? lang
          : await this.gameSettingService.getUserLang(id);

      // console.log('userLang: ', userLang);

      //Get data from redis if exist
      const getDataFromRedis = await this.redisService.get(
        `userData:${id}:lang:${userLang}`,
      );

      if (getDataFromRedis) {
        // console.log('From redis- User findById');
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

      console.log('xpFillImage_Percentage: ', xpFillImage_Percentage);

      const playerRankData = await this.playerRankService.findByRank(
        findUser.rank,
        userLang,
      );

      // console.log('playerRankData: ', playerRankData);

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
        rank_text: playerRankData.data.displayName,
        rank_id: findUser.rank,
        level: findUser.level,
        level_target: findUser.level_target,
        currentBase_XP: currLevel.requiredXp,
        xpFillImage_Percentage: Math.round(xpFillImage_Percentage * 100) / 100,
        tutorial_progress: findUser.tutorial_progress,
        live_status: findUser.live_status,
      };

      //Store data in redis for 4 hr
      await this.redisService.set(`userData:${id}:lang:${userLang}`, {
        ...data,
        auth_type: findUser.auth_type,
        auth_id: findUser.auth_id,
        auth_id_verified: findUser.auth_id_verified,
        acc_status: findUser.acc_status,
      });

      return { data };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findAll(): Promise<{ data: UserDocType[] | null }> {
    try {
      const findUsers = await this.userRepo.findAll();

      const data: UserDocType[] = await Promise.all(
        findUsers.map(async (usr) => {
          const playerRankData = await this.playerRankService.findByRank(
            usr.rank,
            Language.ENGLISH,
          );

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
            rank_text: playerRankData.data.displayName,
            rank_id: usr.rank,
            level: usr.level,
            level_target: usr.level_target,
            tutorial_progress: usr.tutorial_progress,
            acc_status: usr.acc_status,
            live_status: usr.live_status,
          };
        }),
      );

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

      const userLang = await this.gameSettingService.getUserLang(findUser.id);

      const playerRankData = await this.playerRankService.findByRank(
        findUser.rank,
        userLang,
      );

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
        rank_text: playerRankData.data.displayName,
        rank_id: findUser.rank,
        level: findUser.level,
        level_target: findUser.level_target,
        currentBase_XP: currLevel.requiredXp,
        xpFillImage_Percentage: Math.round(xpFillImage_Percentage * 100) / 100,
        tutorial_progress: findUser.tutorial_progress,
        acc_status: findUser.acc_status,
        live_status: findUser.live_status,
      };

      // Store data in redis for 4 hr
      await this.redisService.set(`userData:${findUser.id}:lang:${userLang}`, {
        ...data,
        auth_type: findUser.auth_type,
      });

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
    limit: number = 100,
    page: number = 1,
  ) {
    try {
      console.log('Start time: ', new Date(Date.now()).toLocaleString());

      if (!limit || !page || page < 1) {
        limit = 100;
        page = 1;
      }

      const userLang = await this.gameSettingService.getUserLang(user_id);

      const NoTitleRes = {
        20: await this.localService.translateByI18('common.NO_TITLE', userLang),
      };

      const NoBadgeRes = {
        20: await this.localService.translateByI18('common.NO_BADGE', userLang),
      };

      const findUsers = await this.userRepo.search(user_id, text, limit, page);

      console.log('find users time: ', new Date(Date.now()).toLocaleString());
      console.log('Search: ', findUsers);

      if (!findUsers.users || findUsers.users.length <= 0) {
        return { data: [], total: 0, page, limit };
      }

      const data: SearchUserDocType[] = await Promise.all(
        findUsers.users.map(async (usr) => {
          const userInventory = await this.playerInvService.findByUserIdEquipe(
            String(usr._id),
            userLang,
          );

          const playerRankData = await this.playerRankService.findByRank(
            usr.rank,
            userLang,
          );

          return {
            id: String(usr._id),
            first_name: usr.first_name,
            avatar_id: usr.avatar_id,
            picture: usr.picture,
            equipped_avatarFrame: userInventory.data.equipped_avatarFrame ?? 0,
            equipped_nameFrame: userInventory.data.equipped_avatarFrame ?? 0,
            equipped_title: userInventory.data.equipped_title ?? NoTitleRes,
            equipped_badges: {
              1: userInventory.data.equipped_badges?.[1] ?? NoBadgeRes,
              2: userInventory.data.equipped_badges?.[2] ?? NoBadgeRes,
              3: userInventory.data.equipped_badges?.[3] ?? NoBadgeRes,
            },
            rank_text: playerRankData.data.displayName,
            rank_id: usr.rank,
            level: usr.level,
            live_status: usr.live_status,
          };
        }),
      );

      console.log('end time: ', new Date(Date.now()).toLocaleString());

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

      // create user default leaderboards ==> time taking
      await this.leaderBoardService.createUserLeaderBoards(created.id);

      // create user default daily-reward-progress ==> time taking
      await this.rewardProgressService.create({ user_id: created.id });

      //Create user deafult achievement progress ==> time taking
      await this.achmtProgressService.createUserAchievements(created.id);

      //create player default inventory ==> time taking
      await this.playerInvService.create(created.id);

      return created;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updateById(id: string, updateUserDto: UpdateUserDto) {
    try {
      const findUser = await this.findById(id, true);

      if (!findUser || !findUser.data) {
        throw new NotFoundException('User do not found!');
      }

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
      console.log(`userData:${findUser.data.id}:*`);
      await this.redisService.delPattern(`userData:${findUser.data.id}:lang*`);

      // Update user level
      if (
        updateUserDto.totalXp !== undefined &&
        updateUserDto.totalXp > 0 &&
        updateUserDto.totalXp !== findUser.data.totalXp
      ) {
        console.log('User XP updated: ', updateUserDto);
        await this.levelProgressService.updatePlayerLevel(id);
        console.log('User level up!!!: ');
      }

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

      //created delete account request
      await this.delAccReqService.create({
        user_id: findUser.data.id,
        requestedAt: new Date(Date.now()),
        // deleteAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        deleteAt: new Date(Date.now() + 2 * 60 * 1000),
      });

      return {
        message: 'Account deletion request created successfully!!',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  //Be careful this onr delete one user all data permenently!!!
  async deleteUserAllData(user_id: string) {
    try {
      const findUser = await this.userRepo.findById(user_id, true);

      if (!findUser) {
        throw new NotFoundException('User do not found!');
      }

      // User data must be deleted from All Modules:

      // achievement-progress
      await this.achmtProgressService.deleteByUserId(findUser.id);
      console.log('achievement-progress DELETED');

      // feedback-user
      await this.feedbackService.deleteByUserId(findUser.id);
      console.log('feedback-user DELETED');

      // friend-req
      await this.friendReqService.deleteByUserId(findUser.id);
      console.log('friend-req DELETED');

      // gameOpenLog
      await this.gameOpenService.deleteByUserId(findUser.id);
      console.log('gameOpenLog DELTED');

      // leaderboard
      await this.leaderBoardService.deleteByUserId(findUser.id);
      console.log('leaderboard DELETED');

      //level-progress
      await this.levelProgressService.deleteByUserId(findUser.id);
      console.log('level-progress DELTED');

      // match-player-data
      await this.matchPlayerDataService.deleteByUserId(findUser.id);
      console.log('match-player-data DELETED');

      // rank-progress
      await this.rankProgressService.deleteByUserId(findUser.id);
      console.log('rank-progress DELETED');

      // recent-players
      await this.recentPlayerService.deleteByUserId(findUser.id);
      console.log('recent-players DELETED');

      //reward-progress
      await this.rewardProgressService.deleteByUserId(findUser.id);
      console.log('reward-progress DELETED');

      // reward-transaction
      await this.rewardTransactionService.deleteByUserId(findUser.id);
      console.log('reward-transaction DELETED');

      // player-inventory
      await this.playerInvService.deleteByUserId(findUser.id);
      console.log('player-inventory DELETED');

      //gameSetting
      await this.gameSettingService.deleteByUserId(findUser.id);
      console.log('gameSetting DELETED');

      // users
      await this.userRepo.delete(findUser.id);
      await this.redisService.delPattern(`userData:${user_id}:*`);
      console.log('users DELETED');

      console.log('========> User all data deleted successfully!!<========');

      return { ok: true };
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
            const socket = await this.redisService.hget(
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

    const socket = await this.redisService.hget(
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
