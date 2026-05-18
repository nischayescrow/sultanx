import {
  MiddlewareConsumer,
  Module,
  NestModule,
  RequestMethod,
} from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { Connection } from 'mongoose';
import { CacheModule } from '@nestjs/cache-manager';
import KeyvRedis, { createKeyv, Keyv } from '@keyv/redis';
import { AuthModule } from './modules/auth/auth.module';
import { RedisModule } from './modules/redis/redis.module';
import { JwtModule } from '@nestjs/jwt';
import { AuthMiddleware } from './middlewares/auth/auth.middleware';
import { ClientConfigModule } from './modules/client-config/client-config.module';
import { SocketModule } from './modules/socket/socket.module';
import { GameOpenModule } from './modules/game-open/game-open.module';
import { GameSettingModule } from './modules/game-setting/game-setting.module';
import { UserModule } from './modules/user/user.module';
import { FeedbackModule } from './modules/feedback/feedback.module';
import { GamemodeModule } from './modules/gamemode/gamemode.module';
import { MatchHistoryModule } from './modules/match-history/match-history.module';
import { LeaderboardModule } from './modules/leaderboard/leaderboard.module';
import { MatchPlayerDataModule } from './modules/match-player-data/match-player-data.module';
import { FriendReqModule } from './modules/friend-req/friend-req.module';
import { RecentPlayerModule } from './modules/recent-player/recent-player.module';
import { PlayerlevelModule } from './modules/playerlevel/playerlevel.module';
import { CarModule } from './modules/car/car.module';
import { PlayerInventoryModule } from './modules/player-inventory/player-inventory.module';
import { CarInventoryModule } from './modules/car-inventory/car-inventory.module';
import { TasksModule } from './modules/tasks/tasks.module';
import { DailyRewardModule } from './modules/daily-reward/daily-reward.module';
import { FirebaseModule } from './modules/firebase/firebase.module';
import { PushNotificationModule } from './modules/push-notification/push-notification.module';
import { FeedbackQuestionModule } from './modules/feedback-question/feedback-question.module';
import { RankProgressModule } from './modules/rank-progress/rank-progress.module';
import { LevelProgressModule } from './modules/level-progress/level-progress.module';
import { AchievementProgressModule } from './modules/achievement-progress/achievement-progress.module';
import { RewardModule } from './modules/reward/reward.module';
import { RewardTransactionModule } from './modules/reward-transaction/reward-transaction.module';
import { RewardItemModule } from './modules/reward-item/reward-item.module';
import { validate } from './config/env/env.validation';
import { I18nModule } from 'nestjs-i18n';
import path from 'path';

@Module({
  imports: [
    ConfigModule.forRoot({
      validate,
      isGlobal: true,
    }),
    MongooseModule.forRoot(process.env.MONGODB_URI!, {
      onConnectionCreate: (connection: Connection) => {
        connection.on('connected', () => console.log('Connected to MongoDB!!'));

        connection.on('disconnected', () =>
          console.log('MongoDB disconnected'),
        );

        connection.on('error', (err) => console.log('MongoDB Error: ', err));
      },
    }),
    CacheModule.registerAsync({
      isGlobal: true,
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: async (config: ConfigService) => {
        const keyv = createKeyv(config.get<string>('REDIS_URI'), {
          namespace: 'driftgame-cache',
          keyPrefixSeparator: ':',
        });

        keyv.ttl = config.get<number>('CACHE_TTL');

        const redisClient = keyv.store.client;

        redisClient.on('connect', () =>
          console.log('Connecetd to Redis-Cache'),
        );

        redisClient.on('disconnect', () =>
          console.log('Redis DB disconnected!!'),
        );

        redisClient.on('error', (err: any) =>
          console.log('Redis DB error: ', err),
        );

        return {
          stores: [keyv],
        };
      },
    }),
    JwtModule.register({
      global: true,
    }),
    I18nModule.forRoot({
      fallbackLanguage: 'en',
      loaderOptions: {
        path: path.join(__dirname, '/i18n/'),
        watch: true,
      },
    }),
    AuthModule,
    UserModule,
    RedisModule,
    ClientConfigModule,
    SocketModule,
    GameOpenModule,
    GameSettingModule,
    FeedbackModule,
    FeedbackQuestionModule,
    GamemodeModule,
    MatchHistoryModule,
    LeaderboardModule,
    MatchPlayerDataModule,
    FriendReqModule,
    RecentPlayerModule,
    CarModule,
    PlayerlevelModule,
    PlayerInventoryModule,
    CarInventoryModule,
    TasksModule,
    DailyRewardModule,
    FirebaseModule,
    PushNotificationModule,
    RankProgressModule,
    LevelProgressModule,
    AchievementProgressModule,
    RewardModule,
    RewardItemModule,
    RewardTransactionModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply(AuthMiddleware)
      .exclude(
        { path: 'auth/login/{*splat}', method: RequestMethod.ALL },
        { path: 'auth/signup/{*splat}', method: RequestMethod.ALL },
        { path: 'auth/refresh', method: RequestMethod.GET },
        { path: 'health', method: RequestMethod.GET },
      )
      .forRoutes('*');
  }
}
