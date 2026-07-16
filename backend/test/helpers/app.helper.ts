import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { getConnectionToken } from '@nestjs/mongoose';
import { Test, type TestingModule } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import Redis from 'ioredis';
import type { Connection } from 'mongoose';
import { App } from 'supertest/types';
import { AppModule } from '../../src/app.module';
import { LeaderboardService } from '../../src/modules/leaderboard/leaderboard.service';
import { LocalizationService } from '../../src/modules/localization/localization.service';
import { REDIS_CLIENT } from '../../src/modules/redis/redis.constant';

/**
 * Boots Nest like main.ts (ValidationPipe + cookie-parser).
 * Localization is stubbed so create/update do not depend on Lara.
 * Gamemode leaderboard seeding is stubbed to keep CRUD tests fast.
 */
export async function createE2eApp(): Promise<INestApplication<App>> {
  const moduleFixture: TestingModule = await Test.createTestingModule({
    imports: [AppModule],
  })
    .overrideProvider(LocalizationService)
    .useValue({
      translateText: async (text: string) => `ar:${text}`,
      translateByI18: async (key: string) => key,
    })
    .compile();

  const app = moduleFixture.createNestApplication();

  app.use(cookieParser());
  app.useGlobalPipes(
    new ValidationPipe({
      stopAtFirstError: true,
      forbidNonWhitelisted: true,
      transform: true,
      whitelist: true,
    }),
  );

  await app.init();

  const leaderboardService = app.get(LeaderboardService);
  jest
    .spyOn(leaderboardService, 'seedGameModeLeaderboards')
    .mockResolvedValue({ upserted: 0 });

  return app;
}

/** Closes Nest app plus Redis/Mongo handles so Jest can exit cleanly. */
export async function closeE2eApp(
  app: INestApplication<App>,
): Promise<void> {
  const redis = app.get<Redis>(REDIS_CLIENT);
  const mongo = app.get<Connection>(getConnectionToken());

  await app.close();

  if (redis.status !== 'end') {
    await redis.quit();
  }

  if (mongo.readyState !== 0) {
    await mongo.close();
  }
}
