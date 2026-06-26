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
  User,
  UserAccStatus,
  UserDocument,
  UserLiveStatus,
} from './schemas/user.schema';
import * as bcrypt from 'bcrypt';
import {
  FindByIdFullUserType,
  SearchUserDocType,
  UserDocType,
  UserWithEqpInvDocType,
} from './types/user.type';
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
import { FeedbackService } from '../feedback/feedback.service';
import { GameOpenService } from '../game-open/game-open.service';
import { MatchPlayerDataService } from '../match-player-data/match-player-data.service';
import { RankProgressService } from '../rank-progress/rank-progress.service';
import { RecentPlayerService } from '../recent-player/recent-player.service';
import { GameDataTrxnService } from '../game-data-transaction/game-data-transaction.service';
import { RedisService } from '../redis/redis.service';
import { LocalizationService } from '../localization/localization.service';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { removeUndefined } from '@/utils/helperFunctions';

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
    @Inject(forwardRef(() => GameDataTrxnService))
    private readonly gameDataTrxnService: GameDataTrxnService,
    private readonly redisService: RedisService,
    private readonly localService: LocalizationService,
  ) {}

  async findById(
    id: string,
    all: boolean = false,
    lang?: Language,
    projection?: MongoProjection,
  ): Promise<{ data: Partial<UserDocType> } | null> {
    try {
      const userLang =
        lang !== undefined
          ? lang
          : await this.gameSettingService.getUserLang(id);

      if (!projection) {
        //Get data from redis if exist
        const getDataFromRedis = await this.redisService.get(
          `userData:${id}:lang:${userLang}`,
        );

        if (getDataFromRedis) {
          // console.log('From redis- User findById');
          const data: Partial<UserDocType> = JSON.parse(getDataFromRedis);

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
      }

      const findUser = await this.userRepo.findById(id, all, projection);

      if (!findUser) {
        return null;
      }

      const currLevel = await this.playerLevelService.getPlayerLevelInfo(
        findUser.level - 1,
      );

      const xpFillImage_Percentage =
        (findUser.totalXp - currLevel.requiredXp) /
        (findUser.levelTarget - currLevel.requiredXp);

      // console.log('xpFillImage_Percentage: ', xpFillImage_Percentage);

      const playerRankData =
        findUser.rank !== undefined
          ? await this.playerRankService.findByRank(findUser.rank, userLang, {
              displayName: 1,
            })
          : undefined;

      // console.log('playerRankData: ', playerRankData);

      let data: Partial<UserDocType> = {
        id: String(findUser._id),
        first_name: findUser.firstName,
        last_name: findUser.lastName,
        picture: findUser.picture,
        avatar_id: findUser.avatarId,
        totalCoins: findUser.totalCoins,
        totalTickets: findUser.totalTickets,
        totalXp: findUser.totalXp,
        totalDriftScore: findUser.totalDriftScore,
        rank_text: playerRankData
          ? (playerRankData.displayName as string)
          : undefined,
        rank_id: findUser.rank,
        level: findUser.level,
        level_target: findUser.levelTarget,
        currentBase_XP: currLevel.requiredXp,
        xpFillImage_Percentage: Math.round(xpFillImage_Percentage * 100) / 100,
        tutorial_progress: findUser.tutorialProgress,
        live_status: findUser.liveStatus,
      };

      data = removeUndefined(data);

      if (!projection) {
        //Store data in redis for 4 hr
        await this.redisService.set(`userData:${id}:lang:${userLang}`, {
          ...data,
          auth_type: findUser.authType,
          auth_id: findUser.authId,
          auth_id_verified: findUser.authIdVerified,
          acc_status: findUser.accStatus,
        });
      }

      return { data };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByIdFullDoc(
    id: string,
    all: boolean = false,
    lang?: Language,
    projection?: MongoProjection,
  ): Promise<FindByIdFullUserType> {
    try {
      const userLang =
        lang !== undefined
          ? lang
          : await this.gameSettingService.getUserLang(id);

      if (!projection) {
        //Get data from redis if exist
        const getDataFromRedis = await this.redisService.get(
          `userData:${id}:full:lang:${userLang}`,
        );

        if (getDataFromRedis) {
          // console.log('From redis- User findById');
          const data: MongoEntity<User> & { rankText: string } =
            JSON.parse(getDataFromRedis);

          return data;
        }
      }

      const findUser = await this.userRepo.findById(id, all, projection);

      if (!findUser) {
        throw new NotFoundException('User do not found!');
      }

      const playerRankData = await this.playerRankService.findByRank(
        findUser.rank,
        userLang,
        {
          displayName: 1,
        },
      );

      if (!projection) {
        //Store data in redis for 4 hr
        await this.redisService.set(
          `userData:${id}:full:lang:${userLang}`,
          findUser,
        );
      }

      return { ...findUser, rankText: playerRankData.displayName as string };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async getUserWithEqpInventory(
    userId: string,
    lang: Language = Language.ENGLISH,
  ): Promise<UserWithEqpInvDocType> {
    try {
      const NoTitleRes = {
        20: this.localService.translateByI18('common.NO_TITLE', lang),
      };

      const NoBadgeRes = {
        20: this.localService.translateByI18('common.NO_BADGE', lang),
      };

      const findUser = await this.findByIdFullDoc(userId, true, lang);

      const userInventory = await this.playerInvService.findByUserIdFullDoc(
        String(findUser._id),
        lang,
        {
          eqpAvatarFrame: 1,
          eqpNameFrame: 1,
          eqpTitle: 1,
          eqpBadges: 1,
        },
      );

      return {
        id: String(findUser._id),
        first_name: findUser.firstName,
        last_name: findUser.lastName,
        equipped_avatarFrame: userInventory?.eqpAvatarFrame?.assetId ?? 0,
        equipped_nameFrame: userInventory?.eqpNameFrame?.assetId ?? 0,
        equipped_title: userInventory?.eqpTitle
          ? {
              [userInventory?.eqpTitle.assetId]:
                userInventory?.eqpTitle.assetName,
            }
          : NoTitleRes,
        equipped_badges: {
          1: userInventory?.eqpBadges?.[1]
            ? {
                [userInventory?.eqpBadges?.[1].assetId]:
                  userInventory?.eqpBadges?.[1].assetName,
              }
            : NoBadgeRes,
          2: userInventory?.eqpBadges?.[2]
            ? {
                [userInventory?.eqpBadges?.[2].assetId]:
                  userInventory?.eqpBadges?.[2].assetName,
              }
            : NoBadgeRes,
          3: userInventory?.eqpBadges?.[3]
            ? {
                [userInventory?.eqpBadges?.[3].assetId]:
                  userInventory?.eqpBadges?.[3].assetName,
              }
            : NoBadgeRes,
        },
        rank_text: findUser.rankText,
        rank_id: findUser.rank,
        level: findUser.level,
        picture: findUser.picture,
        avatar_id: findUser.avatarId,
        live_status: findUser.liveStatus,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findAll(projection?: MongoProjection): Promise<MongoEntity<User>[]> {
    try {
      const findUsers = await this.userRepo.findAll(projection);

      return findUsers;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByAuthId(
    auth_id: string,
    all: boolean = false,
    projection?: MongoProjection,
  ): Promise<
    | (MongoEntity<User> & {
        rankText: string;
        currentBaseXP: number;
        xpFillImagePercentage: number;
      })
    | null
  > {
    try {
      const findUser = await this.userRepo.findByAuthId(
        auth_id,
        all,
        projection,
      );

      if (!findUser) {
        return null;
      }

      const userLang = await this.gameSettingService.getUserLang(
        String(findUser._id),
      );

      const playerRankData = await this.playerRankService.findByRank(
        findUser.rank,
        userLang,
        {
          displayName: 1,
        },
      );

      const currLevel = await this.playerLevelService.getPlayerLevelInfo(
        findUser.level - 1,
      );

      const xpFillImage_Percentage =
        (findUser.totalXp - currLevel.requiredXp) /
        (findUser.levelTarget - currLevel.requiredXp);

      return {
        ...findUser,
        rankText: playerRankData.displayName as string,
        currentBaseXP: currLevel.requiredXp,
        xpFillImagePercentage: Math.round(xpFillImage_Percentage * 100) / 100,
      };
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

      const findUsers = await this.userRepo.search(user_id, text, limit, page, {
        _id: 1,
        firstName: 1,
        avatarId: 1,
        picture: 1,
      });

      if (!findUsers.data || findUsers.data.length < 1) {
        return { data: [], total: 0, page, limit };
      }

      const data: SearchUserDocType[] = await Promise.all(
        findUsers.data.map(async (usr) => {
          const userInventory = await this.playerInvService.findByUserId(
            String(usr._id),
            userLang,
            {
              eqpAvatarFrame: 1,
              eqpNameFrame: 1,
              eqpTitle: 1,
              eqpBadges: 1,
            },
          );

          const playerRankData = await this.playerRankService.findByRank(
            usr.rank,
            userLang,
            { displayName: 1 },
          );

          return {
            id: String(usr._id),
            first_name: usr.firstName,
            avatar_id: usr.avatarId,
            picture: usr.picture,
            equipped_avatarFrame: userInventory.data.equipped_avatarFrame ?? 0,
            equipped_nameFrame: userInventory.data.equipped_avatarFrame ?? 0,
            equipped_title: userInventory.data.equipped_title ?? NoTitleRes,
            equipped_badges: {
              1: userInventory.data?.equipped_badges?.[1] ?? NoBadgeRes,
              2: userInventory.data?.equipped_badges?.[2] ?? NoBadgeRes,
              3: userInventory.data?.equipped_badges?.[3] ?? NoBadgeRes,
            },
            rank_text: playerRankData.displayName as string,
            rank_id: usr.rank,
            level: usr.level,
            live_status: usr.liveStatus,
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
      const findUser = await this.findByAuthId(createUserDto.authId, true);

      if (findUser) {
        throw new BadRequestException('User already registered!');
      }

      if (createUserDto.password) {
        createUserDto.password = await bcrypt.hash(createUserDto.password, 10);
      }

      createUserDto.accStatus = UserAccStatus.ACTIVE;

      const created = await this.userRepo.create(createUserDto);

      // console.log('Created-USer: ', created);

      // create user default Game settings
      await this.gameSettingService.create(created.id, DefaultGameSetting);

      // create user default leaderboards ==> time taking
      await this.leaderBoardService.createUserLeaderBoards(created.id);

      // create user default daily-reward-progress ==> time taking
      await this.rewardProgressService.create({ userId: created.id });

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
      const findUser = await this.findByIdFullDoc(id, true);

      const userLang = await this.gameSettingService.getUserLang(id);

      if (updateUserDto.password) {
        updateUserDto.password = await bcrypt.hash(updateUserDto.password, 10);
      }

      let updated = await this.userRepo.update(id, updateUserDto);

      if (!updated) {
        throw new InternalServerErrorException(
          'Error occured while updating user!',
        );
      }

      //remove data from redis
      await this.redisService.delPattern(`userData:${id}:*`);
      await this.redisService.delPattern(`userData:${id}:full:*`);

      // Update user level
      if (
        updateUserDto.totalXp !== undefined &&
        updateUserDto.totalXp > 0 &&
        updateUserDto.totalXp !== findUser.totalXp
      ) {
        return await this.levelProgressService.updatePlayerLevel(id);
      }

      const currLevel = await this.playerLevelService.getPlayerLevelInfo(
        updated.level - 1,
      );

      const xpFillImage_Percentage =
        (updated.totalXp - currLevel.requiredXp) /
        ((updated.levelTarget as number) - currLevel.requiredXp);

      const playerRankData = await this.playerRankService.findByRank(
        updated.rank,
        userLang,
        {
          displayName: 1,
        },
      );

      let data: UserDocType = {
        id: String(updated._id),
        first_name: updated.firstName,
        last_name: updated.lastName,
        picture: updated.picture,
        avatar_id: updated.avatarId,
        totalCoins: updated.totalCoins,
        totalTickets: updated.totalTickets,
        totalXp: updated.totalXp,
        totalDriftScore: updated.totalDriftScore,
        rank_text: playerRankData.displayName as string,
        rank_id: updated.rank,
        level: updated.level,
        level_target: updated.levelTarget,
        currentBase_XP: currLevel.requiredXp,
        xpFillImage_Percentage: Math.round(xpFillImage_Percentage * 100) / 100,
        tutorial_progress: updated.tutorialProgress,
        live_status: updated.liveStatus,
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
      const findUser = await this.findByIdFullDoc(id, true, undefined, {
        _id: 1,
      });

      //created delete account request
      await this.delAccReqService.create({
        userId: String(findUser._id),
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

  // ===============> Be careful with this once delete one user all data gone for permenently from all collection!!! <===============
  async deleteUserAllData(user_id: string) {
    try {
      // User data must be deleted from All Modules:

      // achievement-progress
      await this.achmtProgressService.deleteByUserId(user_id);
      console.log('achievement-progress DELETED');

      // feedback-user
      await this.feedbackService.deleteByUserId(user_id);
      console.log('feedback-user DELETED');

      // friend-req
      await this.friendReqService.deleteByUserId(user_id);
      console.log('friend-req DELETED');

      // gameOpenLog
      await this.gameOpenService.deleteByUserId(user_id);
      console.log('gameOpenLog DELTED');

      // leaderboard
      await this.leaderBoardService.deleteByUserId(user_id);
      console.log('leaderboard DELETED');

      //level-progress
      await this.levelProgressService.deleteByUserId(user_id);
      console.log('level-progress DELTED');

      // match-player-data
      await this.matchPlayerDataService.deleteByUserId(user_id);
      console.log('match-player-data DELETED');

      // rank-progress
      await this.rankProgressService.deleteByUserId(user_id);
      console.log('rank-progress DELETED');

      // recent-players
      await this.recentPlayerService.deleteByUserId(user_id);
      console.log('recent-players DELETED');

      //reward-progress
      await this.rewardProgressService.deleteByUserId(user_id);
      console.log('reward-progress DELETED');

      // reward-transaction
      await this.gameDataTrxnService.deleteByUserId(user_id);
      console.log('reward-transaction DELETED');

      // player-inventory
      await this.playerInvService.deleteByUserId(user_id);
      console.log('player-inventory DELETED');

      //gameSetting
      await this.gameSettingService.deleteByUserId(user_id);
      console.log('gameSetting DELETED');

      // Delete user
      await this.userRepo.delete(user_id);

      //remove data from redis
      await this.redisService.delPattern(`userData:${user_id}:*`);
      await this.redisService.delPattern(`userData:${user_id}:full:*`);
      console.log('users DELETED');

      console.log('========> User all data deleted successfully!!<========');

      return { ok: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async getUserLiveStatus(user_id: string) {
    const user = await this.findByIdFullDoc(user_id, true, undefined, {
      liveStatus: 1,
    });

    const socket = await this.redisService.hget(
      `sessions:${user._id}`,
      'socket_id',
    );

    return {
      socket_id: socket,
      live_status: user.liveStatus,
    };
  }

  async broadcastUserStatus(
    server: Server,
    user_id: string,
    user_first_name: string,
  ) {
    const getAllFriends = await this.friendReqService.getAllFriendIds(user_id);

    if (getAllFriends && getAllFriends.length > 0) {
      await Promise.all(
        getAllFriends.map(async (frn) => {
          if (
            (await this.getUserLiveStatus(frn)).live_status ===
            UserLiveStatus.ONLINE
          ) {
            const socket = await this.redisService.hget(
              `sessions:${frn}`,
              'socket_id',
            );

            // console.log('Friend-Socket: ', socket);

            if (socket) {
              server
                .to(socket)
                .emit('message', { message: `${user_first_name} is Online.` });
            }
          }
        }),
      );
    }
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
