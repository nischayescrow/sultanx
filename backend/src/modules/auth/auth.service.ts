import {
  BadRequestException,
  ConflictException,
  forwardRef,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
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
import { SocketService } from '@/modules/socket/socket.service';
import { UserAuthProviderService } from '../user-auth-provider/user-auth-provider.service';
import {
  AuthProviderStatus,
  AuthType,
} from '../user-auth-provider/schemas/user-auth-provider.schema';
import { GameSettingService } from '../game-setting/game-setting.service';
import { PlayerInventoryService } from '../player-inventory/player-inventory.service';
import { UserDailyRewardService } from '../daily-reward/userDailyRewardService.service';
import { LocalizationService } from '../localization/localization.service';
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
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly userService: UserService,
    private readonly tokenService: TokenService,
    @Inject(forwardRef(() => PlayerlevelService))
    private readonly playerLevelService: PlayerlevelService,
    private readonly deleteAccReqService: DeleteAccReqService,
    private readonly playerRankService: PlayerRankService,
    private readonly redisService: RedisService,
    @Inject(forwardRef(() => SocketService))
    private readonly socketService: SocketService,
    private readonly userAuthProviderService: UserAuthProviderService,
    private readonly gameSettingService: GameSettingService,
    @Inject(forwardRef(() => UserDailyRewardService))
    private readonly userDailyRewardService: UserDailyRewardService,
    @Inject(forwardRef(() => PlayerInventoryService))
    private readonly playerInventoryService: PlayerInventoryService,
    private readonly localService: LocalizationService,
  ) {}

  private readonly REFRESH_TOKEN_TTL_MS = 4 * 60 * 60 * 1000;
  private readonly REFRESH_LOCK_TTL_MS = 8_000;
  private readonly REFRESH_LOCK_RETRY_ATTEMPTS = 8;
  private readonly REFRESH_LOCK_RETRY_DELAY_MS = 75;

  /** Fast hash for high-entropy refresh JWTs. */
  private hashRefreshToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  /** Compares refresh JWT to stored hash (SHA-256 or legacy bcrypt). */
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

  /**
   * Login/signup catch helper: preserve Nest HTTP errors; otherwise log and
   * return a generic 500 (never leak provider/internal messages).
   */
  private rethrowLoginError(context: string, error: unknown): never {
    if (error instanceof HttpException) {
      throw error;
    }
    this.logger.error(`${context}: ${error}`);
    throw new InternalServerErrorException('Failed to login!');
  }

  /** Log unexpected errors; rethrow Nest HTTP exceptions unchanged. */
  private rethrowHttpError(context: string, error: unknown): never {
    if (error instanceof HttpException) {
      throw error;
    }
    this.logger.error(`${context}: ${error}`);
    throw error;
  }

  /** Active linked sign-in methods for a user (guest, Google, etc.). */
  async getUserProviderTypes(userId: string): Promise<AuthType[]> {
    const docs = await this.userAuthProviderService.findActiveByUserId(
      userId,
      { authType: 1 },
    );
    return docs.map((p) => p.authType);
  }

  /**
   * After signup user create: bind provider race-safely.
   * If another request won the unique index race, purge the orphan user and
   * return the winning account's userId.
   */
  private async bindProviderAfterSignup(
    newUserId: string,
    authType: AuthType,
    authId: string,
  ): Promise<{ userId: string; created: boolean }> {
    const { provider, created } =
      await this.userAuthProviderService.findOrCreate({
        userId: newUserId,
        authType,
        authId,
      });

    if (created || String(provider.userId) === newUserId) {
      return { userId: newUserId, created };
    }

    void this.userService
      .deleteUserAllData(newUserId)
      .then((result) => {
        if (!result.done) {
          this.logger.warn(
            `Orphan user purge incomplete ${newUserId} step=${result.failedStep}: ${result.error}`,
          );
        }
      })
      .catch((error) => {
        this.logger.warn(
          `Failed to purge orphan user ${newUserId} after auth race: ${error}`,
        );
      });

    return { userId: String(provider.userId), created: false };
  }

  /**
   * Picks a unused display name (Guest#/Player# + digits), nanoid fallback on collisions.
   */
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

  /** Exchanges Google auth code for tokens and resolves Play Games player id. */
  async getUserDataGoogle(authCode: string): Promise<GoogleUserData> {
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

      if (!payload || !payload.email) {
        throw new InternalServerErrorException('Failed to login with google!');
      }

      // Google Play Games player profile (requires games_lite scope in the auth code)
      const playGamesRes = await client.request<{ playerId: string }>({
        url: 'https://games.googleapis.com/games/v1/players/me',
      });

      return {
        sub: playGamesRes.data?.playerId ?? payload.sub,
      };
    } catch (error: any) {
      throw error;
    }
  }

  /** Validates Apple identity token against configured client ids and returns claims. */
  async getUserDataApple(identityToken: string): Promise<AppleUserData> {
    try {
      // Verifies signature (against Apple's public JWKS), iss, exp and aud.
      // APPLE_CLIENT_ID can be comma-separated (Services ID for web, Bundle ID for iOS).
      const payload = await appleSignin.verifyIdToken(identityToken, {
        audience: process.env.APPLE_CLIENT_ID!.split(','),
        ignoreExpiration: false,
      });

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
      this.logger.warn(`Invalid apple identity token: ${error}`);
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

  /** Loads Redis session hash; revokes and returns null when expired or mismatched. */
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

      if (findSession.expiresAt < new Date(Date.now())) {
        await this.revokeSession(user_id);
        return null;
      }

      return findSession;
    } catch (error) {
      this.rethrowHttpError(`verifySession userId=${user_id}`, error);
    }
  }

  /** Creates JWT pair, persists session in Redis, marks user online, and warms caches. */
  async createSession(user_id: string): Promise<NewSessionResType> {
    const createdSession = randomUUID();

    const [access_token, refresh_token, userLang] = await Promise.all([
      this.tokenService.signAccessToken({
        session_id: createdSession,
        user_id: user_id,
      }),
      this.tokenService.signRefreshToken({
        session_id: createdSession,
        user_id: user_id,
      }),
      this.gameSettingService.getUserLang(user_id),
    ]);

    setContextLang(user_id, userLang);

    const refresh_token_hashed = this.hashRefreshToken(refresh_token);

    // Raise OFFLINE to ONLINE before cache warm. Do not clear an in-room status
    // when the client logs in again during a match.
    await this.userService.markOnlineIfOffline(user_id);

    //Store session data in redis + warm related caches
    await Promise.all([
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
      ]),
      this.userService.findById(user_id),
      this.userDailyRewardService.getDailyReward(user_id),
      this.playerInventoryService.findByUserId(user_id),
    ]);

    return {
      session_id: createdSession,
      access_token,
      refresh_token,
    };
  }

  /** Cancels a pending account-deletion request when the user signs in again. */
  async getUserAccDelReq(user_id: string) {
    try {
      const findReq = await this.deleteAccReqService.findOpenByUserId(user_id);

      if (!findReq) {
        return null;
      }

      // Purge already in progress — do not cancel; treat as unavailable.
      if (findReq.status === DeleteAccReqStatus.DELETING) {
        throw new NotFoundException('User not found!');
      }

      // once user login after requested to delete account, request will be cancelled.
      await this.deleteAccReqService.updateById(String(findReq._id), {
        status: DeleteAccReqStatus.CANCELLED,
        cancelledAt: new Date(Date.now()),
      });
    } catch (error) {
      this.rethrowHttpError(`getUserAccDelReq userId=${user_id}`, error);
    }
  }

  /** Google login/signup flow: link provider, session, and client user payload. */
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

        const [bind, playerRankData] = await Promise.all([
          this.bindProviderAfterSignup(
            String(newUser._id),
            AuthType.GOOGLE,
            userData.sub,
          ),
          this.playerRankService.findByRank(newUser.rank, Language.ENGLISH),
        ]);

        if (!bind.created) {
          findUser = await this.userService.findByIdFullDoc(bind.userId, true);
          if (findUser.accStatus !== UserAccStatus.ACTIVE) {
            throw new BadRequestException('User account is not active!');
          }
          const [getUserLang] = await Promise.all([
            this.gameSettingService.getUserLang(String(findUser._id)),
            this.getUserAccDelReq(String(findUser._id)),
          ]);
          userLang = getUserLang;
        } else {
          newUserRankText = playerRankData.displayName as string;
        }
      } else {
        findUser = await this.userService.findByIdFullDoc(
          String(findUserAuthProvider.userId),
          true,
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
        live_status: UserLiveStatus.ONLINE,
        providers,
      };

      return {
        message: this.localService.translateByI18(
          'common.LoggedInSuccessfully',
          userLang,
        ),
        data,
        access_token,
        refresh_token,
      };
    } catch (error: any) {
      this.rethrowLoginError('loginWithGoogle', error);
    }
  }

  /** Apple login/signup flow: link provider, session, and client user payload. */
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

        const [bind, playerRankData] = await Promise.all([
          this.bindProviderAfterSignup(
            String(newUser._id),
            AuthType.APPLE,
            userData.sub,
          ),
          this.playerRankService.findByRank(newUser.rank, Language.ENGLISH),
        ]);

        if (!bind.created) {
          findUser = await this.userService.findByIdFullDoc(bind.userId, true);
          if (findUser.accStatus !== UserAccStatus.ACTIVE) {
            throw new BadRequestException('User account is not active!');
          }
          const [getUserLang] = await Promise.all([
            this.gameSettingService.getUserLang(String(findUser._id)),
            this.getUserAccDelReq(String(findUser._id)),
          ]);
          userLang = getUserLang;
        } else {
          newUserRankText = playerRankData.displayName as string;
        }
      } else {
        findUser = await this.userService.findByIdFullDoc(
          String(findUserAuthProvider.userId),
          true,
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
        live_status: UserLiveStatus.ONLINE,
        providers,
      };

      return {
        message: this.localService.translateByI18(
          'common.LoggedInSuccessfully',
          userLang,
        ),
        data,
        access_token,
        refresh_token,
      };
    } catch (error: any) {
      this.rethrowLoginError('loginWithApple', error);
    }
  }

  /** Ensures the Facebook user token is valid and issued for this app id. */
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

      this.logger.warn(
        `Facebook token verify failed: ${error?.message ?? error}`,
      );

      throw new UnauthorizedException('Invalid facebook access token!');
    }
  }

  /** Fetches Facebook /me profile after debug_token validation. */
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
      this.logger.warn(
        `Facebook profile fetch failed: ${error?.message ?? error}`,
      );

      throw new UnauthorizedException('Invalid facebook access token!');
    }
  }

  /** Facebook login/signup flow: link provider, session, and client user payload. */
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

        const [bind, playerRankData] = await Promise.all([
          this.bindProviderAfterSignup(
            String(newUser._id),
            AuthType.FACEBOOK,
            userFbProfile.id,
          ),
          this.playerRankService.findByRank(newUser.rank, Language.ENGLISH),
        ]);

        if (!bind.created) {
          findUser = await this.userService.findByIdFullDoc(bind.userId, true);
          if (findUser.accStatus !== UserAccStatus.ACTIVE) {
            throw new BadRequestException('User account is not active');
          }
          await this.getUserAccDelReq(String(findUser._id));
        } else {
          newUserRankText = playerRankData.displayName as string;
        }
      } else {
        findUser = await this.userService.findByIdFullDoc(
          String(findUserAuthProvider.userId),
          true,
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
      const [{ access_token, refresh_token }, currLevel, providers, userLang] =
        await Promise.all([
          this.createSession(userId),
          this.playerLevelService.getPlayerLevelInfo(
            findUser?.level ?? newUser.level,
          ),
          this.getUserProviderTypes(userId),
          this.gameSettingService.getUserLang(userId),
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
        live_status: UserLiveStatus.ONLINE,
        providers,
      };

      return {
        message: this.localService.translateByI18(
          'common.LoggedInSuccessfully',
          userLang,
        ),
        data,
        access_token,
        refresh_token,
      };
    } catch (error) {
      this.rethrowLoginError('loginWithFacebook', error);
    }
  }

  /** Clears session key, marks user offline, and tears down socket presence. */
  async revokeSession(user_id: string): Promise<void> {
    await Promise.all([
      this.userService.updateById(user_id, {
        liveStatus: UserLiveStatus.OFFLINE,
      }),
      this.socketService.finalizeLogoutPresence(user_id),
      this.redisService.del(`sessions:${user_id}`),
    ]);
  }

  /** Public logout wrapper around {@link revokeSession}. */
  async logout(user_id: string) {
    try {
      const userLang = await this.gameSettingService.getUserLang(user_id);
      await this.revokeSession(user_id);

      return {
        message: this.localService.translateByI18(
          'common.LogoutSuccessfully',
          userLang,
        ),
      };
    } catch (error) {
      this.rethrowHttpError(`logout userId=${user_id}`, error);
    }
  }

  /**
   * Rotates tokens when refresh JWT matches stored hash; revokes on reuse.
   * Uses a per-user Redis lock so concurrent refresh calls cannot race-rotate.
   */
  async refreshToken(refresh_token: string): Promise<RefreshTokenRes> {
    // --- OLD (unlocked) refresh logic kept for reference ---
    // try {
    //   const tokenDecoded =
    //     await this.tokenService.verifyRefreshToken(refresh_token);
    //
    //   if (!tokenDecoded || !tokenDecoded.session_id || !tokenDecoded.user_id) {
    //     throw new UnauthorizedException();
    //   }
    //
    //   const findSession = await this.verifySession(
    //     tokenDecoded.session_id,
    //     tokenDecoded.user_id,
    //   );
    //
    //   if (!findSession) {
    //     throw new UnauthorizedException(
    //       'No active session, please login again!',
    //     );
    //   }
    //
    //   const isMatch = await this.matchesRefreshToken(
    //     refresh_token,
    //     findSession.hashedToken,
    //   );
    //
    //   if (!isMatch) {
    //     console.warn(
    //       `Refresh token reuse detected for user: ${tokenDecoded.user_id}`,
    //     );
    //     await this.revokeSession(tokenDecoded.user_id);
    //     throw new UnauthorizedException('Invalid refresh token!');
    //   }
    //
    //   const sessionLang = parseLanguage(findSession.lang);
    //   const userLangPromise = sessionLang
    //     ? Promise.resolve(sessionLang)
    //     : this.gameSettingService.getUserLang(tokenDecoded.user_id);
    //
    //   const [new_access_token, new_refresh_token, userLang] = await Promise.all(
    //     [
    //       this.tokenService.signAccessToken({
    //         session_id: tokenDecoded.session_id,
    //         user_id: tokenDecoded.user_id,
    //       }),
    //       this.tokenService.signRefreshToken({
    //         session_id: tokenDecoded.session_id,
    //         user_id: tokenDecoded.user_id,
    //       }),
    //       userLangPromise,
    //     ],
    //   );
    //
    //   const new_refresh_token_hashed = this.hashRefreshToken(new_refresh_token);
    //
    //   await Promise.all([
    //     this.redisService.hset(`sessions:${tokenDecoded.user_id}`, {
    //       hashedToken: new_refresh_token_hashed,
    //       expiresAt: new Date(Date.now() + this.REFRESH_TOKEN_TTL_MS),
    //       lang: userLang,
    //     }),
    //     this.redisService.pexpire(
    //       `sessions:${tokenDecoded.user_id}`,
    //       this.REFRESH_TOKEN_TTL_MS,
    //     ),
    //   ]);
    //
    //   return {
    //     access_token: new_access_token,
    //     refresh_token: new_refresh_token,
    //   };
    // } catch (error) {
    //   console.log(error);
    //   throw error;
    // }

    try {
      const tokenDecoded =
        await this.tokenService.verifyRefreshToken(refresh_token);

      if (!tokenDecoded || !tokenDecoded.session_id || !tokenDecoded.user_id) {
        throw new UnauthorizedException();
      }

      const userId = String(tokenDecoded.user_id);
      const lockKey = `refreshLock:${userId}`;
      const lockToken = randomUUID();

      let lockAcquired = false;
      for (
        let attempt = 0;
        attempt < this.REFRESH_LOCK_RETRY_ATTEMPTS;
        attempt++
      ) {
        lockAcquired = await this.redisService.tryLock(
          lockKey,
          lockToken,
          this.REFRESH_LOCK_TTL_MS,
        );
        if (lockAcquired) break;
        await new Promise((resolve) =>
          setTimeout(resolve, this.REFRESH_LOCK_RETRY_DELAY_MS),
        );
      }

      if (!lockAcquired) {
        throw new HttpException(
          'Refresh already in progress, please retry',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }

      try {
        const findSession = await this.verifySession(
          tokenDecoded.session_id,
          userId,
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
          // Under Redis lock, a waiter often holds the pre-rotation token after
          // another request already refreshed. Reject without killing the session
          // (full revoke-on-reuse remains in the commented legacy path / future grace window).
          console.warn(
            `Refresh token mismatch for user: ${userId} (rejected, session kept)`,
          );
          throw new UnauthorizedException('Invalid refresh token!');
        }

        const sessionLang = parseLanguage(findSession.lang);
        const userLangPromise = sessionLang
          ? Promise.resolve(sessionLang)
          : this.gameSettingService.getUserLang(userId);

        const [new_access_token, new_refresh_token, userLang] =
          await Promise.all([
            this.tokenService.signAccessToken({
              session_id: tokenDecoded.session_id,
              user_id: userId,
            }),
            this.tokenService.signRefreshToken({
              session_id: tokenDecoded.session_id,
              user_id: userId,
            }),
            userLangPromise,
          ]);

        const new_refresh_token_hashed =
          this.hashRefreshToken(new_refresh_token);

        await Promise.all([
          this.redisService.hset(`sessions:${userId}`, {
            hashedToken: new_refresh_token_hashed,
            expiresAt: new Date(Date.now() + this.REFRESH_TOKEN_TTL_MS),
            lang: userLang,
          }),
          this.redisService.pexpire(
            `sessions:${userId}`,
            this.REFRESH_TOKEN_TTL_MS,
          ),
        ]);

        return {
          access_token: new_access_token,
          refresh_token: new_refresh_token,
        };
      } finally {
        await this.redisService.unlock(lockKey, lockToken);
      }
    } catch (error) {
      this.rethrowHttpError('refreshToken', error);
    }
  }

  /** Guest login/signup keyed by client auth_id; same response shape as social logins. */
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
        const uniqueName = await this.generateUniqueUserName(AuthType.GUEST);
        newUser = await this.userService.create({
          firstName: uniqueName,
          primaryPlatform: guestLoginDto.primaryPlatform,
        });

        const [bind, playerRankData] = await Promise.all([
          this.bindProviderAfterSignup(
            String(newUser._id),
            AuthType.GUEST,
            guestLoginDto.auth_id,
          ),
          this.playerRankService.findByRank(newUser.rank, Language.ENGLISH),
        ]);

        if (!bind.created) {
          findUser = await this.userService.findByIdFullDoc(bind.userId, true);
          if (findUser.accStatus !== UserAccStatus.ACTIVE) {
            throw new BadRequestException('User account is not active');
          }
          await this.getUserAccDelReq(String(findUser._id));
        } else {
          newUserRankText = playerRankData.displayName as string;
        }
      } else {
        findUser = await this.userService.findByIdFullDoc(
          String(findUserAuthProvider.userId),
          true,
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
      const [{ access_token, refresh_token }, currLevel, providers, userLang] =
        await Promise.all([
          this.createSession(userId),
          this.playerLevelService.getPlayerLevelInfo(
            findUser?.level ?? newUser.level,
          ),
          this.getUserProviderTypes(userId),
          this.gameSettingService.getUserLang(userId),
        ]);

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
        live_status: UserLiveStatus.ONLINE,
        providers,
      };

      return {
        message: this.localService.translateByI18(
          'common.LoggedInSuccessfully',
          userLang,
        ),
        data,
        access_token,
        refresh_token,
      };
    } catch (error) {
      this.rethrowLoginError('loginAsGuest', error);
    }
  }

  /** Links a social provider to an existing account and disables active guest link. */
  async linkAuthProvider(
    userId: string,
    linkAuthProviderDto: LinkAuthProviderDto,
  ) {
    try {
      const { authType, access_token, auth_code } = linkAuthProviderDto;

      if (authType === AuthType.GUEST) {
        this.logger.warn(`Guest account cannot be linked userId=${userId}`);
        throw new NotFoundException('Guest account cannot be linked');
      }

      const findUser = await this.userService.findByIdFullDoc(userId, true);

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

      try {
        await this.userAuthProviderService.create({
          userId,
          authType,
          authId,
        });
      } catch (error) {
        if (error instanceof ConflictException) {
          throw new BadRequestException(
            'This auth provider is already linked to another account',
          );
        }
        throw error;
      }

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
      const userLang = await this.gameSettingService.getUserLang(userId);

      return {
        message: this.localService.translateByI18(
          'common.AuthProviderLinkedSuccessfully',
          userLang,
        ),
        providers: providers,
      };
    } catch (error) {
      this.rethrowHttpError(`linkAuthProvider userId=${userId}`, error);
    }
  }

  /** Removes a linked provider when at least one other active method remains. */
  async unlinkAuthProvider(userId: string, authType: AuthType) {
    try {
      if (authType === AuthType.GUEST) {
        throw new BadRequestException('Guest account cannot be unlinked');
      }

      const findUser = await this.userService.findByIdFullDoc(userId, true);

      if (findUser.accStatus !== UserAccStatus.ACTIVE) {
        throw new BadRequestException('User account is not active');
      }

      // Disabled/unlinked rows must not satisfy the “keep one method” rule.
      const activeProviders =
        await this.userAuthProviderService.findActiveByUserId(userId);

      if (activeProviders.length < 2) {
        throw new BadRequestException('At least one auth provider is required');
      }

      const existingAuthProvider =
        activeProviders.find((provider) => provider.authType === authType) ??
        undefined;

      if (!existingAuthProvider) {
        throw new BadRequestException('Auth provider not found or not active');
      }

      //disable guest auth provider if it is active
      // await this.userAuthProviderService.updateById(
      //   String(existingAuthProvider._id),
      //   {
      //     status: AuthProviderStatus.DELETE,
      //   },
      // );

      //delete auth provider document
      await this.userAuthProviderService.deleteById(
        String(existingAuthProvider._id),
      );

      const userLang = await this.gameSettingService.getUserLang(userId);

      return {
        message: this.localService.translateByI18(
          'common.AuthProviderUnlinkedSuccessfully',
          userLang,
        ),
      };
    } catch (error) {
      this.rethrowHttpError(
        `unlinkAuthProvider userId=${userId} authType=${authType}`,
        error,
      );
    }
  }
}
