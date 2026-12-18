import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  forwardRef,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { levelProgress } from '../playerlevel/level-curve';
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
import {
  createHash,
  randomBytes,
  randomInt,
  randomUUID,
  timingSafeEqual,
} from 'crypto';
import { customAlphabet } from 'nanoid';
import {
  COLLISION_SUFFIX_DIGITS,
  firstProviderName,
  isBlockedUsername,
} from './username.util';
import { RemoteConfigService } from '../config/config.service';
import { FindByIdFullUserType, UserDocType } from '../user/types/user.type';
import { PlayerlevelService } from '../playerlevel/playerlevel.service';
import {
  AppleLoginDto,
  GoogleLoginDto,
  GuestLoginDto,
} from './dto/guestLogin.dto';
import { LinkAuthProviderDto } from './dto/linkAuthProvider.dto';
import {
  AuthLinkCode,
  LINK_RATE_LIMIT,
  LINK_RATE_WINDOW_MS,
  SWITCH_TICKET_TTL_S,
} from './auth-link-codes';
import { DeviceTokenRepository } from '../notif/repositories/device-token.repository';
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
import { SuspensionService } from '../support/suspension.service';
import {
  fakeGoogleAuthId,
  fakeGoogleRefused,
  isFakeGoogleCode,
} from './fake-google-link';
import { SESSION_REPLACED } from './session-codes';

/** Error code on a refresh refused because the account is blocked/suspended. */
export const ACCOUNT_NOT_ACTIVE = 'ACCOUNT_NOT_ACTIVE';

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
    @Inject(forwardRef(() => SuspensionService))
    private readonly suspensions: SuspensionService,
    private readonly config: RemoteConfigService,
    // BF82: a guest that switches accounts drops its push tokens. Optional so the
    // unit specs that build the service by hand keep working.
    @Optional()
    private readonly deviceTokens?: DeviceTokenRepository,
  ) {}

  private readonly REFRESH_TOKEN_TTL_MS = 4 * 60 * 60 * 1000;
  private readonly REFRESH_LOCK_TTL_MS = 8_000;
  private readonly REFRESH_LOCK_RETRY_ATTEMPTS = 8;
  private readonly REFRESH_LOCK_RETRY_DELAY_MS = 75;
  /**
   * BF49 (QA TC-219), engineering placeholder: a launch killed (or a response
   * lost) right after a refresh never saved the new pair, so the phone still
   * holds the previous refresh token. It still rotates for this long after
   * the rotation it lost; later it is refused (401), as before.
   */
  readonly REFRESH_REUSE_GRACE_MS = 5 * 60 * 1000;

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

  /**
   * Rule 9: 409 LINK_CONFLICT. `can_switch` (BF82): a guest may switch to the
   * account that owns the provider (SET-10c).
   */
  private linkConflict(canSwitch = false) {
    return new ConflictException({
      code: AuthLinkCode.LINK_CONFLICT,
      message: 'This auth provider is already linked to another account',
      ...(canSwitch ? { can_switch: true } : {}),
    });
  }

  /** BF82: Redis key of a guest's pending "Switch to this account". */
  private switchTicketKey(userId: string): string {
    return `auth:switch:${userId}`;
  }

  /** BF82: a guest = the only active sign-in is the guest one (no Google / Apple yet). */
  private async isGuestOnly(userId: string): Promise<boolean> {
    const types = await this.getUserProviderTypes(userId);
    return types.length === 1 && types[0] === AuthType.GUEST;
  }

  /**
   * Rule 9 conflict for this caller. Authentication #9 (BF82): a guest also gets
   * "Switch to this account", so the identity the server has just verified is
   * kept for SWITCH_TICKET_TTL_S as a one-time ticket for
   * `/auth/switch/provider`. Signed-in accounts never get one (SET-10a).
   */
  private async linkConflictFor(
    userId: string,
    authType: AuthType,
    authId: string,
    ownerId: string | null,
  ): Promise<ConflictException> {
    if (!ownerId || ownerId === userId) return this.linkConflict();
    try {
      if (!(await this.isGuestOnly(userId))) return this.linkConflict();
      await this.redisService.set(
        this.switchTicketKey(userId),
        { authType, authId, ownerId },
        SWITCH_TICKET_TTL_S,
      );
    } catch (error) {
      // No ticket, no switch: the guest sees the plain conflict.
      this.logger.warn(
        `switch ticket not stored userId=${userId}: ${String(error)}`,
      );
      return this.linkConflict();
    }
    return this.linkConflict(true);
  }

  /**
   * Rule 15: counts one link or unlink action and refuses past the hourly
   * limit with 429 LINK_RATE_LIMITED. A Redis outage lets the action through.
   */
  private async takeLinkAction(userId: string): Promise<void> {
    let used: { count: number; ttlMs: number };
    try {
      used = await this.redisService.countAttempt(
        `auth:link-rl:${userId}`,
        LINK_RATE_WINDOW_MS,
        LINK_RATE_LIMIT,
        LINK_RATE_WINDOW_MS,
      );
    } catch (error) {
      this.logger.warn(
        `link rate limit skipped userId=${userId}: ${String(error)}`,
      );
      return;
    }
    if (used.count <= LINK_RATE_LIMIT) return;
    const ms = used.ttlMs > 0 ? used.ttlMs : LINK_RATE_WINDOW_MS;
    throw new HttpException(
      {
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        code: AuthLinkCode.LINK_RATE_LIMITED,
        // Copy from Ashish (M12 Q7).
        message: 'Too many sign-in changes. Try again in an hour.',
        retry_after_s: Math.ceil(ms / 1000),
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }

  private rethrowHttpError(context: string, error: unknown): never {
    if (error instanceof HttpException) {
      throw error;
    }
    this.logger.error(`${context}: ${error}`);
    throw error;
  }

  /** Active linked sign-in methods for a user (guest, Google, etc.). */
  async getUserProviderTypes(userId: string): Promise<AuthType[]> {
    const docs = await this.userAuthProviderService.findActiveByUserId(userId, {
      authType: 1,
    });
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
    metaData?: Record<string, unknown>,
  ): Promise<{ userId: string; created: boolean }> {
    const { provider, created } =
      await this.userAuthProviderService.findOrCreate({
        userId: newUserId,
        authType,
        authId,
        ...(metaData ? { metaData } : {}),
      });

    if (created || String(provider.userId) === newUserId) {
      return { userId: newUserId, created };
    }

    void this.userService
      .deleteUserAllData(newUserId, [], { wipe: true })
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
   * Username for a new account (AU-R17: set by the server, no username
   * screen). Google/Apple use the provider name when there is one (gap G-19:
   * 16 characters, `#` + 4 digits on a collision); guests and players with no
   * provider name get `Guest#` / `Player#` + 7 digits. Names in use and old
   * names in the name history (AU-R18) are never issued. A provider name that
   * holds a strong word (Chat System #9, `chat_filter`) is dropped: the
   * account gets the `Player#` + 7 digits name instead.
   */
  async generateUniqueUserName(
    authType: AuthType,
    providerName?: string | null,
  ): Promise<string> {
    const MAX_ATTEMPTS = 10;
    let base =
      authType === AuthType.GUEST ? null : firstProviderName(providerName);
    if (base && isBlockedUsername(await this.config.get('chat_filter'), base)) {
      base = null;
    }

    if (base) {
      if (!(await this.userService.isUsernameTaken(base))) return base;
      const max = 10 ** COLLISION_SUFFIX_DIGITS;
      for (let i = 0; i < MAX_ATTEMPTS; i++) {
        const suffix = randomInt(0, max)
          .toString()
          .padStart(COLLISION_SUFFIX_DIGITS, '0');
        const name = `${base}#${suffix}`;
        if (!(await this.userService.isUsernameTaken(name))) return name;
      }
    }

    const prefix = authType === AuthType.GUEST ? 'Guest' : 'Player';
    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      const digits = randomInt(0, 10_000_000).toString().padStart(7, '0');
      const name = `${prefix}#${digits}`;
      if (!(await this.userService.isUsernameTaken(name))) return name;
    }

    return `${prefix}#${nanoIdAlnum()}`;
  }

  /** Exchanges Google auth code for tokens and resolves Play Games player id. */
  async getUserDataGoogle(authCode: string): Promise<GoogleUserData> {
    // Dev fake codes never reach Google and never sign anyone in (fake-google-link.ts).
    if (isFakeGoogleCode(authCode)) throw fakeGoogleRefused();
    try {
      // Empty redirect_uri matches Android/Unity/Play Games server auth codes
      // (same as the old axios flow which omitted redirect_uri entirely).
      const client = new OAuth2Client(
        process.env.GOOGLE_CLIENT_ID,
        process.env.GOOGLE_CLIENT_SECRET,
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

      // Authentication #16 / Legal #1: name and provider user id only; the
      // email claim is not needed and never kept.
      if (!payload || !payload.sub) {
        throw new InternalServerErrorException('Failed to login with google!');
      }

      // Google Play Games player profile (requires games_lite scope in the auth code)
      const playGamesRes = await client.request<{ playerId: string }>({
        url: 'https://games.googleapis.com/games/v1/players/me',
      });

      return {
        sub: playGamesRes.data?.playerId ?? payload.sub,
        // Present when the auth code includes the `profile` scope.
        given_name: payload.given_name,
        name: payload.name,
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

      // The email claims are dropped here (Authentication #16 / Legal #1).
      return { sub: payload.sub };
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

      // Redis returns hash fields as strings: compare epoch ms, not string vs Date.
      // A missing or unparseable expiresAt counts as expired.
      const expiresAtMs = new Date(findSession.expiresAt).getTime();
      if (!Number.isFinite(expiresAtMs) || expiresAtMs <= Date.now()) {
        await this.revokeSession(user_id);
        return null;
      }

      return findSession;
    } catch (error) {
      this.rethrowHttpError(`verifySession userId=${user_id}`, error);
    }
  }

  /** The stored session id while that session is ACTIVE and not expired, else null. */
  private async activeSessionId(user_id: string): Promise<string | null> {
    const stored = (await this.redisService.hgetall(
      `sessions:${user_id}`,
    )) as unknown as SessionHash | null;

    // A hash without a session_id can exist: the language mirror writes `lang` alone.
    if (
      !stored?.session_id ||
      Number(stored.status) !== SessionStatus.ACTIVE ||
      !(new Date(stored.expiresAt).getTime() > Date.now())
    ) {
      return null;
    }

    return stored.session_id;
  }

  /**
   * Authentication #26: true when `session_id` was ended by a sign-in elsewhere,
   * i.e. the account has another session that is active now. No stored session
   * (signed out, revoked, blocked, deleted) or an expired one is not a
   * replacement. A refresh keeps its session_id, so a stale token of the same
   * session never counts. A Redis error reads as "not replaced": the caller
   * still answers the plain 401.
   */
  async isSessionReplaced(
    session_id: string,
    user_id: string,
  ): Promise<boolean> {
    try {
      const active = await this.activeSessionId(user_id);
      return active !== null && active !== session_id;
    } catch (error) {
      this.logger.warn(`isSessionReplaced userId=${user_id}: ${String(error)}`);
      return false;
    }
  }

  /** The 401 for a token without a live session, with `code` SESSION_REPLACED when another device took over. */
  async noActiveSession(
    session_id: string,
    user_id: string,
  ): Promise<UnauthorizedException> {
    const message = 'No active session, please login again!';

    if (!(await this.isSessionReplaced(session_id, user_id))) {
      return new UnauthorizedException(message);
    }

    return new UnauthorizedException({
      statusCode: HttpStatus.UNAUTHORIZED,
      error: 'Unauthorized',
      code: SESSION_REPLACED,
      message,
    });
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

    // Authentication #26: the session this sign-in ends, told below once the new one is stored.
    const replacedSession = await this.activeSessionId(user_id);

    //Store session data in redis + warm related caches
    await Promise.all([
      Promise.all([
        this.redisService.hset(`sessions:${user_id}`, {
          session_id: createdSession,
          user_id: user_id,
          hashedToken: refresh_token_hashed,
          // BF49 (TC-219): a new session has no previous refresh token
          prevHashedToken: '',
          rotatedAt: 0,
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

    if (replacedSession) {
      this.socketService.endReplacedSession(replacedSession);
    }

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
          firstName: await this.generateUniqueUserName(
            AuthType.GOOGLE,
            firstProviderName(userData.given_name, userData.name),
          ),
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
            await this.refuseInactiveSignIn(
              String(findUser._id),
              'User account is not active!',
            );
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
          await this.refuseInactiveSignIn(
            String(findUser._id),
            'User account is not active!',
          );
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
      const [{ access_token, refresh_token }, providers] = await Promise.all([
        this.createSession(userId),
        this.getUserProviderTypes(userId),
      ]);

      const lvl = levelProgress(
        findUser?.level ?? newUser.level,
        findUser?.totalXp ?? newUser.totalXp,
      );

      const data: UserDocType = {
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
        currentBase_XP: lvl.currentBaseXp,
        xpFillImage_Percentage: lvl.fill,
        is_max_level: lvl.isMaxLevel,
        tutorial_progress: findUser
          ? findUser.tutorialProgress
          : newUser.tutorialProgress,
        live_status: UserLiveStatus.ONLINE,
        providers,
        // LC-R28: Lobby mode card; Drift Duel for a new Captain or when off.
        selected_mode: await this.userService.resolveSelectedMode(
          findUser?.selectedMode,
        ),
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
          firstName: await this.generateUniqueUserName(
            AuthType.APPLE,
            appleLoginDto.first_name,
          ),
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
            await this.refuseInactiveSignIn(
              String(findUser._id),
              'User account is not active!',
            );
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
          await this.refuseInactiveSignIn(
            String(findUser._id),
            'User account is not active!',
          );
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
      const [{ access_token, refresh_token }, providers] = await Promise.all([
        this.createSession(userId),
        this.getUserProviderTypes(userId),
      ]);

      const lvl = levelProgress(
        findUser?.level ?? newUser.level,
        findUser?.totalXp ?? newUser.totalXp,
      );

      const data: UserDocType = {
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
        currentBase_XP: lvl.currentBaseXp,
        xpFillImage_Percentage: lvl.fill,
        is_max_level: lvl.isMaxLevel,
        tutorial_progress: findUser
          ? findUser.tutorialProgress
          : newUser.tutorialProgress,
        live_status: UserLiveStatus.ONLINE,
        providers,
        // LC-R28: Lobby mode card; Drift Duel for a new Captain or when off.
        selected_mode: await this.userService.resolveSelectedMode(
          findUser?.selectedMode,
        ),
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

  /** Marks the user offline and tears down socket presence. */
  private async goOffline(user_id: string): Promise<void> {
    await Promise.all([
      this.userService.updateById(user_id, {
        liveStatus: UserLiveStatus.OFFLINE,
      }),
      this.socketService.finalizeLogoutPresence(user_id),
    ]);
  }

  /**
   * Ends whatever session the account has (block, suspension, deletion):
   * clears the session key, marks the user offline and tears down presence.
   */
  async revokeSession(user_id: string): Promise<void> {
    await Promise.all([
      this.goOffline(user_id),
      this.redisService.del(`sessions:${user_id}`),
    ]);
  }

  /**
   * Sign-in on a non-active account (M13). A temporary suspension that has
   * run out is lifted and sign-in goes on; a suspended account gets the
   * APP-12 data (reason, length, case, support token) with the usual message;
   * any other block keeps the plain refusal.
   */
  private async refuseInactiveSignIn(
    userId: string,
    message: string,
  ): Promise<void> {
    const refusal = await this.suspensions.signInRefusal(userId);
    if (refusal === 'lifted') return;
    if (!refusal) throw new BadRequestException(message);
    throw new BadRequestException({
      statusCode: 400,
      error: 'Bad Request',
      message,
      ...refusal,
    });
  }

  /**
   * Sign-out of one device: ends its own session only. BF62: when a sign-in on
   * another device took the account over after the guard let this call through,
   * that session, its presence and its socket stay; this device's socket was
   * already dropped by the sign-in.
   */
  async logout(user_id: string, session_id: string) {
    try {
      const userLang = await this.gameSettingService.getUserLang(user_id);
      const ended = await this.redisService.delIfField(
        `sessions:${user_id}`,
        'session_id',
        session_id,
      );
      // not revokeSession: its unconditional delete would reopen the gap
      if (ended) {
        await this.goOffline(user_id);
      }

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
   * A non-ACTIVE account is refused (400 ACCOUNT_NOT_ACTIVE) and its session revoked.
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
      // BF49 (TC-219): a request that waited on the lock raced another one
      // with the same token, so the grace below is not for it
      let waited = false;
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
        waited = true;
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
          throw await this.noActiveSession(tokenDecoded.session_id, userId);
        }

        let isMatch = await this.matchesRefreshToken(
          refresh_token,
          findSession.hashedToken,
        );
        // BF49 (QA TC-219): the previous token inside the grace window (the
        // phone never saved the pair of the last rotation). It rotates again;
        // the previous token and its window stay as they were. Not for a
        // request that waited on the lock: that is a concurrent duplicate, and
        // exactly one of those wins (as before).
        let previous = false;
        const rotatedAt = Number(findSession.rotatedAt);
        if (
          !isMatch &&
          !waited &&
          !!findSession.prevHashedToken &&
          Number.isFinite(rotatedAt) &&
          rotatedAt > 0 &&
          Date.now() - rotatedAt <= this.REFRESH_REUSE_GRACE_MS
        ) {
          previous = await this.matchesRefreshToken(
            refresh_token,
            findSession.prevHashedToken,
          );
          isMatch = previous;
          if (previous) {
            console.warn(
              `Refresh with the previous token for user: ${userId} (inside the grace window)`,
            );
          }
        }

        if (!isMatch) {
          // Under Redis lock, a waiter often holds the pre-rotation token after
          // another request already refreshed. Reject without killing the session
          // (full revoke-on-reuse remains in the commented legacy path / future grace window).
          console.warn(
            `Refresh token mismatch for user: ${userId} (rejected, session kept)`,
          );
          throw new UnauthorizedException('Invalid refresh token!');
        }

        // A block written while the session is live (admin panel, DB edit)
        // must end it: no new tokens, session revoked, same wording as sign-in.
        const accStatus = await this.userService.findAccStatusById(userId);
        if (accStatus !== UserAccStatus.ACTIVE) {
          await this.revokeSession(userId);
          if (accStatus === null) {
            throw new UnauthorizedException(
              'No active session, please login again!',
            );
          }
          throw new BadRequestException({
            statusCode: 400,
            code: ACCOUNT_NOT_ACTIVE,
            message: 'User account is not active',
          });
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

        // BF62: only into the session checked above. A sign-in on another
        // device (or a sign-out) can land in between; writing this token into
        // its session would sign that device out at its next refresh.
        const stored = await this.redisService.hsetIfField(
          `sessions:${userId}`,
          'session_id',
          tokenDecoded.session_id,
          {
            hashedToken: new_refresh_token_hashed,
            // BF49 (TC-219): the token just used stays valid for the grace
            // window (a reuse of the previous one keeps the first window)
            ...(previous
              ? {}
              : {
                  prevHashedToken: findSession.hashedToken,
                  rotatedAt: Date.now(),
                }),
            expiresAt: new Date(Date.now() + this.REFRESH_TOKEN_TTL_MS),
            lang: userLang,
          },
          this.REFRESH_TOKEN_TTL_MS,
        );
        if (!stored) {
          throw await this.noActiveSession(tokenDecoded.session_id, userId);
        }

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

      const { authId, issuedSecret, findUserAuthProvider } =
        await this.resolveGuestCredentials(guestLoginDto);
      let guestSecret = issuedSecret;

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
            authId,
            guestSecret
              ? { secretHash: this.hashGuestSecret(guestSecret) }
              : undefined,
          ),
          this.playerRankService.findByRank(newUser.rank, Language.ENGLISH),
        ]);

        if (!bind.created) {
          // Lost a signup race on a legacy client id: the winning row does not carry our secret.
          guestSecret = null;
          findUser = await this.userService.findByIdFullDoc(bind.userId, true);
          if (findUser.accStatus !== UserAccStatus.ACTIVE) {
            await this.refuseInactiveSignIn(
              String(findUser._id),
              'User account is not active',
            );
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
          await this.refuseInactiveSignIn(
            String(findUser._id),
            'User account is not active',
          );
        }

        await this.getUserAccDelReq(String(findUser._id));
      }

      if (!findUser && !newUser) {
        throw new InternalServerErrorException(
          'Something went wrong in signup!',
        );
      }

      const userId = findUser ? String(findUser._id) : newUser.id;
      const [{ access_token, refresh_token }, providers, userLang] =
        await Promise.all([
          this.createSession(userId),
          this.getUserProviderTypes(userId),
          this.gameSettingService.getUserLang(userId),
        ]);

      const lvl = levelProgress(
        findUser?.level ?? newUser.level,
        findUser?.totalXp ?? newUser.totalXp,
      );

      const data: UserDocType = {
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
        currentBase_XP: lvl.currentBaseXp,
        xpFillImage_Percentage: lvl.fill,
        is_max_level: lvl.isMaxLevel,
        tutorial_progress: findUser
          ? findUser.tutorialProgress
          : newUser.tutorialProgress,
        live_status: UserLiveStatus.ONLINE,
        providers,
        // LC-R28: Lobby mode card; Drift Duel for a new Captain or when off.
        selected_mode: await this.userService.resolveSelectedMode(
          findUser?.selectedMode,
        ),
      };

      return {
        message: this.localService.translateByI18(
          'common.LoggedInSuccessfully',
          userLang,
        ),
        data,
        access_token,
        refresh_token,
        ...(guestSecret ? { guest_id: authId, guest_secret: guestSecret } : {}),
      };
    } catch (error) {
      this.rethrowLoginError('loginAsGuest', error);
    }
  }

  /**
   * Guest credential check (P0). Server-issued id + secret for new guests; secret verified for returning
   * guests; legacy auth_id-only login only while GUEST_LEGACY_LOGIN is on and the account has no secret.
   */
  private async resolveGuestCredentials(dto: GuestLoginDto): Promise<{
    authId: string;
    issuedSecret: string | null;
    findUserAuthProvider: Awaited<
      ReturnType<UserAuthProviderService['findByAuthTypeAndAuthId']>
    >;
  }> {
    const clientId = dto.auth_id?.trim();

    if (!clientId) {
      return {
        authId: `g_${randomUUID()}`,
        issuedSecret: randomBytes(32).toString('base64url'),
        findUserAuthProvider: null,
      };
    }

    const provider = await this.userAuthProviderService.findByAuthTypeAndAuthId(
      AuthType.GUEST,
      clientId,
    );
    const storedHash = provider?.metaData?.secretHash as string | undefined;

    if (dto.guest_secret) {
      if (
        !provider ||
        !storedHash ||
        !this.guestSecretMatches(dto.guest_secret, storedHash)
      ) {
        throw new UnauthorizedException('Invalid guest credentials');
      }
      return {
        authId: clientId,
        issuedSecret: null,
        findUserAuthProvider: provider,
      };
    }

    const legacyAllowed = process.env.GUEST_LEGACY_LOGIN !== 'false';
    if (!legacyAllowed || storedHash) {
      throw new UnauthorizedException('Guest secret required');
    }

    if (!dto.claim_secret) {
      return {
        authId: clientId,
        issuedSecret: null,
        findUserAuthProvider: provider,
      };
    }

    const secret = randomBytes(32).toString('base64url');
    if (provider) {
      const claimed = await this.userAuthProviderService.setSecretHashIfMissing(
        String(provider._id),
        this.hashGuestSecret(secret),
      );
      if (!claimed) {
        throw new UnauthorizedException('Guest secret required');
      }
    }
    return {
      authId: clientId,
      issuedSecret: secret,
      findUserAuthProvider: provider,
    };
  }

  private hashGuestSecret(secret: string): string {
    return createHash('sha256').update(secret).digest('hex');
  }

  private guestSecretMatches(secret: string, storedHash: string): boolean {
    const a = Buffer.from(this.hashGuestSecret(secret), 'hex');
    const b = Buffer.from(storedHash, 'hex');
    return a.length === b.length && timingSafeEqual(a, b);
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

      // Before the provider token check, so a limited account costs no Google/Apple call.
      await this.takeLinkAction(userId);

      const existingUserProviders =
        await this.userAuthProviderService.findByUserIdAndAuthType(
          userId,
          authType,
        );

      const hasAuthType = existingUserProviders
        ? existingUserProviders.authType === authType
        : false;

      if (hasAuthType) {
        throw new ConflictException({
          code: AuthLinkCode.PROVIDER_ALREADY_LINKED,
          message: 'Auth provider of this type already linked to user account',
        });
      }

      let authId: string;
      let metaData: Record<string, unknown> | undefined;

      if (authType === AuthType.GOOGLE) {
        if (!auth_code) {
          throw new BadRequestException('Google auth code is required');
        }

        if (isFakeGoogleCode(auth_code)) {
          // Editor tests only (fake-google-link.ts): local dev server with fake receipts on, or a
          // listed test Captain (FAKE_GOOGLE_LINK_PLAYER_IDS) on a non-production server.
          const fakeId = fakeGoogleAuthId(
            auth_code,
            process.env,
            findUser.playerId,
          );
          if (!fakeId) {
            this.logger.warn(`fake Google link refused userId=${userId}`);
            throw fakeGoogleRefused();
          }
          this.logger.warn(
            `fake Google link userId=${userId} playerId=${findUser.playerId} (dev server or FAKE_GOOGLE_LINK_PLAYER_IDS)`,
          );
          authId = fakeId;
          metaData = { fake: true };
        } else {
          const userData = await this.getUserDataGoogle(auth_code);
          authId = userData.sub;
        }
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

      // Rule 9: blocked, never merged. The client shows SET-10a, or SET-10c to a guest (BF82).
      if (existingAuthProvider) {
        throw await this.linkConflictFor(
          userId,
          authType,
          authId,
          String(existingAuthProvider.userId),
        );
      }

      try {
        await this.userAuthProviderService.create({
          userId,
          authType,
          authId,
          ...(metaData ? { metaData } : {}),
        });
      } catch (error) {
        if (error instanceof ConflictException) {
          // Lost the unique-index race: the winner owns the identity now.
          const winner =
            await this.userAuthProviderService.findByAuthTypeAndAuthId(
              authType,
              authId,
            );
          throw await this.linkConflictFor(
            userId,
            authType,
            authId,
            winner ? String(winner.userId) : null,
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

      // accountLinked / showLinkPrompt on /user/find change with the providers.
      await this.userService.invalidateProfileCaches(userId);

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

  /**
   * BF82 (Authentication #9, SET-10d): a guest's "Switch to this account".
   * Spends the one-time ticket of its LINK_CONFLICT (the identity the server
   * verified then), so no second provider code is needed: Google's code is
   * single-use and the link already spent it. Nothing is merged: the device
   * signs in to the provider's account (Rule 26: that account's session on
   * another phone ends, APP-14) and the guest is deleted as in Legal Rule 3, at
   * once, without the 30-day grace (`scheduleGuestDeletion`).
   *
   * Safe to retry: every check runs before anything changes, and the guest's
   * deletion is the last step that can fail. A failure before it leaves the
   * guest as it was and puts the ticket back, so the guest can try again.
   * Answers with the `/auth/login/google` body.
   */
  async switchToLinkedAccount(guestId: string): Promise<LoginUserRes> {
    try {
      const ticket = this.parseSwitchTicket(
        await this.redisService.getdel(this.switchTicketKey(guestId)),
      );
      if (!ticket) throw this.switchNotAvailable();

      if (!(await this.isGuestOnly(guestId))) {
        throw new ForbiddenException({
          code: AuthLinkCode.SWITCH_GUEST_ONLY,
          message: 'Only a guest account can switch accounts',
        });
      }

      // The provider must still belong to the account the conflict named.
      const owner = await this.userAuthProviderService.findByAuthTypeAndAuthId(
        ticket.authType,
        ticket.authId,
      );
      if (
        !owner ||
        String(owner.userId) !== ticket.ownerId ||
        ticket.ownerId === guestId
      ) {
        throw this.switchNotAvailable();
      }

      const ownerId = ticket.ownerId;
      const target = await this.userService.findByIdFullDoc(ownerId, true);
      if (target.accStatus !== UserAccStatus.ACTIVE) {
        // As at sign-in (APP-12 data); the guest is left as it is.
        await this.refuseInactiveSignIn(ownerId, 'User account is not active!');
      }

      let res: LoginUserRes;
      try {
        res = await this.switchTargetSignIn(ownerId, target);
        // Last step that can fail: from here the switch stands.
        await this.scheduleGuestDeletion(guestId);
      } catch (error) {
        // The guest is as it was; let it try again.
        await this.restoreSwitchTicket(guestId, ticket);
        throw error;
      }
      await this.retireGuest(guestId);

      this.logger.log(`guest switched userId=${guestId} to=${ownerId}`);
      return res;
    } catch (error) {
      this.rethrowLoginError(`switchToLinkedAccount userId=${guestId}`, error);
    }
  }

  /** BF82: the provider account's sign-in, as `/auth/login/google` answers it. */
  private async switchTargetSignIn(
    ownerId: string,
    target: FindByIdFullUserType,
  ): Promise<LoginUserRes> {
    await this.getUserAccDelReq(ownerId);

    const [{ access_token, refresh_token }, providers, userLang] =
      await Promise.all([
        this.createSession(ownerId),
        this.getUserProviderTypes(ownerId),
        this.gameSettingService.getUserLang(ownerId),
      ]);

    const lvl = levelProgress(target.level, target.totalXp);
    const data: UserDocType = {
      id: String(target.playerId),
      first_name: target.firstName,
      last_name: target.lastName,
      picture: target.picture,
      totalCoins: target.totalCoins,
      totalTickets: target.totalTickets,
      totalRc: target.totalRc ?? 0,
      totalRg: target.totalRg ?? 0,
      totalXp: target.totalXp,
      totalDriftScore: target.totalDriftScore,
      rank_text: target.rankText,
      rank_id: target.rank,
      level: target.level,
      level_target: target.levelTarget,
      currentBase_XP: lvl.currentBaseXp,
      xpFillImage_Percentage: lvl.fill,
      is_max_level: lvl.isMaxLevel,
      tutorial_progress: target.tutorialProgress,
      live_status: UserLiveStatus.ONLINE,
      providers,
      selected_mode: await this.userService.resolveSelectedMode(
        target.selectedMode,
      ),
    };

    const message = this.localService.translateByI18(
      'common.LoggedInSuccessfully',
      userLang,
    );

    return { message, data, access_token, refresh_token };
  }

  /**
   * BF82 (Authentication #9, Legal Rule 3): the guest a switch leaves is deleted
   * at once, without the 30-day grace. It goes through the account-deletion
   * request like any other, due now, so the purge job (every minute) runs the
   * same steps and retries as after 30 days: match history and board rows stay
   * as "Deleted Captain"; name, profile, friends, blocks, chat text and Username
   * go; the RC ledger stays without identity; a crew leader hands over.
   * A request already open (its own Settings request, or a retried switch) is
   * brought forward instead of a second one; a purge already running is left.
   */
  private async scheduleGuestDeletion(guestId: string): Promise<void> {
    const now = new Date();
    const open = await this.deleteAccReqService.findOpenByUserId(guestId);
    if (open) {
      if (
        open.status === DeleteAccReqStatus.PENDING &&
        new Date(open.deleteAt).getTime() > now.getTime()
      ) {
        await this.deleteAccReqService.updateById(String(open._id), {
          deleteAt: now,
        });
      }
      return;
    }
    await this.deleteAccReqService.create({
      userId: guestId,
      requestedAt: now,
      deleteAt: now,
    });
  }

  /** A switch that failed before it stood can be tried again (best effort). */
  private async restoreSwitchTicket(
    guestId: string,
    ticket: { authType: AuthType; authId: string; ownerId: string },
  ): Promise<void> {
    try {
      await this.redisService.set(
        this.switchTicketKey(guestId),
        ticket,
        SWITCH_TICKET_TTL_S,
      );
    } catch (error) {
      this.logger.warn(
        `switch ticket not restored userId=${guestId}: ${String(error)}`,
      );
    }
  }

  private switchNotAvailable(): BadRequestException {
    return new BadRequestException({
      code: AuthLinkCode.SWITCH_NOT_AVAILABLE,
      message: 'Nothing to switch to. Link the account again.',
    });
  }

  private parseSwitchTicket(
    raw: string | null,
  ): { authType: AuthType; authId: string; ownerId: string } | null {
    if (!raw) return null;
    try {
      const t = JSON.parse(raw) as {
        authType?: unknown;
        authId?: unknown;
        ownerId?: unknown;
      };
      if (
        (t.authType === AuthType.GOOGLE || t.authType === AuthType.APPLE) &&
        typeof t.authId === 'string' &&
        typeof t.ownerId === 'string'
      ) {
        return { authType: t.authType, authId: t.authId, ownerId: t.ownerId };
      }
    } catch {
      // unreadable ticket: nothing to switch to
    }
    return null;
  }

  /**
   * BF82: until the purge job deletes it (within a minute), the guest a switch
   * leaves can't be reached: sign-in off, push tokens and session gone. Nothing
   * moves to the new account. Runs after the switch stands, so it never fails
   * it; the purge revokes the session and blocks the account again anyway.
   */
  private async retireGuest(guestId: string): Promise<void> {
    const steps: [string, () => Promise<unknown>][] = [
      [
        'guest sign-in',
        async () => {
          const guestRow =
            await this.userAuthProviderService.findByUserIdAndAuthType(
              guestId,
              AuthType.GUEST,
            );
          if (guestRow && guestRow.status === AuthProviderStatus.ACTIVE) {
            await this.userAuthProviderService.updateById(
              String(guestRow._id),
              { status: AuthProviderStatus.DISABLED },
            );
          }
        },
      ],
      // The phone's token moves to the new account at its next registration;
      // until then no push for the old guest may reach it.
      ['push tokens', async () => this.deviceTokens?.deleteByUserId(guestId)],
      ['session', async () => this.revokeSession(guestId)],
      [
        'profile caches',
        async () => this.userService.invalidateProfileCaches(guestId),
      ],
    ];
    for (const [name, run] of steps) {
      try {
        await run();
      } catch (error) {
        this.logger.warn(
          `retired guest ${name} kept userId=${guestId}: ${String(error)}`,
        );
      }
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

      await this.takeLinkAction(userId);

      // Disabled/unlinked rows must not satisfy the “keep one method” rule.
      const activeProviders =
        await this.userAuthProviderService.findActiveByUserId(userId);

      const existingAuthProvider =
        activeProviders.find((provider) => provider.authType === authType) ??
        undefined;

      if (!existingAuthProvider) {
        throw new BadRequestException({
          code: AuthLinkCode.PROVIDER_NOT_LINKED,
          message: 'Auth provider not found or not active',
        });
      }

      // Rule 10: the last sign-in method stays; the client shows SET-10b.
      if (activeProviders.length < 2) {
        throw new ConflictException({
          code: AuthLinkCode.UNLINK_BLOCKED,
          message: 'At least one auth provider is required',
        });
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
      await this.userService.invalidateProfileCaches(userId);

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
