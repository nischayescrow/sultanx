import { HttpException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import { RedisService } from '../redis/redis.service';
import { UserAuthProviderService } from '../user-auth-provider/user-auth-provider.service';
import { UserAccStatus, UserRole } from '../user/schemas/user.schema';
import { UserService } from '../user/user.service';
import { AuthService } from './auth.service';
import { TokenService } from './token.service';

const USER_ID = '650000000000000000000001';

/** The Redis calls AuthService makes, kept in memory (hash + mutex). */
class FakeRedis {
  hashes = new Map<string, Record<string, string>>();
  locks = new Map<string, string>();
  async hset(key: string, data: Record<string, unknown>) {
    const row = this.hashes.get(key) ?? {};
    for (const [k, v] of Object.entries(data)) {
      row[k] = v instanceof Date ? v.toISOString() : String(v);
    }
    this.hashes.set(key, row);
  }
  async hgetall(key: string) {
    return { ...(this.hashes.get(key) ?? {}) };
  }
  async pexpire() {
    return 1;
  }
  async del(key: string) {
    this.hashes.delete(key);
    return 1;
  }
  async tryLock(key: string, token: string) {
    if (this.locks.has(key)) return false;
    this.locks.set(key, token);
    return true;
  }
  async unlock(key: string, token: string) {
    if (this.locks.get(key) !== token) return false;
    this.locks.delete(key);
    return true;
  }
}

describe('AuthService', () => {
  let service: AuthService;
  let redis: FakeRedis;
  let account: { id: string; role: UserRole; accStatus: UserAccStatus };
  const sessionKey = `sessions:${USER_ID}`;
  const env = { ...process.env };

  beforeEach(async () => {
    process.env.ACCESS_TOKEN_SECRET = 'test-access-secret';
    process.env.REFRESH_TOKEN_SECRET = 'test-refresh-secret';
    process.env.ACCESS_EXPIRES_AT = '15m';
    process.env.REFRESH_EXPIRES_AT = '4h';
    delete process.env.ACCESS_EXPIRES_AT_MS;
    delete process.env.REFRESH_EXPIRES_AT_MS;
    redis = new FakeRedis();
    account = {
      id: USER_ID,
      role: UserRole.ADMIN,
      accStatus: UserAccStatus.ACTIVE,
    };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        TokenService,
        JwtService,
        {
          provide: UserService,
          useValue: {
            findById: async () => ({ data: { ...account } }),
            updateById: async () => undefined,
          },
        },
        { provide: UserAuthProviderService, useValue: {} },
        { provide: RedisService, useValue: redis },
      ],
    }).compile();
    service = module.get(AuthService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    process.env = { ...env };
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('refresh token (BF68 item 15)', () => {
    it('stores a SHA-256 hash, not bcrypt, and every refresh token is different (own jti)', async () => {
      const s1 = await service.createSession(USER_ID);
      const stored = redis.hashes.get(sessionKey)!.hashedToken;
      expect(stored).toMatch(/^[0-9a-f]{64}$/);
      // the same session, the same second: still two different tokens
      const r1 = await service.refreshToken(s1.refresh_token);
      const r2 = await service.refreshToken(r1.refresh_token);
      expect(
        new Set([s1.refresh_token, r1.refresh_token, r2.refresh_token]).size,
      ).toBe(3);
    });

    it('the current token works and is replaced by a new one', async () => {
      const s = await service.createSession(USER_ID);
      const r = await service.refreshToken(s.refresh_token);
      expect(r.refresh_token).not.toBe(s.refresh_token);
      await expect(
        service.refreshToken(r.refresh_token),
      ).resolves.toBeDefined();
    });

    it('the previous token still works inside the window', async () => {
      const s = await service.createSession(USER_ID);
      await service.refreshToken(s.refresh_token);
      await expect(
        service.refreshToken(s.refresh_token),
      ).resolves.toBeDefined();
    });

    it('the previous token after the window: 401 and the session ends', async () => {
      const s = await service.createSession(USER_ID);
      await service.refreshToken(s.refresh_token);
      const later = Date.now() + service.REFRESH_REUSE_GRACE_MS + 1_000;
      jest.spyOn(Date, 'now').mockReturnValue(later);
      await expect(service.refreshToken(s.refresh_token)).rejects.toThrow(
        UnauthorizedException,
      );
      expect(redis.hashes.has(sessionKey)).toBe(false);
    });

    it('two refreshes at the same moment both work, and both new tokens keep working', async () => {
      const s = await service.createSession(USER_ID);
      const [a, b] = await Promise.all([
        service.refreshToken(s.refresh_token),
        service.refreshToken(s.refresh_token),
      ]);
      expect(a.refresh_token).not.toBe(b.refresh_token);
      // whichever Set-Cookie the browser keeps, the next refresh is accepted
      await expect(
        service.refreshToken(a.refresh_token),
      ).resolves.toBeDefined();
      await expect(
        service.refreshToken(b.refresh_token),
      ).resolves.toBeDefined();
      expect(redis.hashes.has(sessionKey)).toBe(true);
    });

    it('a token that never belonged to the session ends it', async () => {
      const s = await service.createSession(USER_ID);
      const forged = await new TokenService(new JwtService()).signRefreshToken({
        session_id: s.session_id,
        user_id: USER_ID,
      });
      await expect(service.refreshToken(forged)).rejects.toThrow(
        UnauthorizedException,
      );
      expect(redis.hashes.has(sessionKey)).toBe(false);
    });

    it('a session saved with a bcrypt hash (before BF68) is not accepted: sign in again', async () => {
      const s = await service.createSession(USER_ID);
      redis.hashes.get(sessionKey)!.hashedToken =
        '$2b$10$abcdefghijklmnopqrstuuxyzxyzxyzxyzxyzxyzxyzxyzxyzxyzx';
      await expect(service.refreshToken(s.refresh_token)).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('staff made inactive since sign-in are refused (4cb4406)', async () => {
      const s = await service.createSession(USER_ID);
      account.accStatus = UserAccStatus.BLOCKED;
      await expect(service.refreshToken(s.refresh_token)).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('a refresh that waits too long for the lock answers 429', async () => {
      const s = await service.createSession(USER_ID);
      redis.locks.set(`adminRefreshLock:${USER_ID}`, 'someone-else');
      (
        service as unknown as { REFRESH_LOCK_RETRY_ATTEMPTS: number }
      ).REFRESH_LOCK_RETRY_ATTEMPTS = 2;
      (
        service as unknown as { REFRESH_LOCK_RETRY_DELAY_MS: number }
      ).REFRESH_LOCK_RETRY_DELAY_MS = 1;
      await expect(service.refreshToken(s.refresh_token)).rejects.toThrow(
        HttpException,
      );
    });
  });
});
