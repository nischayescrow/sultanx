import { ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { getConnectionToken } from '@nestjs/mongoose';
import { Connection, Types } from 'mongoose';
import request from 'supertest';
import type { App } from 'supertest/types';
import { allowEmptyJsonBody } from '../../src/common/fastify/allow-empty-json-body';
import {
  hardenedServerOptions,
  registerSecurityHeaders,
} from '../../src/common/fastify/http-hardening';
import { AppModule } from '../../src/app.module';
import { RedisService } from '../../src/modules/redis/redis.service';
import { E2eMongoCleanup } from './mongo-cleanup';

export type GuestSession = {
  /**
   * Login `data.id`, i.e. the public 10-digit playerId (name kept for specs that
   * already send it as a playerId). Prefer `playerId` / `mongoId`.
   */
  userId: string;
  /** Public 10-digit playerId (login `data.id`). */
  playerId: string;
  /** Mongo `users._id` (access token `user_id` claim). */
  mongoId: string;
  accessToken: string;
  refreshToken: string;
  authId: string;
  raw: Record<string, unknown>;
};

export type E2eHarness = {
  app: NestFastifyApplication;
  server: App;
  connection: Connection;
  redis: RedisService;
  cleanup: E2eMongoCleanup;
  auth: (label?: string) => Promise<GuestSession>;
  authHeader: (token: string) => { Authorization: string };
  extractId: (body: unknown) => string | undefined;
};

/**
 * Boots the full Nest app the same way production does (Fastify + ValidationPipe).
 * Shared across e2e suites for speed; callers must `closeHarness` in afterAll.
 */
export async function createE2eHarness(): Promise<E2eHarness> {
  const cleanup = new E2eMongoCleanup();

  const moduleFixture: TestingModule = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();

  // Same trustProxy / bodyLimit / headers as main.ts (P0.2.7).
  const app = moduleFixture.createNestApplication<NestFastifyApplication>(
    new FastifyAdapter(hardenedServerOptions()),
  );
  registerSecurityHeaders(app.getHttpAdapter().getInstance(), {
    hsts: false,
  });

  app.useGlobalPipes(
    new ValidationPipe({
      stopAtFirstError: true,
      forbidNonWhitelisted: true,
      transform: true,
      whitelist: true,
    }),
  );

  // A failed init returns no harness, so afterAll can't close it: close the
  // half-built app here or its Redis/Mongo connections leak into later suites.
  try {
    await app.init();
    allowEmptyJsonBody(app.getHttpAdapter().getInstance());
    await app.getHttpAdapter().getInstance().ready();
  } catch (err) {
    await app.close().catch(() => undefined);
    throw err;
  }

  const server = app.getHttpServer() as App;
  const connection = app.get<Connection>(getConnectionToken());
  const redis = app.get(RedisService);

  const extractId = (body: unknown): string | undefined => {
    if (!body || typeof body !== 'object') return undefined;
    const b = body as Record<string, unknown>;
    const data = b.data as Record<string, unknown> | undefined;
    const candidates = [
      b.id,
      b._id,
      data?.id,
      data?._id,
      (b as { data?: { data?: { id?: string } } }).data?.data?.id,
    ];
    for (const c of candidates) {
      if (typeof c === 'string' && c.length > 0) return c;
      if (c && typeof c === 'object' && 'toString' in c) {
        const s = String(c);
        if (s && s !== '[object Object]') return s;
      }
    }
    return undefined;
  };

  const auth = async (label = ''): Promise<GuestSession> => {
    const authId = cleanup.makeGuestAuthId(label);
    const res = await request(server)
      .post('/auth/login/guest')
      .send({ auth_id: authId, primaryPlatform: 0 });

    if (res.status !== 200) {
      throw new Error(
        `Guest login failed (${res.status}): ${JSON.stringify(res.body)}`,
      );
    }

    const data = res.body?.data ?? {};
    const playerId = String(data.id ?? data._id ?? '');
    if (!playerId) {
      throw new Error(`Guest login missing user id: ${JSON.stringify(res.body)}`);
    }

    const mongoId = mongoIdFromAccessToken(res.body.access_token);
    cleanup.trackUser(mongoId);

    return {
      userId: playerId,
      playerId,
      mongoId,
      accessToken: res.body.access_token as string,
      refreshToken: res.body.refresh_token as string,
      authId,
      raw: res.body as Record<string, unknown>,
    };
  };

  return {
    app,
    server,
    connection,
    redis,
    cleanup,
    auth,
    authHeader: (token: string) => ({ Authorization: `Bearer ${token}` }),
    extractId,
  };
}

/** Mongo user `_id` from the access token `user_id` claim (login `data.id` is the playerId). */
export function mongoIdFromAccessToken(token: unknown): string {
  let userId: unknown;
  try {
    const payload = String(token).split('.')[1] ?? '';
    userId = (
      JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
        user_id?: unknown;
      }
    ).user_id;
  } catch {
    userId = undefined;
  }
  if (typeof userId !== 'string' || !Types.ObjectId.isValid(userId)) {
    throw new Error('Access token is missing a valid user_id claim');
  }
  return userId;
}

export async function closeHarness(h: E2eHarness): Promise<void> {
  try {
    const result = await h.cleanup.run(h.connection, h.redis);
    // eslint-disable-next-line no-console
    console.log(
      `[e2e cleanup] runId=${h.cleanup.runId} users=${result.users} docsRemoved≈${result.docs}`,
    );
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[e2e cleanup] failed', err);
  }

  await h.app.close();
}
