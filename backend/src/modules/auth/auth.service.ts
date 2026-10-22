import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  UnauthorizedException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { randomBytes, randomUUID } from 'crypto';
import { UserService } from '../user/user.service';
import {
  isStaffRole,
  UserAccStatus,
  UserLiveStatus,
  UserRole,
} from '../user/schemas/user.schema';
import { UserDoc, UserFullDoc } from '../user/types/user.type';
import { AuthType } from '../user-auth-provider/schemas/user-auth-provider.schema';
import { UserAuthProviderService } from '../user-auth-provider/user-auth-provider.service';
import { RedisService } from '../redis/redis.service';
import { EmailLoginDto } from './dto/emailLogin.dto';
import { EmailSignupDto } from './dto/emailSignup.dto';
import { TokenService } from './token.service';
import { readChallenge, signChallenge } from './login-challenge';
import {
  LoginPasswordChangeStep,
  LoginUserRes,
  NewSessionResType,
  REFRESH_TOKEN_TTL_MS,
  SessionHash,
  SessionStatus,
} from './types/auth.type';

/** Password step → new-password step window (after an ADM-47 reset). */
const PASSWORD_CHANGE_TTL_MS = 10 * 60_000;

@Injectable()
export class AuthService {
  private readonly refreshTokenTtlMs = REFRESH_TOKEN_TTL_MS;

  constructor(
    private readonly userService: UserService,
    private readonly userAuthProviderService: UserAuthProviderService,
    private readonly tokenService: TokenService,
    private readonly redisService: RedisService,
  ) {}

  getRefreshTokenTtlMs(): number {
    return this.refreshTokenTtlMs;
  }

  async verifySession(session_id: string, user_id: string): Promise<boolean> {
    const findSession = await this.getActiveSession(user_id);

    return !!findSession && findSession.session_id === session_id;
  }

  async createSession(user_id: string): Promise<NewSessionResType> {
    const createdSession = randomUUID();

    const [access_token, refresh_token] = await Promise.all([
      this.tokenService.signAccessToken({
        session_id: createdSession,
        user_id,
      }),
      this.tokenService.signRefreshToken({
        session_id: createdSession,
        user_id,
      }),
    ]);

    const refresh_token_hashed = await bcrypt.hash(refresh_token, 10);

    await this.persistSession(user_id, {
      session_id: createdSession,
      user_id,
      hashedToken: refresh_token_hashed,
      status: SessionStatus.ACTIVE,
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + this.refreshTokenTtlMs),
    });

    return {
      session_id: createdSession,
      access_token,
      refresh_token,
    };
  }

  /**
   * Signup creates ADMIN accounts, so it is open only until the first admin
   * exists. After that the caller must be a logged-in ADMIN.
   */
  async assertCanSignup(authorization?: string): Promise<void> {
    if (!(await this.userService.hasAdmin())) return;

    const [scheme, token] = authorization?.split(' ') ?? [];
    if (scheme !== 'Bearer' || !token) {
      throw new ForbiddenException('Only an admin can create admin accounts!');
    }

    const decoded = await this.tokenService.verifyAccessToken(token);
    if (
      !decoded?.session_id ||
      !decoded.user_id ||
      !(await this.verifySession(decoded.session_id, decoded.user_id))
    ) {
      throw new UnauthorizedException('No active session, please login again!');
    }

    const account = await this.userService.findById(decoded.user_id);
    if (account.data.role !== UserRole.ADMIN) {
      throw new ForbiddenException('Only an admin can create admin accounts!');
    }
  }

  async signupWithEmail(createUserDto: EmailSignupDto) {
    await this.createEmailAccount(createUserDto, UserRole.ADMIN);
    return {
      message: 'You have signed up successfully',
    };
  }

  /**
   * A staff account that signs in with username + password (ADM-01; the
   * username is stored as the EMAIL sign-in row's id). Used by signup (ADMIN)
   * and ADM-47. `mustChangePassword` makes the first sign-in set a new one.
   */
  async createEmailAccount(
    createUserDto: EmailSignupDto,
    role: UserRole,
    opts: { mustChangePassword?: boolean } = {},
  ): Promise<string> {
    const existingProvider =
      await this.userAuthProviderService.findByAuthTypeAndAuthId(
        AuthType.EMAIL,
        createUserDto.email,
      );

    if (existingProvider) {
      throw new BadRequestException('User already registered!');
    }

    const createResult = await this.userService.create({
      firstName: createUserDto.first_name,
      lastName: createUserDto.last_name,
      role,
    });

    const hashedPassword = await bcrypt.hash(createUserDto.password, 10);

    await this.userAuthProviderService.create({
      userId: createResult.userId,
      authType: AuthType.EMAIL,
      authId: createUserDto.email,
      metaData: {
        password: hashedPassword,
        ...(opts.mustChangePassword ? { mustChangePassword: true } : {}),
      },
    });

    return createResult.userId;
  }

  /**
   * ADM-01 sign-in: username + password only (decision 2026-10-22, no
   * two-step code). After an ADM-47 password reset the session starts only
   * once a new password is set (`password_change` step).
   */
  async loginWithEmail(
    emailLoginDto: EmailLoginDto,
  ): Promise<LoginUserRes | LoginPasswordChangeStep> {
    const authProvider =
      await this.userAuthProviderService.findByAuthTypeAndAuthId(
        AuthType.EMAIL,
        emailLoginDto.username,
      );

    if (!authProvider) {
      throw new UnauthorizedException('Incorrect credentials!');
    }

    const findUser = await this.userService.findById(
      String(authProvider.userId),
    );

    if (!findUser?.data) {
      throw new UnauthorizedException('Incorrect credentials!');
    }

    if (findUser.data.accStatus !== UserAccStatus.ACTIVE) {
      throw new BadRequestException('User account is not active');
    }

    if (!isStaffRole(findUser.data.role)) {
      throw new UnauthorizedException('Incorrect credentials!');
    }

    const hashedPassword = authProvider.metaData?.password as
      | string
      | undefined;

    if (!hashedPassword) {
      throw new UnauthorizedException('Incorrect credentials!');
    }

    const isMatch = await bcrypt.compare(
      emailLoginDto.password,
      hashedPassword,
    );

    if (!isMatch) {
      throw new UnauthorizedException('Incorrect credentials!');
    }

    if (authProvider.metaData?.mustChangePassword === true) {
      return {
        message: 'Set a new password to continue',
        password_change: true,
        challenge: signChallenge(
          findUser.data.id,
          this.challengeKey(),
          PASSWORD_CHANGE_TTL_MS,
        ),
      };
    }

    const { access_token, refresh_token } = await this.createSession(
      findUser.data.id,
    );

    return {
      message: 'You have logged in successfully',
      data: this.toAuthUserDoc(findUser.data),
      access_token,
      refresh_token,
    };
  }

  /** Sets the new password after a reset (one-time password), then signs in. */
  async changePassword(
    challenge: string,
    newPassword: string,
  ): Promise<LoginUserRes> {
    const userId = readChallenge(challenge, this.challengeKey());
    if (!userId) {
      throw new UnauthorizedException('Sign-in expired, please start again');
    }
    const provider = await this.userAuthProviderService.findByUserIdAndAuthType(
      userId,
      AuthType.EMAIL,
    );
    if (!provider || provider.metaData?.mustChangePassword !== true) {
      throw new UnauthorizedException('Sign-in expired, please start again');
    }
    const meta: Record<string, unknown> = {
      ...(provider.metaData ?? {}),
      password: await bcrypt.hash(newPassword, 10),
    };
    delete meta.mustChangePassword;
    await this.userAuthProviderService.updateById(String(provider._id), {
      metaData: meta,
    });

    const findUser = await this.userService.findById(userId);
    if (
      findUser.data.accStatus !== UserAccStatus.ACTIVE ||
      !isStaffRole(findUser.data.role)
    ) {
      throw new UnauthorizedException('Incorrect credentials!');
    }
    const { access_token, refresh_token } = await this.createSession(userId);
    return {
      message: 'Password set; you are signed in',
      data: this.toAuthUserDoc(findUser.data),
      access_token,
      refresh_token,
    };
  }

  /**
   * Password re-check for approvals and the kill switch (decision
   * 2026-10-22: replaces two-step codes). 403 when it does not match.
   */
  async assertPassword(userId: string | undefined, password: unknown) {
    const provider = userId
      ? await this.userAuthProviderService.findByUserIdAndAuthType(
          userId,
          AuthType.EMAIL,
        )
      : null;
    const hashed = provider?.metaData?.password as string | undefined;
    if (
      typeof password !== 'string' ||
      !password ||
      !hashed ||
      !(await bcrypt.compare(password, hashed))
    ) {
      throw new ForbiddenException('Password does not match');
    }
  }

  /**
   * ADM-47 reset: a one-time password, shown once to the ADMIN; the person
   * sets their own at the next sign-in. The current session ends.
   */
  async resetPassword(userId: string): Promise<string> {
    const provider = await this.userAuthProviderService.findByUserIdAndAuthType(
      userId,
      AuthType.EMAIL,
    );
    if (!provider) {
      throw new BadRequestException('This account has no username sign-in');
    }
    const oneTime = randomBytes(9).toString('base64url');
    await this.userAuthProviderService.updateById(String(provider._id), {
      metaData: {
        ...(provider.metaData ?? {}),
        password: await bcrypt.hash(oneTime, 10),
        mustChangePassword: true,
      },
    });
    await this.revokeSession(userId);
    return oneTime;
  }

  /** Key material for the password-change challenge MAC. */
  private challengeKey(): string {
    const key = process.env.ACCESS_TOKEN_SECRET;
    if (!key) throw new InternalServerErrorException('Auth is not configured');
    return key;
  }

  async logout(user_id: string) {
    await this.revokeSession(user_id);

    return {
      message: 'User logout successfully',
    };
  }

  async refreshToken(refresh_token: string): Promise<LoginUserRes> {
    const tokenDecoded =
      await this.tokenService.verifyRefreshToken(refresh_token);

    if (!tokenDecoded?.session_id || !tokenDecoded.user_id) {
      throw new UnauthorizedException();
    }

    const findSession = await this.getActiveSession(tokenDecoded.user_id);

    if (!findSession || findSession.session_id !== tokenDecoded.session_id) {
      throw new UnauthorizedException('No active session, please login again!');
    }

    const isMatch = await bcrypt.compare(
      refresh_token,
      findSession.hashedToken,
    );

    if (!isMatch) {
      await this.revokeSession(tokenDecoded.user_id);
      throw new UnauthorizedException('Invalid refresh token!');
    }

    const findUser = await this.userService.findById(findSession.user_id);

    if (!findUser?.data || findUser.data.accStatus !== UserAccStatus.ACTIVE) {
      throw new UnauthorizedException('No active session, please login again!');
    }

    if (!isStaffRole(findUser.data.role)) {
      throw new UnauthorizedException('No active session, please login again!');
    }

    const [new_access_token, new_refresh_token] = await Promise.all([
      this.tokenService.signAccessToken({
        session_id: tokenDecoded.session_id,
        user_id: tokenDecoded.user_id,
      }),
      this.tokenService.signRefreshToken({
        session_id: tokenDecoded.session_id,
        user_id: tokenDecoded.user_id,
      }),
    ]);

    const new_refresh_token_hashed = await bcrypt.hash(new_refresh_token, 10);

    await this.persistSession(tokenDecoded.user_id, {
      hashedToken: new_refresh_token_hashed,
      expiresAt: new Date(Date.now() + this.refreshTokenTtlMs),
    });

    return {
      message: 'You have logged in successfully',
      data: this.toAuthUserDoc(findUser.data),
      access_token: new_access_token,
      refresh_token: new_refresh_token,
    };
  }

  async revokeSession(user_id: string): Promise<void> {
    await Promise.all([
      this.userService.updateById(user_id, {
        liveStatus: UserLiveStatus.OFFLINE,
      }),
      this.redisService.del(`sessions:${user_id}`),
    ]);
  }

  private async persistSession(
    user_id: string,
    sessionData: Record<string, unknown>,
  ): Promise<void> {
    const sessionKey = `sessions:${user_id}`;

    await this.redisService.hset(sessionKey, sessionData);
    await this.redisService.pexpire(sessionKey, this.refreshTokenTtlMs);
  }

  private async getActiveSession(user_id: string): Promise<SessionHash | null> {
    const rawSession = await this.redisService.hgetall(`sessions:${user_id}`);

    if (!rawSession || Object.keys(rawSession).length === 0) {
      return null;
    }

    const findSession = this.parseSessionHash(rawSession);

    if (Number(findSession.status) !== SessionStatus.ACTIVE) {
      return null;
    }

    if (findSession.expiresAt < new Date()) {
      await this.revokeSession(user_id);
      return null;
    }

    return findSession;
  }

  private parseSessionHash(raw: Record<string, string>): SessionHash {
    return {
      session_id: raw.session_id,
      user_id: raw.user_id,
      hashedToken: raw.hashedToken,
      status: Number(raw.status),
      createdAt: new Date(raw.createdAt),
      expiresAt: new Date(raw.expiresAt),
      socket_id: raw.socket_id,
      socketStatus: raw.socketStatus,
      lastSeen: raw.lastSeen ? new Date(raw.lastSeen) : undefined,
    };
  }

  private toAuthUserDoc(user: UserFullDoc): UserDoc {
    return {
      id: user.id,
      playerId: user.playerId,
      firstName: user.firstName,
      lastName: user.lastName,
      picture: user.picture,
      totalCoins: user.totalCoins,
      totalTickets: user.totalTickets,
      totalRc: user.totalRc,
      totalRg: user.totalRg,
      totalXp: user.totalXp,
      totalDriftScore: user.totalDriftScore,
      rank: user.rank,
      rankText: user.rankText,
      level: user.level,
      tutorialProgress: user.tutorialProgress,
      accStatus: user.accStatus,
      role: user.role,
      liveStatus: user.liveStatus,
      primaryPlatform: user.primaryPlatform,
      createdAt: user.createdAt,
    };
  }
}
