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
  LoginUserRes,
  NewSessionResType,
  SessionHash,
  SessionStatus,
} from './types/auth.type';
import {
  AuthType,
  UserAccStatus,
  UserDocument,
  UserLiveStatus,
} from '../user/schemas/user.schema';
import { EmailLoginDto } from './dto/emailLogin.dto';
import * as bcrypt from 'bcrypt';
import { randomUUID } from 'crypto';
import { UserDocType } from '../user/types/user.type';
import { EmailSignupDto } from './dto/emailSignup.dto';
import { PlayerlevelService } from '../playerlevel/playerlevel.service';
import { GuestLoginDto } from './dto/guestLogin.dto';
import { DeleteAccReqService } from '../delete-acc-req/delete-acc-req.service';
import { DeleteAccReqStatus } from '../delete-acc-req/schema/delete-acc-req.schema';
import { PlayerRankService } from '../player-rank/player-rank.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { RedisService } from '../redis/redis.service';
import { GameOpenService } from '../game-open/game-open.service';
import { SocketGateway } from '@/common/gateway/socket.gateway';
import { OAuth2Client } from 'google-auth-library';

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
  ) {}

  private readonly REFRESH_TOKEN_TTL_MS = 4 * 60 * 60 * 1000;

  // auth helper functions
  async getUserDataGoogle(authCode: string) {
    const googleAccessTokenPayload = {
      code: authCode,
      client_id: process.env.GOOGLE_CLIENT_ID!,
      client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      redirect_uri: 'postmessage',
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

      // console.log('UserInfoRes: ', UserInfoRes.data);

      return UserInfoRes.data;
    } catch (error) {
      console.log('error: ', error);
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

      console.log(
        'verifySession-expiresAt: ',
        findSession.expiresAt < new Date(),
        findSession.expiresAt.toLocaleString(),
        new Date(),
      );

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

    const access_token = await this.tokenService.signAccessToken({
      session_id: createdSession,
      user_id: user_id,
    });

    const refresh_token = await this.tokenService.signRefreshToken({
      session_id: createdSession,
      user_id: user_id,
    });

    const refresh_token_hashed = await bcrypt.hash(refresh_token, 10);

    //Store session data in redis
    await this.redisService.hset(`sessions:${user_id}`, {
      session_id: createdSession,
      user_id: user_id,
      hashedToken: refresh_token_hashed,
      status: SessionStatus.ACTIVE,
      createdAt: new Date(Date.now()),
      expiresAt: new Date(Date.now() + this.REFRESH_TOKEN_TTL_MS),
    });

    await this.redisService.pexpire(
      `sessions:${user_id}`,
      this.REFRESH_TOKEN_TTL_MS,
    );

    //Update user game log
    await this.gameOpenService.create({
      user_id,
      lastOpenedAt: new Date(Date.now()),
    });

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
  async singupWithEmail(createUserDto: EmailSignupDto) {
    try {
      // Create user
      const createUserRes = await this.userService.create({
        authType: AuthType.EMAIL,
        authId: createUserDto.email,
        password: createUserDto.password,
        firstName: createUserDto.first_name,
        lastName: createUserDto.last_name,
      });

      // console.log('createUserRes: ', createUserRes);

      return {
        message: 'You have signed up successfully',
      };
    } catch (error) {
      console.log('error: ', error);
      throw error;
    }
  }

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

  async loginWithGoogle(authCode: string): Promise<LoginUserRes | any> {
    try {
      let newUser: UserDocument = {} as UserDocument;
      let newUserRankText: string = '';

      const userData = await this.getUserDataGoogle(authCode);

      const findUser = await this.userService.findByAuthId(userData.id);

      if (!findUser) {
        // return await this.singupWithGoogle(authCode);

        // Create user
        newUser = await this.userService.create({
          authType: AuthType.GOOGLE,
          authId: userData.id,
          firstName: userData.first_name,
          lastName: userData.last_name,
          picture: userData.picture,
        });

        const playerRankData = await this.playerRankService.findByRank(
          newUser.rank,
          Language.ENGLISH,
        );

        newUserRankText = playerRankData.displayName as string;
      } else {
        if (findUser.accStatus !== UserAccStatus.ACTIVE) {
          throw new BadRequestException('User account is not active!');
        }

        //check it user has account deletion request
        await this.getUserAccDelReq(String(findUser._id));
      }

      if (!findUser && !newUser) {
        throw new InternalServerErrorException(
          'Something went wrong in signup!',
        );
      }

      const { access_token, refresh_token } = await this.createSession(
        findUser ? String(findUser._id) : newUser.id,
      );

      let data: UserDocType = {
        id: findUser ? String(findUser._id) : newUser.id,
        first_name: findUser ? findUser.firstName : newUser.firstName,
        last_name: findUser ? findUser.lastName : newUser.lastName,
        picture: findUser ? findUser.picture : newUser.picture,
        avatar_id: findUser ? findUser.avatarId : newUser.avatarId,
        totalCoins: findUser ? findUser.totalCoins : newUser.totalCoins,
        totalTickets: findUser
          ? findUser.totalTickets
          : newUser.totalDriftScore,
        totalXp: findUser ? findUser.totalXp : newUser.totalXp,
        totalDriftScore: findUser
          ? findUser.totalDriftScore
          : newUser.totalDriftScore,
        rank_text: findUser ? findUser.rankText : newUserRankText,
        rank_id: findUser ? findUser.rank : newUser.rank,
        level: findUser ? findUser.level : newUser.level,
        level_target: findUser ? findUser.levelTarget : newUser.levelTarget,
        currentBase_XP: findUser
          ? findUser.currentBaseXP
          : Number(process.env.LEVEL_BASE_XP!),
        xpFillImage_Percentage: findUser ? findUser.xpFillImagePercentage : 0,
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

  async loginWithEmail(emailLoginDto: EmailLoginDto): Promise<LoginUserRes> {
    // console.log('emailLoginDto: ', emailLoginDto);
    try {
      let findUser = await this.userService.findByAuthId(
        emailLoginDto.email,
        false,
      );

      if (!findUser) {
        throw new NotFoundException('User is not registered!');
      }

      // console.log('findUser.data: ', findUser.data);

      if (findUser.accStatus !== UserAccStatus.ACTIVE) {
        throw new BadRequestException('User account is not active');
      }

      //check it user has account deletion request
      await this.getUserAccDelReq(String(findUser._id));

      if (!findUser.password) {
        throw new BadRequestException(
          'You have not set any password, try login with other options!',
        );
      }

      // check password here
      const isMatch = await bcrypt.compare(
        emailLoginDto.password,
        findUser.password,
      );

      // console.log('isMatch: ', isMatch);

      if (!isMatch) {
        throw new UnauthorizedException('Incorrect credentials!');
      }

      const { access_token, refresh_token } = await this.createSession(
        String(findUser._id),
      );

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
        currentBase_XP: findUser.currentBaseXP,
        xpFillImage_Percentage: findUser.xpFillImagePercentage,
        tutorial_progress: findUser.tutorialProgress,
        live_status: findUser.liveStatus,
      };

      // console.log('data: ', data);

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

  async getFacebookProfile(token: string) {
    try {
      const profileRes = await axios.get(
        `https://graph.facebook.com/v20.0/me?access_token=${token}&fields=id,name,first_name,last_name,email,picture`,
      );

      // console.log('getFacebookProfile 1: ', profileRes.data);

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

  async loginWithFacebook(token: string): Promise<LoginUserRes> {
    try {
      const userFbProfile = await this.getFacebookProfile(token);

      // console.log('userFbProfile: ', userFbProfile);

      let findUser = await this.userService.findByAuthId(
        userFbProfile.id,
        true,
      );

      if (!findUser) {
        // Create user
        await this.userService.create({
          authType: AuthType.FACEBOOK,
          authId: userFbProfile.id,
        });

        findUser = await this.userService.findByAuthId(userFbProfile.id, true);

        if (!findUser) {
          throw new InternalServerErrorException(
            'Error occured while creating User!',
          );
        }
      }

      if (findUser.accStatus !== UserAccStatus.ACTIVE) {
        throw new BadRequestException('User account is not active');
      }

      //check it user has account deletion request
      await this.getUserAccDelReq(String(findUser._id));

      const { access_token, refresh_token } = await this.createSession(
        String(findUser._id),
      );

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
        currentBase_XP: findUser.currentBaseXP,
        xpFillImage_Percentage: findUser.xpFillImagePercentage,
        tutorial_progress: findUser.tutorialProgress,
        live_status: findUser.liveStatus,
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

    await this.userService.updateById(user_id, {
      liveStatus: UserLiveStatus.OFFLINE,
    });

    await this.redisService.del(`sessions:${user_id}`);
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

      //check it user has account deletion request
      await this.getUserAccDelReq(String(findUser._id));

      const new_access_token = await this.tokenService.signAccessToken({
        session_id: tokenDecoded.session_id,
        user_id: tokenDecoded.user_id,
      });

      const new_refresh_token = await this.tokenService.signRefreshToken({
        session_id: tokenDecoded.session_id,
        user_id: tokenDecoded.user_id,
      });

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

      const currLevel = await this.playerLevelService.getPlayerLevelInfo(
        findUser.level,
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

      //Update user game log
      await this.gameOpenService.create({
        user_id: String(findUser._id),
        lastOpenedAt: new Date(Date.now()),
      });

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

  async createAndLoginAsGuest(authId: string): Promise<LoginUserRes> {
    try {
      // Create user
      const createGuestUser = await this.userService.create({
        authType: AuthType.GUEST,
        authId: authId,
        firstName: `Guest_${Math.floor(Math.random() * 10000)}`,
      });

      const playerRankData = await this.playerRankService.findByRank(
        createGuestUser.rank,
        Language.ENGLISH,
      );

      const currLevel = await this.playerLevelService.getPlayerLevelInfo(
        createGuestUser.level,
      );

      const xpFillImage_Percentage =
        (createGuestUser.totalXp - currLevel.requiredXp) /
        (createGuestUser.levelTarget - currLevel.requiredXp);

      const { access_token, refresh_token } = await this.createSession(
        createGuestUser.id,
      );

      let data: UserDocType = {
        id: createGuestUser.id,
        first_name: createGuestUser.firstName,
        last_name: createGuestUser.lastName,
        picture: createGuestUser.picture,
        avatar_id: createGuestUser.avatarId,
        totalCoins: createGuestUser.totalCoins,
        totalTickets: createGuestUser.totalTickets,
        totalXp: createGuestUser.totalXp,
        totalDriftScore: createGuestUser.totalDriftScore,
        rank_text: playerRankData.displayName as string,
        rank_id: createGuestUser.rank,
        level: createGuestUser.level,
        level_target: createGuestUser.levelTarget,
        currentBase_XP: currLevel.requiredXp,
        xpFillImage_Percentage: Math.round(xpFillImage_Percentage * 100) / 100,
        tutorial_progress: createGuestUser.tutorialProgress,
        live_status: createGuestUser.liveStatus,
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

  async loginAsGuest(guestLoginDto: GuestLoginDto): Promise<LoginUserRes> {
    try {
      let findUser = await this.userService.findByAuthId(guestLoginDto.auth_id);

      if (!findUser) {
        return await this.createAndLoginAsGuest(guestLoginDto.auth_id);
      }

      if (findUser.accStatus !== UserAccStatus.ACTIVE) {
        throw new BadRequestException('User account is not active');
      }

      const [_, session] = await Promise.all([
        await this.getUserAccDelReq(String(findUser._id)),
        await this.createSession(String(findUser._id)),
      ]);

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
        currentBase_XP: findUser.currentBaseXP,
        xpFillImage_Percentage: findUser.xpFillImagePercentage,
        tutorial_progress: findUser.tutorialProgress,
        live_status: findUser.liveStatus,
      };

      return {
        message: 'You have logged in successfully',
        data,
        access_token: session.access_token,
        refresh_token: session.refresh_token,
      };
    } catch (error) {
      console.log('error: ', error);
      throw error;
    }
  }
}
