import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { randomUUID } from 'crypto';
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
import {
  LoginUserRes,
  NewSessionResType,
  REFRESH_TOKEN_TTL_MS,
  SessionHash,
  SessionStatus,
} from './types/auth.type';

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
      role: UserRole.ADMIN,
    });

    const hashedPassword = await bcrypt.hash(createUserDto.password, 10);

    await this.userAuthProviderService.create({
      userId: createResult.userId,
      authType: AuthType.EMAIL,
      authId: createUserDto.email,
      metaData: {
        password: hashedPassword,
      },
    });

    return {
      message: 'You have signed up successfully',
    };
  }

  async loginWithEmail(emailLoginDto: EmailLoginDto): Promise<LoginUserRes> {
    const authProvider =
      await this.userAuthProviderService.findByAuthTypeAndAuthId(
        AuthType.EMAIL,
        emailLoginDto.email,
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

    const findSession = this.parseSessionHash(
      rawSession as Record<string, string>,
    );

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
