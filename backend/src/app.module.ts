import {
  MiddlewareConsumer,
  Module,
  NestModule,
  RequestMethod,
} from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { AuditInterceptor } from './common/interceptors/audit.interceptor';
import { AuditModule } from './modules/audit/audit.module';
import { GameConfigModule } from './modules/game-config/game-config.module';
import { GameApiModule } from './modules/game-api/game-api.module';
import { ItemCatalogModule } from './modules/item-catalog/item-catalog.module';
import { StaffModule } from './modules/staff/staff.module';
import { InboxModule } from './modules/inbox/inbox.module';
import { AntiCheatModule } from './modules/anti-cheat/anti-cheat.module';
import { PlayerLookupModule } from './modules/player-lookup/player-lookup.module';
import { PermissionGuard } from './common/access/permission.guard';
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
import { DailyRewardModule } from './modules/daily-reward/daily-reward.module';
import { FeedbackQuestionModule } from './modules/feedback-question/feedback-question.module';
import { FeedbackModule } from './modules/feedback/feedback.module';
import { AchievementModule } from './modules/achievement/achievement.module';
import { PlayerRankModule } from './modules/player-rank/player-rank.module';
import { I18nModule } from 'nestjs-i18n';
import path from 'path';
import { MatchHistoryModule } from './modules/match-history/match-history.module';
import { MatchPlayerDataModule } from './modules/match-player-data/match-player-data.module';
import { AchievementProgressModule } from './modules/achievement-progress/achievement-progress.module';
import { AssetDataModule } from './modules/asset-data/asset-data.module';
import { GameDataModule } from './modules/game-data/game-data.module';
import { GameOpenModule } from './modules/game-open/game-open.module';
import { DeleteAccReqModule } from './modules/delete-acc-req/delete-acc-req.module';
import { GameDataTransactionModule } from './modules/game-data-transaction/game-data-transaction.module';
import { StoreModule } from './modules/store/store.module';
import { ScoreConfigModule } from './modules/score-config/score-config.module';
import { RankConfigModule } from './modules/rank-config/rank-config.module';
import { ChallengeModule } from './modules/challenge/challenge.module';
import { FriendReqModule } from './modules/friend-req/friend-req.module';
import { LevelProgressModule } from './modules/level-progress/level-progress.module';
import { RankProgressModule } from './modules/rank-progress/rank-progress.module';
import { RecentPlayerModule } from './modules/recent-player/recent-player.module';
import { PlayerInventoryModule } from './modules/player-inventory/player-inventory.module';
import { CarConfigModule } from './modules/car-config/car-config.module';
import { SeasonModule } from './modules/season/season.module';
import { MissionModule } from './modules/mission/mission.module';
import { CrewModule } from './modules/crew/crew.module';
import { WalletModule } from './modules/wallet/wallet.module';
import { PlateAuctionModule } from './modules/plate-auction/plate-auction.module';
import { NotifModule } from './modules/notif/notif.module';
import { PlayerReportModule } from './modules/player-report/player-report.module';
import { SupportModule } from './modules/support/support.module';
import { TestAccountsModule } from './modules/test-accounts/test-accounts.module';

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
    StoreModule,
    ScoreConfigModule,
    RankConfigModule,
    ChallengeModule,
    FriendReqModule,
    LevelProgressModule,
    RankProgressModule,
    RecentPlayerModule,
    PlayerInventoryModule,
    CarConfigModule,
    SeasonModule,
    MissionModule,
    CrewModule,
    PlayerRankModule,
    MatchHistoryModule,
    MatchPlayerDataModule,
    WalletModule,
    PlateAuctionModule,
    AuditModule,
    GameApiModule,
    GameConfigModule,
    // M26c: ADM-15 / 15b / 15c item catalog (DriftGame catalog admin API)
    ItemCatalogModule,
    NotifModule,
    PlayerReportModule,
    SupportModule,
    TestAccountsModule,
    StaffModule,
    InboxModule,
    AntiCheatModule,
    PlayerLookupModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    { provide: APP_GUARD, useClass: PermissionGuard },
    { provide: APP_INTERCEPTOR, useClass: AuditInterceptor },
  ],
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
      )
      .forRoutes('*');
  }
}
