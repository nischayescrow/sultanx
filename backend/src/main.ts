import { NestFactory } from '@nestjs/core';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Logger, ValidationPipe } from '@nestjs/common';
import cookie from '@fastify/cookie';
import { AppModule } from './app.module';
import { RedisIoAdapter } from './modules/socket/redis-io.adapter';
import { isAllowedCorsOrigin } from './modules/redis/presence.constants';
import { allowEmptyJsonBody } from './common/fastify/allow-empty-json-body';
import {
  hardenedServerOptions,
  registerSecurityHeaders,
} from './common/fastify/http-hardening';

// Safety net: a stray rejected promise (e.g. a Redis blip inside a socket hook
// Nest does not await) must be logged, not stop the server for every player.
process.on('unhandledRejection', (reason) => {
  new Logger('Process').error(
    `Unhandled promise rejection: ${reason instanceof Error ? (reason.stack ?? reason.message) : String(reason)}`,
  );
});

/** Creates the Fastify app, wires WebSockets/validation, and listens on PORT. */
async function bootstrap() {
  // trustProxy + bodyLimit come from TRUST_PROXY / HTTP_BODY_LIMIT_BYTES (P0.2.7).
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter(hardenedServerOptions()),
  );

  const redisIoAdapter = new RedisIoAdapter(app);
  await redisIoAdapter.connectToRedis();
  app.useWebSocketAdapter(redisIoAdapter);
  app.enableShutdownHooks();

  // Unity-first CORS (same as Socket.IO): no Origin → allow; browsers need allowlist.
  app.enableCors({
    origin: async (origin: string | undefined) => isAllowedCorsOrigin(origin),
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Accept', 'Authorization', 'Auth'],
    credentials: true,
  });

  // Security headers first, so early replies (426 below) carry them too.
  registerSecurityHeaders(app.getHttpAdapter().getInstance(), {
    hsts: process.env.HTTPS_ONLY === 'true',
  });

  // HTTPS-only behind a TLS-terminating proxy (X-Forwarded-Proto from TRUST_PROXY hops).
  if (process.env.HTTPS_ONLY === 'true') {
    app
      .getHttpAdapter()
      .getInstance()
      .addHook('onRequest', async (req, reply) => {
        if (req.protocol !== 'https' && !req.url.startsWith('/health')) {
          return reply.code(426).send({ message: 'HTTPS required' });
        }
      });
  }

  // Cookie parser (Fastify plugin)
  // Cast: @fastify/cookie typings disagree with Nest FastifyAdapter's register().
  await app.register(
    cookie as unknown as Parameters<NestFastifyApplication['register']>[0],
  );

  // Validation pipe
  app.useGlobalPipes(
    new ValidationPipe({
      stopAtFirstError: true,
      forbidNonWhitelisted: true,
      transform: true,
      whitelist: true,
    }),
  );

  // Nest registers its JSON parser during init. Replace it after that,
  // before listen, so an empty application/json body is accepted.
  await app.init();
  allowEmptyJsonBody(app.getHttpAdapter().getInstance());

  await app.listen(process.env.PORT ?? 3000, '0.0.0.0');
}
bootstrap();
