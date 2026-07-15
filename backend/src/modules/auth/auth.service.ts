import {
  BadRequestException,
  forwardRef,
  HttpException,
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import axios from 'axios';
import { UserService } from '../user/user.service';
import { TokenService } from './token.service';
import {
  GoogleUserData,
  LoginUserRes,
  NewSessionResType,
  SessionHash,
  SessionStatus,
} from './types/auth.type';
import {
  UserAccStatus,
  UserDocument,
  UserLiveStatus,
} from '../user/schemas/user.schema';
import * as bcrypt from 'bcrypt';
import { randomUUID } from 'crypto';
import { FindByIdFullUserType, UserDocType } from '../user/types/user.type';
import { PlayerlevelService } from '../playerlevel/playerlevel.service';
import {
  FacebookLoginDto,
  GoogleLoginDto,
  GuestLoginDto,
} from './dto/guestLogin.dto';
import { LinkAuthProviderDto } from './dto/linkAuthProvider.dto';
import { DeleteAccReqService } from '../delete-acc-req/delete-acc-req.service';
import { DeleteAccReqStatus } from '../delete-acc-req/schema/delete-acc-req.schema';
import { PlayerRankService } from '../player-rank/player-rank.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { RedisService } from '../redis/redis.service';
import { GameOpenService } from '../game-open/game-open.service';
import { SocketGateway } from '@/common/gateway/socket.gateway';
import { UserAuthProviderService } from '../user-auth-provider/user-auth-provider.service';
import {
  AuthProviderStatus,
  AuthType,
} from '../user-auth-provider/schemas/user-auth-provider.schema';
import { GameSettingService } from '../game-setting/game-setting.service';

@Injectable()
export class AuthService {
  constructor(
    private readonly userService: UserService,
    private readonly tokenService: TokenService,
    @Inject(forwardRef(() => PlayerlevelService))
    private readonly playerLevelService: PlayerlevelService,
    private readonly deleteAccReqService: DeleteAccReqService,
    private readonly playerRankService: PlayerRankService,
    private readonly redisService: RedisService,
    private readonly gameOpenService: GameOpenService,
    @Inject(forwardRef(() => SocketGateway))
    private readonly socketGateway: SocketGateway,
    private readonly userAuthProviderService: UserAuthProviderService,
    private readonly gameSettingService: GameSettingService,
  ) {}

  private readonly REFRESH_TOKEN_TTL_MS = 4 * 60 * 60 * 1000;

  // auth helper functions
  async getUserDataGoogle(authCode: string): Promise<GoogleUserData> {
    console.log('authCode: ', authCode);

    const googleAccessTokenPayload = {
      code: authCode,
      client_id: process.env.GOOGLE_CLIENT_ID!,
      client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      grant_type: 'authorization_code',
    };

    try {
      // Exchange Auth-code with Access_token
      const googleAccessTokenRes = await axios.post(
        'https://oauth2.googleapis.com/token',
        googleAccessTokenPayload,
        {
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
          },
        },
      );

      // console.log('googleAccessTokenRes: ', googleAccessTokenRes.data);

      if (
        !googleAccessTokenRes.data ||
        !googleAccessTokenRes.data.access_token
      ) {
        throw new InternalServerErrorException('Failed to login with google!');
      }

      // Get Userinfo from google
      const UserInfoRes = await axios.get(
        'https://www.googleapis.com/oauth2/v3/userinfo',
        {
          headers: {
            Authorization: `Bearer ${googleAccessTokenRes.data.access_token}`,
          },
        },
      );

      if (!UserInfoRes.data || !UserInfoRes.data.email) {
        throw new InternalServerErrorException('Failed to login with google!');
      }

      return UserInfoRes.data;
    } catch (error: any) {
      console.log(error);
      throw error;
    }
  }

  async verifySession(session_id: string, user_id: string): Promise<boolean> {
    try {
      const findSession = (await this.redisService.hgetall(
        `sessions:${user_id}`,
      )) as unknown as SessionHash;

      console.log('verifySession-findSession: ', findSession);

      if (
        !findSession ||
        findSession.session_id !== session_id ||
        Number(findSession.status) !== SessionStatus.ACTIVE
      ) {
        return false;
      }

      if (findSession.expiresAt < new Date()) {
        await this.revokeSession(user_id);
        return false;
      }

      return true;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async createSession(user_id: string): Promise<NewSessionResType> {
    const createdSession = randomUUID();

    const [access_token, refresh_token] = await Promise.all([
      this.tokenService.signAccessToken({
        session_id: createdSession,
        user_id: user_id,
      }),
      this.tokenService.signRefreshToken({
        session_id: createdSession,
        user_id: user_id,
      }),
    ]);

    const refresh_token_hashed = await bcrypt.hash(refresh_token, 10);

    //Store session data in redis
    await Promise.all([
      this.redisService.hset(`sessions:${user_id}`, {
        session_id: createdSession,
        user_id: user_id,
        hashedToken: refresh_token_hashed,
        status: SessionStatus.ACTIVE,
        createdAt: new Date(Date.now()),
        expiresAt: new Date(Date.now() + this.REFRESH_TOKEN_TTL_MS),
      }),
      this.redisService.pexpire(
        `sessions:${user_id}`,
        this.REFRESH_TOKEN_TTL_MS,
      ),
      this.gameOpenService.create({
        user_id,
        lastOpenedAt: new Date(Date.now()),
      }),
    ]);

    return {
      session_id: createdSession,
      access_token,
      refresh_token,
    };
  }

  async getUserAccDelReq(user_id: string) {
    try {
      const findReq =
        await this.deleteAccReqService.findPendingByUserId(user_id);

      if (!findReq) {
        return null;
      }

      if (findReq.status === DeleteAccReqStatus.DELETING) {
        throw new NotFoundException('User do not found!');
      }

      //once user login after requested to delete account, request will be cancelled.
      await this.deleteAccReqService.updateById(String(findReq._id), {
        status: DeleteAccReqStatus.CANCELLED,
        cancelledAt: new Date(Date.now()),
      });
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  // auth apis
  // async singupWithEmail(createUserDto: EmailSignupDto) {
  //   try {
  //     // Create user
  //     await this.userService.create({
  //       authType: AuthType.EMAIL,
  //       authId: createUserDto.email,
  //       password: createUserDto.password,
  //       firstName: createUserDto.first_name,
  //       lastName: createUserDto.last_name,
  //     });

  //     return {
  //       message: 'You have signed up successfully',
  //     };
  //   } catch (error) {
  //     console.log('error: ', error);
  //     throw error;
  //   }
  // }

  // async singupWithGoogle(authCode: string) {
  //   try {
  //     // Login with GOOGLE with id_token
  //     // const client = new OAuth2Client();
  //     // const token = await client.verifyIdToken({
  //     //   idToken: id_token,
  //     //   audience: process.env.GOOGLE_CLIENT_ID!,
  //     // });
  //     // const payload = token.getPayload();
  //     // console.log('GoogleUserData: ', payload);
  //     // return { ok: true };

  //     const userData = await this.getUserDataGoogle(authCode);

  //     let findUser = await this.userService.findByAuthId(userData.id);

  //     if (findUser) {
  //       throw new BadRequestException('User is already registered!');
  //     }

  //     // Create user
  //     const created = await this.userService.create({
  //       authType: AuthType.GOOGLE,
  //       authId: userData.id,
  //       firstName: userData.first_name,
  //       lastName: userData.last_name,
  //       picture: userData.picture,
  //     });

  //     const playerRankData = await this.playerRankService.findByRank(
  //       created.rank,
  //       Language.ENGLISH,
  //     );

  //     const currLevel = await this.playerLevelService.getPlayerLevelInfo(
  //       created.level,
  //     );

  //     const xpFillImage_Percentage =
  //       (created.totalXp - currLevel.requiredXp) /
  //       (created.levelTarget - currLevel.requiredXp);

  //     const { access_token, refresh_token } = await this.createSession(
  //       created.id,
  //     );

  //     let data: UserDocType = {
  //       id: created.id,
  //       first_name: created.firstName,
  //       last_name: created.lastName,
  //       picture: created.picture,
  //       avatar_id: created.avatarId,
  //       totalCoins: created.totalCoins,
  //       totalTickets: created.totalTickets,
  //       totalXp: created.totalXp,
  //       totalDriftScore: created.totalDriftScore,
  //       rank_text: playerRankData.displayName as string,
  //       rank_id: created.rank,
  //       level: created.level,
  //       level_target: created.levelTarget,
  //       currentBase_XP: currLevel.requiredXp,
  //       xpFillImage_Percentage: Math.round(xpFillImage_Percentage * 100) / 100,
  //       tutorial_progress: created.tutorialProgress,
  //       live_status: created.liveStatus,
  //     };

  //     return {
  //       message: 'You have logged in successfully',
  //       data,
  //       access_token,
  //       refresh_token,
  //     };
  //   } catch (error) {
  //     console.log('error: ', error);
  //     throw error;
  //   }
  // }

  async loginWithGoogle(
    googleLoginDto: GoogleLoginDto,
  ): Promise<LoginUserRes | any> {
    try {
      let findUser: FindByIdFullUserType | null = null,
        newUser: UserDocument = {} as UserDocument,
        newUserRankText: string = '',
        userLang: Language = Language.ENGLISH;

      const userData = await this.getUserDataGoogle(googleLoginDto.auth_code);

      const findUserAuthProvider =
        await this.userAuthProviderService.findByAuthTypeAndAuthId(
          AuthType.GOOGLE,
          userData.sub,
        );

      if (!findUserAuthProvider) {
        // Create new user and get player rank
        newUser = await this.userService.create({
          firstName: userData.given_name,
          lastName: userData.family_name ?? undefined,
          picture: userData.picture,
          primaryPlatform: googleLoginDto.primaryPlatform,
        });

        const [_, playerRankData] = await Promise.all([
          this.userAuthProviderService.create({
            userId: String(newUser._id),
            authType: AuthType.GOOGLE,
            authId: userData.sub,
            email: userData.email ?? null,
            metaData: {
              picture: userData.picture ?? null,
              firstName: userData.given_name,
              lastName: userData.family_name ?? undefined,
              name: userData.name,
            },
          }),
          this.playerRankService.findByRank(newUser.rank, Language.ENGLISH),
        ]);

        newUserRankText = playerRankData.displayName as string;
      } else {
        findUser = await this.userService.findByIdFullDoc(
          String(findUserAuthProvider.userId),
        );

        if (findUser.accStatus !== UserAccStatus.ACTIVE) {
          throw new BadRequestException('User account is not active!');
        }

        const [getUserLang, _] = await Promise.all([
          this.gameSettingService.getUserLang(String(findUser._id)),
          this.getUserAccDelReq(String(findUser._id)),
        ]);
        userLang = getUserLang;
      }

      if (!findUser && !newUser) {
        throw new InternalServerErrorException(
          'Something went wrong in signup!',
        );
      }

      const [{ access_token, refresh_token }, currLevel] = await Promise.all([
        this.createSession(findUser ? String(findUser._id) : newUser.id),
        this.playerLevelService.getPlayerLevelInfo(
          findUser?.level ?? newUser.level,
        ),
      ]);

      const xpFillImage_Percentage =
        ((findUser?.totalXp ?? newUser.totalXp) - currLevel.requiredXp) /
        ((findUser?.levelTarget ?? newUser.levelTarget) - currLevel.requiredXp);

      let data: UserDocType = {
        id: findUser ? String(findUser._id) : newUser.id,
        first_name: findUser ? findUser.firstName : newUser.firstName,
        last_name: findUser ? findUser.lastName : newUser.lastName,
        picture: findUser ? findUser.picture : newUser.picture,
        avatar_id: findUser ? findUser.avatarId : newUser.avatarId,
        totalCoins: findUser ? findUser.totalCoins : newUser.totalCoins,
        totalTickets: findUser ? findUser.totalTickets : newUser.totalTickets,
        totalXp: findUser ? findUser.totalXp : newUser.totalXp,
        totalDriftScore: findUser
          ? findUser.totalDriftScore
          : newUser.totalDriftScore,
        rank_text: findUser ? findUser.rankText : newUserRankText,
        rank_id: findUser ? findUser.rank : newUser.rank,
        level: findUser ? findUser.level : newUser.level,
        level_target: findUser ? findUser.levelTarget : newUser.levelTarget,
        currentBase_XP: findUser
          ? currLevel.requiredXp
          : Number(process.env.LEVEL_BASE_XP!),
        xpFillImage_Percentage: findUser
          ? Math.round(xpFillImage_Percentage * 100) / 100
          : 0,
        tutorial_progress: findUser
          ? findUser.tutorialProgress
          : newUser.tutorialProgress,
        live_status: findUser ? findUser.liveStatus : newUser.liveStatus,
      };

      return {
        message: 'You have logged in successfully',
        data,
        access_token,
        refresh_token,
      };
    } catch (error: any) {
      console.log('error: ', error.message);
      throw new InternalServerErrorException(error.message);
    }
  }

  // async loginWithEmail(emailLoginDto: EmailLoginDto): Promise<LoginUserRes> {
  //   // console.log('emailLoginDto: ', emailLoginDto);
  //   try {
  //     let findUser = await this.userService.findByAuthId(
  //       emailLoginDto.email,
  //       false,
  //     );

  //     if (!findUser) {
  //       throw new NotFoundException('User is not registered!');
  //     }

  //     // console.log('findUser.data: ', findUser.data);

  //     if (findUser.accStatus !== UserAccStatus.ACTIVE) {
  //       throw new BadRequestException('User account is not active');
  //     }

  //     //check it user has account deletion request
  //     await this.getUserAccDelReq(String(findUser._id));

  //     if (!findUser.password) {
  //       throw new BadRequestException(
  //         'You have not set any password, try login with other options!',
  //       );
  //     }

  //     // check password here
  //     const isMatch = await bcrypt.compare(
  //       emailLoginDto.password,
  //       findUser.password,
  //     );

  //     // console.log('isMatch: ', isMatch);

  //     if (!isMatch) {
  //       throw new UnauthorizedException('Incorrect credentials!');
  //     }

  //     const { access_token, refresh_token } = await this.createSession(
  //       String(findUser._id),
  //     );

  //     let data: UserDocType = {
  //       id: String(findUser._id),
  //       first_name: findUser.firstName,
  //       last_name: findUser.lastName,
  //       picture: findUser.picture,
  //       avatar_id: findUser.avatarId,
  //       totalCoins: findUser.totalCoins,
  //       totalTickets: findUser.totalTickets,
  //       totalXp: findUser.totalXp,
  //       totalDriftScore: findUser.totalDriftScore,
  //       rank_text: findUser.rankText,
  //       rank_id: findUser.rank,
  //       level: findUser.level,
  //       level_target: findUser.levelTarget,
  //       currentBase_XP: findUser.currentBaseXP,
  //       xpFillImage_Percentage: findUser.xpFillImagePercentage,
  //       tutorial_progress: findUser.tutorialProgress,
  //       live_status: findUser.liveStatus,
  //     };

  //     // console.log('data: ', data);

  //     return {
  //       message: 'You have logged in successfully',
  //       data,
  //       access_token,
  //       refresh_token,
  //     };
  //   } catch (error) {
  //     console.log('error: ', error);
  //     throw error;
  //   }
  // }

  async getFacebookProfile(token: string) {
    try {
      const profileRes = await axios.get(
        `https://graph.facebook.com/v20.0/me?access_token=${token}&fields=id,name,first_name,last_name,email,picture`,
      );

      return profileRes.data;
    } catch (error: any) {
      console.log(
        error &&
          error.response &&
          error.response.data &&
          error.response.data.error
          ? error.response.data.error.message
          : error,
      );

      throw new HttpException(
        error &&
          error.response &&
          error.response.data &&
          error.response.data.error
          ? error.response.data.error.message
          : 'Failed to login with facebook!',
        error.status,
      );
    }
  }

  async loginWithFacebook(
    facebookLoginDto: FacebookLoginDto,
  ): Promise<LoginUserRes> {
    try {
      let findUser: FindByIdFullUserType | null = null,
        newUser: UserDocument = {} as UserDocument,
        newUserRankText: string = '';

      const userFbProfile = await this.getFacebookProfile(
        facebookLoginDto.access_token,
      );

      console.log('userFbProfile: ', userFbProfile);

      const findUserAuthProvider =
        await this.userAuthProviderService.findByAuthTypeAndAuthId(
          AuthType.FACEBOOK,
          userFbProfile.id,
        );

      if (!findUserAuthProvider) {
        newUser = await this.userService.create({
          firstName: userFbProfile.first_name,
          lastName: userFbProfile.last_name,
          picture: userFbProfile.picture?.data?.url ?? null,
          primaryPlatform: facebookLoginDto.primaryPlatform,
        });

        const [_, playerRankData] = await Promise.all([
          this.userAuthProviderService.create({
            userId: String(newUser._id),
            authType: AuthType.FACEBOOK,
            authId: userFbProfile.id,
            email: userFbProfile.email ?? null,
            metaData: {
              picture: userFbProfile.picture?.data?.url ?? null,
              firstName: userFbProfile.first_name,
              lastName: userFbProfile.last_name,
              name: userFbProfile.name,
            },
          }),
          this.playerRankService.findByRank(newUser.rank, Language.ENGLISH),
        ]);

        newUserRankText = playerRankData.displayName as string;
      } else {
        findUser = await this.userService.findByIdFullDoc(
          String(findUserAuthProvider.userId),
        );

        if (findUser.accStatus !== UserAccStatus.ACTIVE) {
          throw new BadRequestException('User account is not active');
        }

        await this.getUserAccDelReq(String(findUser._id));
      }

      if (!findUser && !newUser) {
        throw new InternalServerErrorException(
          'Something went wrong in signup!',
        );
      }

      const [{ access_token, refresh_token }, currLevel] = await Promise.all([
        this.createSession(findUser ? String(findUser._id) : newUser.id),
        this.playerLevelService.getPlayerLevelInfo(
          findUser?.level ?? newUser.level,
        ),
      ]);

      const xpFillImage_Percentage =
        ((findUser?.totalXp ?? newUser.totalXp) - currLevel.requiredXp) /
        ((findUser?.levelTarget ?? newUser.levelTarget) - currLevel.requiredXp);

      let data: UserDocType = {
        id: findUser ? String(findUser._id) : newUser.id,
        first_name: findUser ? findUser.firstName : newUser.firstName,
        last_name: findUser ? findUser.lastName : newUser.lastName,
        picture: findUser ? findUser.picture : newUser.picture,
        avatar_id: findUser ? findUser.avatarId : newUser.avatarId,
        totalCoins: findUser ? findUser.totalCoins : newUser.totalCoins,
        totalTickets: findUser ? findUser.totalTickets : newUser.totalTickets,
        totalXp: findUser ? findUser.totalXp : newUser.totalXp,
        totalDriftScore: findUser
          ? findUser.totalDriftScore
          : newUser.totalDriftScore,
        rank_text: findUser ? findUser.rankText : newUserRankText,
        rank_id: findUser ? findUser.rank : newUser.rank,
        level: findUser ? findUser.level : newUser.level,
        level_target: findUser ? findUser.levelTarget : newUser.levelTarget,
        currentBase_XP: currLevel.requiredXp,
        xpFillImage_Percentage: Math.round(xpFillImage_Percentage * 100) / 100,
        tutorial_progress: findUser
          ? findUser.tutorialProgress
          : newUser.tutorialProgress,
        live_status: findUser ? findUser.liveStatus : newUser.liveStatus,
      };

      return {
        message: 'You have logged in successfully',
        data,
        access_token,
        refresh_token,
      };
    } catch (error) {
      console.log('error: ', error);
      throw error;
    }
  }

  async revokeSession(user_id: string): Promise<void> {
    const findSocketId = await this.redisService.hget(
      `sessions:${user_id}`,
      'socket_id',
    );

    if (findSocketId) {
      const targetSocketInst = this.socketGateway.connectedSockets.get(
        findSocketId as string,
      );

      if (targetSocketInst) {
        targetSocketInst.disconnect(true);
      }
    }

    await Promise.all([
      this.userService.updateById(user_id, {
        liveStatus: UserLiveStatus.OFFLINE,
      }),
      this.redisService.del(`sessions:${user_id}`),
    ]);
  }

  async logout(user_id: string) {
    try {
      await this.revokeSession(user_id);

      return {
        message: 'User logout successfully',
      };
    } catch (error) {
      console.log('error: ', error);
      throw error;
    }
  }

  async refreshToken(refresh_token: string): Promise<LoginUserRes> {
    try {
      const tokenDecoded =
        await this.tokenService.verifyRefreshToken(refresh_token);

      if (!tokenDecoded || !tokenDecoded.session_id || !tokenDecoded.user_id) {
        throw new UnauthorizedException();
      }

      const isValidSession = await this.verifySession(
        tokenDecoded.session_id,
        tokenDecoded.user_id,
      );

      if (!isValidSession) {
        throw new UnauthorizedException(
          'No active session, please login again!',
        );
      }

      const findSession = (await this.redisService.hgetall(
        `sessions:${tokenDecoded.user_id}`,
      )) as unknown as SessionHash;

      const isMatch = await bcrypt.compare(
        refresh_token,
        findSession.hashedToken,
      );

      if (!isMatch) {
        console.warn(
          `Refresh token reuse detected for user: ${tokenDecoded.user_id}`,
        );
        await this.revokeSession(tokenDecoded.user_id);
        throw new UnauthorizedException('Invalid refresh token!');
      }

      const findUser = await this.userService.findByIdFullDoc(
        findSession.user_id,
      );

      const [new_access_token, new_refresh_token, currLevel, _, __] =
        await Promise.all([
          this.tokenService.signAccessToken({
            session_id: tokenDecoded.session_id,
            user_id: tokenDecoded.user_id,
          }),
          this.tokenService.signRefreshToken({
            session_id: tokenDecoded.session_id,
            user_id: tokenDecoded.user_id,
          }),
          this.playerLevelService.getPlayerLevelInfo(findUser.level),
          //check it user has account deletion request
          this.getUserAccDelReq(String(findUser._id)),
          //Update user game log
          this.gameOpenService.create({
            user_id: String(findUser._id),
            lastOpenedAt: new Date(Date.now()),
          }),
        ]);

      const new_refresh_token_hashed = await bcrypt.hash(new_refresh_token, 10);

      //Store session data in redis
      await this.redisService.hset(`sessions:${tokenDecoded.user_id}`, {
        hashedToken: new_refresh_token_hashed,
        expiresAt: new Date(Date.now() + this.REFRESH_TOKEN_TTL_MS),
      });

      await this.redisService.pexpire(
        `sessions:${tokenDecoded.user_id}`,
        this.REFRESH_TOKEN_TTL_MS,
      );

      const xpFillImage_Percentage =
        (findUser.totalXp - currLevel.requiredXp) /
        (findUser.levelTarget - currLevel.requiredXp);

      let data: UserDocType = {
        id: String(findUser._id),
        first_name: findUser.firstName,
        last_name: findUser.lastName,
        picture: findUser.picture,
        avatar_id: findUser.avatarId,
        totalCoins: findUser.totalCoins,
        totalTickets: findUser.totalTickets,
        totalXp: findUser.totalXp,
        totalDriftScore: findUser.totalDriftScore,
        rank_text: findUser.rankText,
        rank_id: findUser.rank,
        level: findUser.level,
        level_target: findUser.levelTarget,
        currentBase_XP: currLevel.requiredXp,
        xpFillImage_Percentage: Math.round(xpFillImage_Percentage * 100) / 100,
        tutorial_progress: findUser.tutorialProgress,
        live_status: findUser.liveStatus,
      };

      return {
        message: 'You have logged in successfully',
        data,
        access_token: new_access_token,
        refresh_token: new_refresh_token,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async loginAsGuest(guestLoginDto: GuestLoginDto): Promise<LoginUserRes> {
    try {
      let findUser: FindByIdFullUserType | null = null,
        newUser: UserDocument = {} as UserDocument,
        newUserRankText: string = '';

      const findUserAuthProvider =
        await this.userAuthProviderService.findByAuthTypeAndAuthId(
          AuthType.GUEST,
          guestLoginDto.auth_id,
        );

      if (!findUserAuthProvider) {
        newUser = await this.userService.create({
          firstName: `Guest_${Math.floor(Math.random() * 10000)}`,
          primaryPlatform: guestLoginDto.primaryPlatform,
        });

        const [_, playerRankData] = await Promise.all([
          this.userAuthProviderService.create({
            userId: String(newUser._id),
            authType: AuthType.GUEST,
            authId: guestLoginDto.auth_id,
          }),
          this.playerRankService.findByRank(newUser.rank, Language.ENGLISH),
        ]);

        newUserRankText = playerRankData.displayName as string;
      } else {
        findUser = await this.userService.findByIdFullDoc(
          String(findUserAuthProvider.userId),
        );

        if (findUser.accStatus !== UserAccStatus.ACTIVE) {
          throw new BadRequestException('User account is not active');
        }

        await this.getUserAccDelReq(String(findUser._id));
      }

      if (!findUser && !newUser) {
        throw new InternalServerErrorException(
          'Something went wrong in signup!',
        );
      }

      const [{ access_token, refresh_token }, currLevel] = await Promise.all([
        this.createSession(findUser ? String(findUser._id) : newUser.id),
        this.playerLevelService.getPlayerLevelInfo(
          findUser?.level ?? newUser.level,
        ),
      ]);

      const xpFillImage_Percentage =
        ((findUser?.totalXp ?? newUser.totalXp) - currLevel.requiredXp) /
        ((findUser?.levelTarget ?? newUser.levelTarget) - currLevel.requiredXp);

      let data: UserDocType = {
        id: findUser ? String(findUser._id) : newUser.id,
        first_name: findUser ? findUser.firstName : newUser.firstName,
        last_name: findUser ? findUser.lastName : newUser.lastName,
        picture: findUser ? findUser.picture : newUser.picture,
        avatar_id: findUser ? findUser.avatarId : newUser.avatarId,
        totalCoins: findUser ? findUser.totalCoins : newUser.totalCoins,
        totalTickets: findUser ? findUser.totalTickets : newUser.totalTickets,
        totalXp: findUser ? findUser.totalXp : newUser.totalXp,
        totalDriftScore: findUser
          ? findUser.totalDriftScore
          : newUser.totalDriftScore,
        rank_text: findUser ? findUser.rankText : newUserRankText,
        rank_id: findUser ? findUser.rank : newUser.rank,
        level: findUser ? findUser.level : newUser.level,
        level_target: findUser ? findUser.levelTarget : newUser.levelTarget,
        currentBase_XP: currLevel.requiredXp,
        xpFillImage_Percentage: Math.round(xpFillImage_Percentage * 100) / 100,
        tutorial_progress: findUser
          ? findUser.tutorialProgress
          : newUser.tutorialProgress,
        live_status: findUser ? findUser.liveStatus : newUser.liveStatus,
      };

      return {
        message: 'You have logged in successfully',
        data,
        access_token,
        refresh_token,
      };
    } catch (error) {
      console.log('error: ', error);
      throw error;
    }
  }

  async linkAuthProvider(
    userId: string,
    linkAuthProviderDto: LinkAuthProviderDto,
  ) {
    try {
      const { authType, access_token, auth_code } = linkAuthProviderDto;

      if (authType === AuthType.GUEST) {
        throw new NotFoundException('Guest account cannot be linked');
      }

      const findUser = await this.userService.findByIdFullDoc(userId);

      if (findUser.accStatus !== UserAccStatus.ACTIVE) {
        throw new BadRequestException('User account is not active');
      }

      const existingUserProviders =
        await this.userAuthProviderService.findByUserIdAndAuthType(
          userId,
          authType,
        );

      const hasAuthType = existingUserProviders
        ? existingUserProviders.authType === authType
        : false;

      if (hasAuthType) {
        throw new BadRequestException(
          'Auth provider of this type already linked to user account',
        );
      }

      let authId: string;
      let email: string | null = null;
      let metaData: Record<string, any> = {};

      if (authType === AuthType.GOOGLE) {
        if (!auth_code) {
          throw new BadRequestException('Google auth code is required');
        }

        const userData = await this.getUserDataGoogle(auth_code);
        authId = userData.sub;
        email = userData.email ?? null;
        metaData = {
          picture: userData.picture ?? null,
          firstName: userData.given_name,
          lastName: userData.family_name ?? undefined,
          name: userData.name,
        };
      } else if (authType === AuthType.FACEBOOK) {
        if (!access_token) {
          throw new BadRequestException('Facebook token is required');
        }

        const userFbProfile = await this.getFacebookProfile(access_token);
        authId = userFbProfile.id;
        email = userFbProfile.email ?? null;
        metaData = {
          picture: userFbProfile.picture?.data?.url ?? null,
          firstName: userFbProfile.first_name,
          lastName: userFbProfile.last_name,
          name: userFbProfile.name,
        };
      } else {
        throw new BadRequestException(
          'Auth provider type is not supported for linking',
        );
      }

      const existingAuthProvider =
        await this.userAuthProviderService.findByAuthTypeAndAuthId(
          authType,
          authId,
        );

      if (existingAuthProvider) {
        throw new BadRequestException(
          'This auth provider is already linked to another account',
        );
      }

      await this.userAuthProviderService.create({
        userId,
        authType,
        authId,
        email,
        metaData,
      });

      //disable guest auth provider if it is active
      const getUserGuestAuthProvider =
        await this.userAuthProviderService.findByUserIdAndAuthType(
          userId,
          AuthType.GUEST,
        );

      if (
        getUserGuestAuthProvider &&
        getUserGuestAuthProvider.status === AuthProviderStatus.ACTIVE
      ) {
        await this.userAuthProviderService.updateById(
          String(getUserGuestAuthProvider._id),
          {
            status: AuthProviderStatus.DISABLED,
          },
        );
      }

      return {
        message: 'Auth provider linked successfully',
      };
    } catch (error) {
      console.log('error: ', error);
      throw error;
    }
  }

  async unlinkAuthProvider(userId: string, authType: AuthType) {
    try {
      if (authType === AuthType.GUEST) {
        throw new BadRequestException('Guest account cannot be unlinked');
      }

      const findUser = await this.userService.findByIdFullDoc(userId);

      if (findUser.accStatus !== UserAccStatus.ACTIVE) {
        throw new BadRequestException('User account is not active');
      }

      const existingUserProviders =
        await this.userAuthProviderService.findByUserId(userId);

      if (existingUserProviders && existingUserProviders.length < 2) {
        throw new BadRequestException('At least one auth provider is required');
      }

      const existingAuthProvider =
        existingUserProviders.find(
          (provider) => provider.authType === authType,
        ) ?? undefined;

      if (
        !existingAuthProvider ||
        existingAuthProvider.status !== AuthProviderStatus.ACTIVE
      ) {
        throw new BadRequestException('Auth provider not found or not active');
      }

      //disable guest auth provider if it is active
      // await this.userAuthProviderService.updateById(
      //   String(existingAuthProvider._id),
      //   {
      //     status: AuthProviderStatus.UNLINKED,
      //   },
      // );

      //delete auth provider document
      await this.userAuthProviderService.deleteById(
        String(existingAuthProvider._id),
      );

      return {
        message: 'Auth provider unlinked successfully',
      };
    } catch (error) {
      console.log('error: ', error);
      throw error;
    }
  }
}
