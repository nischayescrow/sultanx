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
import { OAuth2Client } from 'google-auth-library';
import appleSignin from 'apple-signin-auth';
import { UserService } from '../user/user.service';
import { TokenService } from './token.service';
import {
  AppleUserData,
  GoogleUserData,
  LoginUserRes,
  RefreshTokenRes,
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
import { createHash, randomInt, randomUUID, timingSafeEqual } from 'crypto';
import { customAlphabet } from 'nanoid';
import { FindByIdFullUserType, UserDocType } from '../user/types/user.type';
import { PlayerlevelService } from '../playerlevel/playerlevel.service';
import {
  AppleLoginDto,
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
import { SocketService } from '@/modules/socket/socket.service';
import { UserAuthProviderService } from '../user-auth-provider/user-auth-provider.service';
import {
  AuthProviderStatus,
  AuthType,
} from '../user-auth-provider/schemas/user-auth-provider.schema';
import { GameSettingService } from '../game-setting/game-setting.service';
import { PlayerInventoryService } from '../player-inventory/player-inventory.service';
import { UserDailyRewardService } from '../daily-reward/userDailyRewardService.service';
import {
  parseLanguage,
  setContextLang,
} from '@/common/request-context/request-context';

const nanoIdAlnum = customAlphabet(
  '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz',
  8,
);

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
    @Inject(forwardRef(() => SocketService))
    private readonly socketService: SocketService,
    private readonly userAuthProviderService: UserAuthProviderService,
    private readonly gameSettingService: GameSettingService,
    @Inject(forwardRef(() => UserDailyRewardService))
    private readonly userDailyRewardService: UserDailyRewardService,
    @Inject(forwardRef(() => PlayerInventoryService))
    private readonly playerInventoryService: PlayerInventoryService,
  ) {}

  private readonly REFRESH_TOKEN_TTL_MS = 4 * 60 * 60 * 1000;

  /** Fast hash for high-entropy refresh JWTs (bcrypt is for passwords, not tokens). */
  private hashRefreshToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  /** Accepts new SHA-256 hashes and legacy bcrypt hashes until sessions expire. */
  private async matchesRefreshToken(
    token: string,
    storedHash: string,
  ): Promise<boolean> {
    if (storedHash.startsWith('$2')) {
      return bcrypt.compare(token, storedHash);
    }
    const incoming = Buffer.from(this.hashRefreshToken(token), 'utf8');
    const stored = Buffer.from(storedHash, 'utf8');
    if (incoming.length !== stored.length) {
      return false;
    }
    return timingSafeEqual(incoming, stored);
  }

  async getUserProviderTypes(userId: string): Promise<AuthType[]> {
    const docs = await this.userAuthProviderService.findByUserId(userId, {
      authType: 1,
      status: 1,
    });
    return docs
      .filter((p) => p.status === AuthProviderStatus.ACTIVE)
      .map((p) => p.authType);
  }

  // Generates a unique user name: Guest#NNNNNNN / Player#NNNNNNN (7 digits).
  // Falls back to Guest# / Player# + alphanumeric nanoid after max collisions.
  async generateUniqueUserName(authType: AuthType): Promise<string> {
    const prefix = authType === AuthType.GUEST ? 'Guest' : 'Player';
    const MAX_ATTEMPTS = 10;

    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      const digits = randomInt(0, 10_000_000).toString().padStart(7, '0');
      const name = `${prefix}#${digits}`;
      const taken = await this.userService.existsByFirstName(name);
      if (!taken) return name;
    }

    return `${prefix}#${nanoIdAlnum()}`;
  }

  // New implementation using google-auth-library
  async getUserDataGoogle(authCode: string): Promise<GoogleUserData> {
    console.log('authCode: ', authCode);

    try {
      // Empty redirect_uri matches Android/Unity/Play Games server auth codes
      // (same as the old axios flow which omitted redirect_uri entirely).
      const client = new OAuth2Client(
        process.env.GOOGLE_CLIENT_ID!,
        process.env.GOOGLE_CLIENT_SECRET!,
        '',
      );

      // Exchange Auth-code for tokens (access_token + id_token)
      const { tokens } = await client.getToken(authCode);

      if (!tokens || !tokens.access_token || !tokens.id_token) {
        throw new InternalServerErrorException('Failed to login with google!');
      }

      client.setCredentials(tokens);

      // Verify id_token locally and extract the user profile (no extra HTTP call)
      const ticket = await client.verifyIdToken({
        idToken: tokens.id_token,
        audience: process.env.GOOGLE_CLIENT_ID!,
      });

      const payload = ticket.getPayload();

      console.log('id_token payload: ', payload);

      if (!payload || !payload.email) {
        throw new InternalServerErrorException('Failed to login with google!');
      }

      // Google Play Games player profile (requires games_lite scope in the auth code)
      const playGamesRes = await client.request<{ playerId: string }>({
        url: 'https://games.googleapis.com/games/v1/players/me',
      });

      console.log('playGamesRes: ', playGamesRes.data);

      return {
        sub: playGamesRes.data?.playerId ?? payload.sub,
        // email: payload.email,
        // picture: payload.picture ?? '',
        // name: payload.name ?? '',
        // given_name: payload.given_name ?? '',
        // family_name: payload.family_name,
      };
    } catch (error: any) {
      console.log(error);
      throw error;
    }
  }

  //with apple-signin-auth library - 1.2m weekly downloads
  async getUserDataApple(identityToken: string): Promise<AppleUserData> {
    try {
      // Verifies signature (against Apple's public JWKS), iss, exp and aud.
      // APPLE_CLIENT_ID can be comma-separated (Services ID for web, Bundle ID for iOS).
      const payload = await appleSignin.verifyIdToken(identityToken, {
        audience: process.env.APPLE_CLIENT_ID!.split(','),
        ignoreExpiration: false,
      });

      console.log('apple id_token payload: ', payload);

      if (!payload || !payload.sub) {
        throw new UnauthorizedException('Failed to login with apple!');
      }

      return {
        sub: payload.sub,
        email: payload.email,
        email_verified:
          payload.email_verified === 'true' || payload.email_verified === true,
        is_private_email:
          payload.is_private_email === 'true' ||
          payload.is_private_email === true,
      };
    } catch (error: any) {
      console.log(error);
      throw new UnauthorizedException('Invalid apple identity token!');
    }
  }

  //with jose library - 9.7m weekly downloads
  //   import { createRemoteJWKSet, jwtVerify } from 'jose';
  // private appleJWKS = createRemoteJWKSet(
  //   new URL('https://appleid.apple.com/auth/keys'),
  // );
  // async getUserDataApple(identityToken: string): Promise<AppleUserData> {
  //   try {
  //     const { payload } = await jwtVerify(identityToken, this.appleJWKS, {
  //       issuer: 'https://appleid.apple.com',
  //       audience: process.env.APPLE_CLIENT_ID!.split(','),
  //     });
  //     if (!payload.sub) throw new UnauthorizedException('Failed to login with apple!');
  //     return {
  //       sub: payload.sub,
  //       email: payload.email as string | undefined,
  //       email_verified: payload.email_verified === 'true' || payload.email_verified === true,
  //       is_private_email: payload.is_private_email === 'true' || payload.is_private_email === true,
  //     };
  //   } catch (error) {
  //     console.log(error);
  //     throw new UnauthorizedException('Invalid apple identity token!');
  //   }
  // }

  async verifySession(
    session_id: string,
    user_id: string,
  ): Promise<SessionHash | null> {
    try {
      const findSession = (await this.redisService.hgetall(
        `sessions:${user_id}`,
      )) as unknown as SessionHash;

      if (
        !findSession ||
        findSession.session_id !== session_id ||
        Number(findSession.status) !== SessionStatus.ACTIVE
      ) {
        return null;
      }

      if (findSession.expiresAt < new Date()) {
        await this.revokeSession(user_id);
        return null;
      }

      return findSession;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async createSession(
    user_id: string,
    timings?: Record<string, number>,
  ): Promise<NewSessionResType> {
    const t0 = performance.now();
    const mark = async <T>(
      name: string,
      work: Promise<T>,
    ): Promise<T> => {
      const s = performance.now();
      try {
        return await work;
      } finally {
        if (timings) timings[name] = Math.round(performance.now() - s);
      }
    };

    const createdSession = randomUUID();

    const [access_token, refresh_token, userLang] = await Promise.all([
      mark(
        'session.signAccessToken',
        this.tokenService.signAccessToken({
          session_id: createdSession,
          user_id: user_id,
        }),
      ),
      mark(
        'session.signRefreshToken',
        this.tokenService.signRefreshToken({
          session_id: createdSession,
          user_id: user_id,
        }),
      ),
      mark('session.getUserLang', this.gameSettingService.getUserLang(user_id)),
    ]);
    if (timings) {
      timings['session.tokens+lang.wall'] = Math.round(performance.now() - t0);
    }

    setContextLang(user_id, userLang);

    const hashStart = performance.now();
    const refresh_token_hashed = this.hashRefreshToken(refresh_token);
    if (timings) {
      timings['session.hashRefreshToken'] = Math.round(
        performance.now() - hashStart,
      );
    }

    //Store session data in redis + warm related caches
    const sideStart = performance.now();
    await Promise.all([
      mark(
        'session.redis.hset+pexpire',
        Promise.all([
          this.redisService.hset(`sessions:${user_id}`, {
            session_id: createdSession,
            user_id: user_id,
            hashedToken: refresh_token_hashed,
            status: SessionStatus.ACTIVE,
            createdAt: new Date(Date.now()),
            expiresAt: new Date(Date.now() + this.REFRESH_TOKEN_TTL_MS),
            lang: userLang,
          }),
          this.redisService.pexpire(
            `sessions:${user_id}`,
            this.REFRESH_TOKEN_TTL_MS,
          ),
        ]).then(() => undefined),
      ),
      mark(
        'session.gameOpen.create',
        this.gameOpenService.create({
          user_id,
          lastOpenedAt: new Date(Date.now()),
        }),
      ),
      mark('session.user.findById', this.userService.findById(user_id)),
      mark(
        'session.dailyReward.getDailyReward',
        this.userDailyRewardService.getDailyReward(user_id),
      ),
      mark(
        'session.inventory.findByUserId',
        this.playerInventoryService.findByUserId(user_id),
      ),
    ]);
    if (timings) {
      timings['session.sideEffects.wall'] = Math.round(
        performance.now() - sideStart,
      );
      timings['session.total'] = Math.round(performance.now() - t0);
    }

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
        console.log('User do not found!', user_id);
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
          firstName: await this.generateUniqueUserName(AuthType.GOOGLE),
          primaryPlatform: googleLoginDto.primaryPlatform,
        });

        const [_, playerRankData] = await Promise.all([
          this.userAuthProviderService.create({
            userId: String(newUser._id),
            authType: AuthType.GOOGLE,
            authId: userData.sub,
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

      const userId = findUser ? String(findUser._id) : newUser.id;
      const [{ access_token, refresh_token }, currLevel, providers] =
        await Promise.all([
          this.createSession(userId),
          this.playerLevelService.getPlayerLevelInfo(
            findUser?.level ?? newUser.level,
          ),
          this.getUserProviderTypes(userId),
        ]);

      const xpFillImage_Percentage =
        ((findUser?.totalXp ?? newUser.totalXp) - currLevel.requiredXp) /
        ((findUser?.levelTarget ?? newUser.levelTarget) - currLevel.requiredXp);

      let data: UserDocType = {
        id: findUser ? String(findUser.playerId) : newUser.playerId,
        first_name: findUser ? findUser.firstName : newUser.firstName,
        last_name: findUser ? findUser.lastName : newUser.lastName,
        picture: findUser ? findUser.picture : newUser.picture,
        totalCoins: findUser ? findUser.totalCoins : newUser.totalCoins,
        totalTickets: findUser ? findUser.totalTickets : newUser.totalTickets,
        totalRc: findUser ? (findUser.totalRc ?? 0) : (newUser.totalRc ?? 0),
        totalRg: findUser ? (findUser.totalRg ?? 0) : (newUser.totalRg ?? 0),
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
        providers,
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

  async loginWithApple(appleLoginDto: AppleLoginDto): Promise<LoginUserRes> {
    try {
      let findUser: FindByIdFullUserType | null = null,
        newUser: UserDocument = {} as UserDocument,
        newUserRankText: string = '',
        userLang: Language = Language.ENGLISH;

      const userData = await this.getUserDataApple(
        appleLoginDto.identity_token,
      );

      const findUserAuthProvider =
        await this.userAuthProviderService.findByAuthTypeAndAuthId(
          AuthType.APPLE,
          userData.sub,
        );

      if (!findUserAuthProvider) {
        // Apple never provides the name inside the token; the client sends it
        // on the first sign-in only.
        newUser = await this.userService.create({
          firstName: await this.generateUniqueUserName(AuthType.APPLE),
          primaryPlatform: appleLoginDto.primaryPlatform,
        });

        const [_, playerRankData] = await Promise.all([
          this.userAuthProviderService.create({
            userId: String(newUser._id),
            authType: AuthType.APPLE,
            authId: userData.sub,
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

      const userId = findUser ? String(findUser._id) : newUser.id;
      const [{ access_token, refresh_token }, currLevel, providers] =
        await Promise.all([
          this.createSession(userId),
          this.playerLevelService.getPlayerLevelInfo(
            findUser?.level ?? newUser.level,
          ),
          this.getUserProviderTypes(userId),
        ]);

      const xpFillImage_Percentage =
        ((findUser?.totalXp ?? newUser.totalXp) - currLevel.requiredXp) /
        ((findUser?.levelTarget ?? newUser.levelTarget) - currLevel.requiredXp);

      let data: UserDocType = {
        id: findUser ? String(findUser.playerId) : newUser.playerId,
        first_name: findUser ? findUser.firstName : newUser.firstName,
        last_name: findUser ? findUser.lastName : newUser.lastName,
        picture: findUser ? findUser.picture : newUser.picture,
        totalCoins: findUser ? findUser.totalCoins : newUser.totalCoins,
        totalTickets: findUser ? findUser.totalTickets : newUser.totalTickets,
        totalRc: findUser ? (findUser.totalRc ?? 0) : (newUser.totalRc ?? 0),
        totalRg: findUser ? (findUser.totalRg ?? 0) : (newUser.totalRg ?? 0),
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
        providers,
      };

      return {
        message: 'You have logged in successfully',
        data,
        access_token,
        refresh_token,
      };
    } catch (error: any) {
      console.log('error: ', error.message);
      throw error;
    }
  }

  async verifyFacebookToken(token: string): Promise<void> {
    try {
      // App access token = "app_id|app_secret"
      const appAccessToken = `${process.env.FACEBOOK_APP_ID!}|${process.env.FACEBOOK_APP_SECRET!}`;

      const debugRes = await axios.get(
        'https://graph.facebook.com/debug_token',
        {
          params: {
            input_token: token,
            access_token: appAccessToken,
          },
        },
      );

      const tokenData = debugRes.data?.data;

      // console.log('facebook debug_token data: ', tokenData);

      // Ensure token is valid and was issued for OUR app (not another fb app)
      if (
        !tokenData ||
        !tokenData.is_valid ||
        tokenData.app_id !== process.env.FACEBOOK_APP_ID!
      ) {
        throw new UnauthorizedException('Invalid facebook access token!');
      }
    } catch (error: any) {
      if (error instanceof UnauthorizedException) {
        throw error;
      }

      console.log(
        error?.response?.data?.error
          ? error.response.data.error.message
          : error,
      );

      throw new UnauthorizedException('Invalid facebook access token!');
    }
  }

  async getFacebookProfile(token: string) {
    try {
      // Verify the token belongs to our app before trusting it
      await this.verifyFacebookToken(token);

      const profileRes = await axios.get(
        `https://graph.facebook.com/v20.0/me?access_token=${token}&fields=id,name,first_name,last_name,email,picture`,
      );

      return profileRes.data;
    } catch (error: any) {
      if (error instanceof UnauthorizedException) {
        throw error;
      }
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
          firstName: await this.generateUniqueUserName(AuthType.FACEBOOK),
          primaryPlatform: facebookLoginDto.primaryPlatform,
        });

        const [_, playerRankData] = await Promise.all([
          this.userAuthProviderService.create({
            userId: String(newUser._id),
            authType: AuthType.FACEBOOK,
            authId: userFbProfile.id,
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

      const userId = findUser ? String(findUser._id) : newUser.id;
      const [{ access_token, refresh_token }, currLevel, providers] =
        await Promise.all([
          this.createSession(userId),
          this.playerLevelService.getPlayerLevelInfo(
            findUser?.level ?? newUser.level,
          ),
          this.getUserProviderTypes(userId),
        ]);

      const xpFillImage_Percentage =
        ((findUser?.totalXp ?? newUser.totalXp) - currLevel.requiredXp) /
        ((findUser?.levelTarget ?? newUser.levelTarget) - currLevel.requiredXp);

      let data: UserDocType = {
        id: findUser ? String(findUser.playerId) : newUser.playerId,
        first_name: findUser ? findUser.firstName : newUser.firstName,
        last_name: findUser ? findUser.lastName : newUser.lastName,
        picture: findUser ? findUser.picture : newUser.picture,
        totalCoins: findUser ? findUser.totalCoins : newUser.totalCoins,
        totalTickets: findUser ? findUser.totalTickets : newUser.totalTickets,
        totalRc: findUser ? (findUser.totalRc ?? 0) : (newUser.totalRc ?? 0),
        totalRg: findUser ? (findUser.totalRg ?? 0) : (newUser.totalRg ?? 0),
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
        providers,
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
    await Promise.all([
      this.userService.updateById(user_id, {
        liveStatus: UserLiveStatus.OFFLINE,
      }),
      this.socketService.finalizeLogoutPresence(user_id),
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

  async refreshToken(refresh_token: string): Promise<RefreshTokenRes> {
    try {
      const tokenDecoded =
        await this.tokenService.verifyRefreshToken(refresh_token);

      if (!tokenDecoded || !tokenDecoded.session_id || !tokenDecoded.user_id) {
        throw new UnauthorizedException();
      }

      const findSession = await this.verifySession(
        tokenDecoded.session_id,
        tokenDecoded.user_id,
      );

      if (!findSession) {
        throw new UnauthorizedException(
          'No active session, please login again!',
        );
      }

      const isMatch = await this.matchesRefreshToken(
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

      const sessionLang = parseLanguage(findSession.lang);
      const userLangPromise = sessionLang
        ? Promise.resolve(sessionLang)
        : this.gameSettingService.getUserLang(tokenDecoded.user_id);

      const [new_access_token, new_refresh_token, userLang] = await Promise.all(
        [
          this.tokenService.signAccessToken({
            session_id: tokenDecoded.session_id,
            user_id: tokenDecoded.user_id,
          }),
          this.tokenService.signRefreshToken({
            session_id: tokenDecoded.session_id,
            user_id: tokenDecoded.user_id,
          }),
          userLangPromise,
        ],
      );

      const new_refresh_token_hashed = this.hashRefreshToken(new_refresh_token);

      await Promise.all([
        this.redisService.hset(`sessions:${tokenDecoded.user_id}`, {
          hashedToken: new_refresh_token_hashed,
          expiresAt: new Date(Date.now() + this.REFRESH_TOKEN_TTL_MS),
          lang: userLang,
        }),
        this.redisService.pexpire(
          `sessions:${tokenDecoded.user_id}`,
          this.REFRESH_TOKEN_TTL_MS,
        ),
      ]);

      return {
        access_token: new_access_token,
        refresh_token: new_refresh_token,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async loginAsGuest(guestLoginDto: GuestLoginDto): Promise<LoginUserRes> {
    // TEMP profiling — remove after guest-login timing investigation
    const timings: Record<string, number> = {};
    const totalStart = performance.now();
    const mark = async <T>(name: string, work: Promise<T>): Promise<T> => {
      const s = performance.now();
      try {
        return await work;
      } finally {
        timings[name] = Math.round(performance.now() - s);
      }
    };

    try {
      let findUser: FindByIdFullUserType | null = null,
        newUser: UserDocument = {} as UserDocument,
        newUserRankText: string = '';
      let path: 'new' | 'existing' = 'existing';

      const findUserAuthProvider = await mark(
        'findAuthProvider',
        this.userAuthProviderService.findByAuthTypeAndAuthId(
          AuthType.GUEST,
          guestLoginDto.auth_id,
        ),
      );

      if (!findUserAuthProvider) {
        path = 'new';
        const uniqueName = await mark(
          'generateUniqueUserName',
          this.generateUniqueUserName(AuthType.GUEST),
        );
        newUser = await mark(
          'user.create',
          this.userService.create({
            firstName: uniqueName,
            primaryPlatform: guestLoginDto.primaryPlatform,
          }),
        );

        const provisionStart = performance.now();
        const [_, playerRankData] = await Promise.all([
          mark(
            'authProvider.create',
            this.userAuthProviderService.create({
              userId: String(newUser._id),
              authType: AuthType.GUEST,
              authId: guestLoginDto.auth_id,
            }),
          ),
          mark(
            'playerRank.findByRank',
            this.playerRankService.findByRank(newUser.rank, Language.ENGLISH),
          ),
        ]);
        timings['provisionAuth+rank.wall'] = Math.round(
          performance.now() - provisionStart,
        );

        newUserRankText = playerRankData.displayName as string;
      } else {
        path = 'existing';
        findUser = await mark(
          'user.findByIdFullDoc',
          this.userService.findByIdFullDoc(
            String(findUserAuthProvider.userId),
          ),
        );

        if (findUser.accStatus !== UserAccStatus.ACTIVE) {
          throw new BadRequestException('User account is not active');
        }

        await mark(
          'getUserAccDelReq',
          this.getUserAccDelReq(String(findUser._id)),
        );
      }

      if (!findUser && !newUser) {
        throw new InternalServerErrorException(
          'Something went wrong in signup!',
        );
      }

      const userId = findUser ? String(findUser._id) : newUser.id;
      const parallelStart = performance.now();
      const [{ access_token, refresh_token }, currLevel, providers] =
        await Promise.all([
          mark('createSession', this.createSession(userId, timings)),
          mark(
            'getPlayerLevelInfo',
            this.playerLevelService.getPlayerLevelInfo(
              findUser?.level ?? newUser.level,
            ),
          ),
          mark('getUserProviderTypes', this.getUserProviderTypes(userId)),
        ]);
      timings['session+level+providers.wall'] = Math.round(
        performance.now() - parallelStart,
      );

      const xpFillImage_Percentage =
        ((findUser?.totalXp ?? newUser.totalXp) - currLevel.requiredXp) /
        ((findUser?.levelTarget ?? newUser.levelTarget) - currLevel.requiredXp);

      let data: UserDocType = {
        id: findUser ? findUser.playerId : newUser.playerId,
        first_name: findUser ? findUser.firstName : newUser.firstName,
        last_name: findUser ? findUser.lastName : newUser.lastName,
        picture: findUser ? findUser.picture : newUser.picture,
        totalCoins: findUser ? findUser.totalCoins : newUser.totalCoins,
        totalTickets: findUser ? findUser.totalTickets : newUser.totalTickets,
        totalRc: findUser ? (findUser.totalRc ?? 0) : (newUser.totalRc ?? 0),
        totalRg: findUser ? (findUser.totalRg ?? 0) : (newUser.totalRg ?? 0),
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
        providers,
      };

      timings.total = Math.round(performance.now() - totalStart);
      console.log(
        '[guest-login-timing]',
        JSON.stringify({ path, auth_id: guestLoginDto.auth_id, ...timings }),
      );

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
        console.log('Guest account cannot be linked', userId);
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
      // let metaData: Record<string, any> = {};

      if (authType === AuthType.GOOGLE) {
        if (!auth_code) {
          throw new BadRequestException('Google auth code is required');
        }

        const userData = await this.getUserDataGoogle(auth_code);
        authId = userData.sub;
      } else if (authType === AuthType.FACEBOOK) {
        if (!access_token) {
          throw new BadRequestException('Facebook token is required');
        }

        const userFbProfile = await this.getFacebookProfile(access_token);
        authId = userFbProfile.id;
      } else if (authType === AuthType.APPLE) {
        if (!access_token) {
          throw new BadRequestException('Apple token is required');
        }

        const userAppleProfile = await this.getUserDataApple(access_token);
        authId = userAppleProfile.sub;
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

      const providers = await this.getUserProviderTypes(userId);

      return {
        message: 'Auth provider linked successfully',
        providers: providers,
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
