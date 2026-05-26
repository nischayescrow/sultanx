import {
  BadRequestException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { UserService } from '../user/user.service';
import { TokenService } from './token.service';
import {
  LoginUserRes,
  NewSessionResType,
  SessionHash,
  SessionStatus,
  verifySessionRes,
} from './types/auth.type';
import {
  AuthType,
  UserAccStatus,
  UserLiveStatus,
} from '../user/schemas/user.schema';
import { EmailLoginDto } from './dto/emailLogin.dto';
import * as bcrypt from 'bcrypt';
import { REDIS_CLIENT } from '../redis/redis.constant';
import Redis from 'ioredis';
import { randomUUID } from 'crypto';
import { EmailSignupDto } from './dto/emailSignup.dto';
import { UserDocType } from '../user/types/user.type';

@Injectable()
export class AuthService {
  constructor(
    private readonly userService: UserService,
    private readonly tokenService: TokenService,
    @Inject(REDIS_CLIENT) private redis: Redis,
  ) {}

  async verifySession(
    session_id: string,
    user_id: string,
  ): Promise<verifySessionRes | null> {
    try {
      const findSession = (await this.redis.hgetall(
        `sessions:${user_id}`,
      )) as unknown as SessionHash;

      // console.log('verifySession-findSession: ', findSession);

      if (
        !findSession ||
        findSession.session_id !== session_id ||
        Number(findSession.status) !== SessionStatus.ACTIVE
      ) {
        return null;
      }

      const findUser = await this.userService.findById(findSession.user_id);

      // console.log('verifySession-findUser: ', findUser);

      if (
        !findUser ||
        !findUser.data ||
        findUser.data.acc_status !== UserAccStatus.ACTIVE
      ) {
        return null;
      }

      return {
        session: findSession,
        user: findUser.data,
      };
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

    const refresh_token_expires = new Date(
      Date.now() + 7 * 24 * 60 * 60 * 1000,
    );

    const refresh_token_hashed = await bcrypt.hash(refresh_token, 10);
    // console.log('refresh_token_hashed: ', refresh_token_hashed);

    //Store session data in redis
    await this.redis.hset(`sessions:${user_id}`, {
      session_id: createdSession,
      user_id: user_id,
      hashedToken: refresh_token_hashed,
      status: SessionStatus.ACTIVE,
      createdAt: Date.now(),
      expiresAt: refresh_token_expires,
    });

    await this.redis.pexpire(`sessions:${user_id}`, 7 * 24 * 60 * 60 * 1000);

    return {
      session_id: createdSession,
      access_token,
      refresh_token,
    };
  }

  async singupWithEmail(createUserDto: EmailSignupDto) {
    try {
      // Create user
      const createUserRes = await this.userService.create({
        auth_type: AuthType.EMAIL,
        auth_id: createUserDto.email,
        password: createUserDto.password,
        first_name: createUserDto.first_name,
        last_name: createUserDto.last_name,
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

  async loginWithEmail(emailLoginDto: EmailLoginDto): Promise<LoginUserRes> {
    try {
      let findUser = await this.userService.findByAuthId(
        emailLoginDto.email,
        true,
      );

      if (!findUser || !findUser.data) {
        throw new UnauthorizedException('Incorrect credentials!');
      }

      // console.log('findUser.data: ', findUser.data);

      if (findUser.data.acc_status !== UserAccStatus.ACTIVE) {
        throw new BadRequestException('User account is not active');
      }

      // check password here
      const isMatch = await bcrypt.compare(
        emailLoginDto.password,
        findUser.data.password as string,
      );

      if (!isMatch) {
        throw new UnauthorizedException('Incorrect credentials!');
      }

      const { access_token, refresh_token } = await this.createSession(
        findUser.data.id,
      );

      let data: UserDocType = {
        id: findUser.data.id,
        first_name: findUser.data.first_name,
        last_name: findUser.data.last_name,
        auth_id: findUser.data.auth_id,
        auth_id_verified: findUser.data.auth_id_verified,
        picture: findUser.data.picture,
        avatar_id: findUser.data.avatar_id,
        totalCoins: findUser.data.totalCoins,
        totalTickets: findUser.data.totalTickets,
        totalXp: findUser.data.totalXp,
        totalDriftScore: findUser.data.totalDriftScore,
        acc_status: findUser.data.acc_status,
        live_status: findUser.data.live_status,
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

  async logout(user_id: string) {
    try {
      await this.redis.del(`sessions:${user_id}`);

      await this.userService.updateById(user_id, {
        live_status: UserLiveStatus.OFFLINE,
      });

      return {
        status: true,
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

      // console.log('refresh_tokenDecoded: ', tokenDecoded);

      const userData = await this.verifySession(
        tokenDecoded.session_id,
        tokenDecoded.user_id,
      );

      // console.log('userData: ', userData);

      if (!userData) {
        throw new UnauthorizedException(
          'No active session, please login again!',
        );
      }

      const isMatch = await bcrypt.compare(
        refresh_token,
        userData.session.hashedToken,
      );

      if (!isMatch) {
        throw new UnauthorizedException();
      }

      // const {
      //   access_token: new_access_token,
      //   refresh_token: new_refresh_token,
      // } = await this.createSession(userData.user.id);

      const new_access_token = await this.tokenService.signAccessToken({
        session_id: tokenDecoded.session_id,
        user_id: tokenDecoded.user_id,
      });

      const new_refresh_token = await this.tokenService.signRefreshToken({
        session_id: tokenDecoded.session_id,
        user_id: tokenDecoded.user_id,
      });

      const refresh_token_expires = new Date(
        Date.now() + 7 * 24 * 60 * 60 * 1000,
      );

      const refresh_token_hashed = await bcrypt.hash(refresh_token, 10);

      //Store session data in redis
      await this.redis.hset(`sessions:${tokenDecoded.user_id}`, {
        hashedToken: refresh_token_hashed,
        // expiresAt: refresh_token_expires,
      });

      // await this.redis.pexpire(
      //   `sessions:${tokenDecoded.user_id}`,
      //   7 * 24 * 60 * 60 * 1000,
      // );

      const data: UserDocType = {
        id: userData.user.id,
        first_name: userData.user.first_name,
        last_name: userData.user.last_name,
        auth_id: userData.user.auth_id,
        auth_id_verified: userData.user.auth_id_verified,
        picture: userData.user.picture,
        avatar_id: userData.user.avatar_id,
        totalCoins: userData.user.totalCoins,
        totalTickets: userData.user.totalTickets,
        totalXp: userData.user.totalXp,
        totalDriftScore: userData.user.totalDriftScore,
        acc_status: userData.user.acc_status,
        live_status: userData.user.live_status,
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
}
