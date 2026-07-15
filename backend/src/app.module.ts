import {
  MiddlewareConsumer,
  Module,
  NestModule,
  RequestMethod,
} from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { ConfigModule } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { Connection } from 'mongoose';
import { JwtModule } from '@nestjs/jwt';
import { UserModule } from './modules/user/user.module';
import { AuthModule } from './modules/auth/auth.module';
import { RedisModule } from './modules/redis/redis.module';
import { AuthMiddleware } from './middlewares/auth/auth.middleware';
import { GamemodeModule } from './modules/gamemode/gamemode.module';
import { PlayerlevelModule } from './modules/playerlevel/playerlevel.module';
import { CarModule } from './modules/car/car.module';
import { ClientConfigModule } from './modules/client-config/client-config.module';
import { LeaderboardModule } from './modules/leaderboard/leaderboard.module';
import { GameSettingModule } from './modules/game-setting/game-setting.module';
import { SocketModule } from './modules/socket/socket.module';
import { DailyRewardModule } from './modules/daily-reward/daily-reward.module';
import { FeedbackQuestionModule } from './modules/feedback-question/feedback-question.module';
import { FeedbackModule } from './modules/feedback/feedback.module';
import { AchievementModule } from './modules/achievement/achievement.module';
import { ItemModule } from './modules/item/item.module';
import { RewardModule } from './modules/reward/reward.module';
import { RewardTransactionModule } from './modules/reward-transaction/reward-transaction.module';
import { PlayerRankModule } from './modules/player-rank/player-rank.module';
import { I18nModule } from 'nestjs-i18n';
import { CustomRoomModule } from './modules/custom-room/custom-room.module';
import path from 'path';
import { MatchHistoryModule } from './modules/match-history/match-history.module';
import { MatchPlayerDataModule } from './modules/match-player-data/match-player-data.module';
import { AchievementProgressModule } from './modules/achievement-progress/achievement-progress.module';
import { AssetDataModule } from './modules/asset-data/asset-data.module';
import { GameDataModule } from './modules/game-data/game-data.module';
import { GameOpenModule } from './modules/game-open/game-open.module';
import { DeleteAccReqModule } from './modules/delete-acc-req/delete-acc-req.module';
import { GameDataTransactionModule } from './modules/game-data-transaction/game-data-transaction.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    MongooseModule.forRoot(process.env.MONGODB_URI!, {
      onConnectionCreate: (connection: Connection) => {
        connection.on('connected', () => console.log('Connected to MongoDB!!'));

        connection.on('disconnected', () =>
          console.log('MongoDB disconnected'),
        );

        connection.on('error', (err) => console.log('MongoDB Error: ', err));
      },
    }),
    JwtModule.register({ global: true }),
    I18nModule.forRoot({
      fallbackLanguage: 'en',
      loaderOptions: {
        path: path.join(__dirname, '/i18n/'),
        watch: true,
      },
    }),
    RedisModule,
    UserModule,
    AuthModule,
    GamemodeModule,
    PlayerlevelModule,
    CarModule,
    ClientConfigModule,
    LeaderboardModule,
    GameSettingModule,
    SocketModule,
    DailyRewardModule,
    FeedbackQuestionModule,
    FeedbackModule,
    AchievementModule,
    AchievementProgressModule,
    AssetDataModule,
    GameDataModule,
    GameOpenModule,
    DeleteAccReqModule,
    GameDataTransactionModule,
    ItemModule,
    RewardModule,
    RewardTransactionModule,
    PlayerRankModule,
    MatchHistoryModule,
    MatchPlayerDataModule,
    CustomRoomModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply(AuthMiddleware)
      .exclude(
        { path: '/', method: RequestMethod.GET },
        { path: 'health-check', method: RequestMethod.GET },
        { path: 'admin/auth/signup/{*splat}', method: RequestMethod.ALL },
        { path: 'admin/auth/login/{*splat}', method: RequestMethod.ALL },
        { path: 'admin/auth/refresh', method: RequestMethod.GET },
        { path: 'admin/feedback-question/findall', method: RequestMethod.ALL },
        { path: 'admin/feedback/create', method: RequestMethod.ALL },
      )
      .forRoutes('*');
  }
}
