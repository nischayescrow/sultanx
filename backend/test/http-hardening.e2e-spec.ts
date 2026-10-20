/**
 * P0.2.7.3 / P0.2.7.5 on a real Fastify server (no Mongo, no Redis):
 * - X-Forwarded-For from a direct client is ignored unless TRUST_PROXY trusts it.
 * - The global throttle keys signed-in calls by user and anonymous calls by IP,
 *   with the same guard order as AppModule (auth first, then throttle).
 * - Bodies over HTTP_BODY_LIMIT_BYTES get 413; every reply has the security headers.
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=http-hardening
 */
import {
  Body,
  CanActivate,
  Controller,
  ExecutionContext,
  Get,
  Injectable,
  Module,
  Post,
  Req,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { ThrottlerModule } from '@nestjs/throttler';
import type { FastifyRequest } from 'fastify';
import request from 'supertest';
import type { App } from 'supertest/types';
import { ThrottlerBehindProxyGuard } from '../src/common/guards/throttler-behind-proxy.guard';
import {
  SECURITY_HEADERS,
  hardenedServerOptions,
  registerSecurityHeaders,
} from '../src/common/fastify/http-hardening';

/** Stands in for AuthGuard: `x-test-user` plays the verified user id. */
@Injectable()
class StubAuthGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest<FastifyRequest>();
    const user = req.headers['x-test-user'];
    if (typeof user === 'string') req.user = user;
    return true;
  }
}

@Controller()
class ProbeController {
  @Get('whoami')
  whoami(@Req() req: FastifyRequest) {
    return { ip: req.ip, protocol: req.protocol };
  }

  @Post('echo')
  echo(@Body() body: unknown) {
    return { size: JSON.stringify(body).length };
  }
}

@Module({
  imports: [
    ThrottlerModule.forRoot({
      throttlers: [{ name: 'default', ttl: 60_000, limit: 2 }],
    }),
  ],
  controllers: [ProbeController],
  providers: [
    { provide: APP_GUARD, useClass: StubAuthGuard },
    { provide: APP_GUARD, useClass: ThrottlerBehindProxyGuard },
  ],
})
class ProbeModule {}

async function boot(env: NodeJS.ProcessEnv) {
  const moduleRef = await Test.createTestingModule({
    imports: [ProbeModule],
  }).compile();
  const app = moduleRef.createNestApplication<NestFastifyApplication>(
    new FastifyAdapter(hardenedServerOptions(env)),
  );
  registerSecurityHeaders(app.getHttpAdapter().getInstance(), {
    hsts: false,
  });
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  return { app, server: app.getHttpServer() as App };
}

const LOOPBACK = /^(::ffff:)?127\.0\.0\.1$|^::1$/;

describe('HTTP hardening (e2e, no DB)', () => {
  describe('default: no trusted proxy', () => {
    let app: NestFastifyApplication;
    let server: App;

    beforeAll(async () => {
      ({ app, server } = await boot({ HTTP_BODY_LIMIT_BYTES: '2048' }));
    });
    afterAll(() => app.close());

    it('ignores X-Forwarded-For / -Proto from a direct client', async () => {
      const res = await request(server)
        .get('/whoami')
        .set('X-Forwarded-For', '6.6.6.6')
        .set('X-Forwarded-Proto', 'https')
        .set('x-test-user', 'probe-a');
      expect(res.status).toBe(200);
      expect(res.body.ip).toMatch(LOOPBACK);
      expect(res.body.protocol).toBe('http');
    });

    it('limits anonymous calls per IP; a spoofed XFF does not reset it', async () => {
      const call = (xff: string) =>
        request(server).get('/whoami').set('X-Forwarded-For', xff);
      expect((await call('1.1.1.1')).status).toBe(200);
      expect((await call('2.2.2.2')).status).toBe(200);
      expect((await call('3.3.3.3')).status).toBe(429);
    });

    it('limits signed-in calls per user, not per shared IP', async () => {
      const as = (user: string) =>
        request(server).get('/whoami').set('x-test-user', user);
      expect((await as('nat-1')).status).toBe(200);
      expect((await as('nat-1')).status).toBe(200);
      expect((await as('nat-1')).status).toBe(429);
      // Same IP (carrier NAT), other player: own bucket.
      expect((await as('nat-2')).status).toBe(200);
    });

    it('rejects a body over the limit with 413', async () => {
      const res = await request(server)
        .post('/echo')
        .set('x-test-user', 'body-1')
        .send({ blob: 'x'.repeat(4096) });
      expect(res.status).toBe(413);
      const ok = await request(server)
        .post('/echo')
        .set('x-test-user', 'body-2')
        .send({ blob: 'x'.repeat(512) });
      expect(ok.status).toBe(201);
    });

    it('sends the security headers on 2xx, 404 and 429', async () => {
      const ok = await request(server).get('/whoami').set('x-test-user', 'h-1');
      const missing = await request(server).get('/nope');
      const limited = await request(server).get('/whoami');
      expect(limited.status).toBe(429);
      for (const res of [ok, missing, limited]) {
        for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
          expect(res.headers[k]).toBe(v);
        }
        expect(res.headers['strict-transport-security']).toBeUndefined();
      }
    });
  });

  describe('TRUST_PROXY=loopback (API behind a local proxy)', () => {
    let app: NestFastifyApplication;
    let server: App;

    beforeAll(async () => {
      ({ app, server } = await boot({ TRUST_PROXY: 'loopback' }));
    });
    afterAll(() => app.close());

    it('reads the client IP and protocol from the trusted hop', async () => {
      const res = await request(server)
        .get('/whoami')
        .set('X-Forwarded-For', '203.0.113.9')
        .set('X-Forwarded-Proto', 'https')
        .set('x-test-user', 'proxy-1');
      expect(res.body).toEqual({ ip: '203.0.113.9', protocol: 'https' });
    });
  });
});
