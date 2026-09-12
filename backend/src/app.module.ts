import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { ConfigModule } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { Connection } from 'mongoose';
import { AuthModule } from './modules/auth/auth.module';
import { RedisModule } from './modules/redis/redis.module';
import { JwtModule } from '@nestjs/jwt';
import { AuthGuard } from './common/guards/auth.guard';
import { RequestContextHook } from './common/request-context/request-context.hook';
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
import { RoomInviteModule } from './modules/room-invite/room-invite.module';
import { RecentPlayerModule } from './modules/recent-player/recent-player.module';
import { PlayerlevelModule } from './modules/playerlevel/playerlevel.module';
import { CarModule } from './modules/car/car.module';
import { PlayerInventoryModule } from './modules/player-inventory/player-inventory.module';
import { TasksModule } from './modules/tasks/tasks.module';
import { DailyRewardModule } from './modules/daily-reward/daily-reward.module';
import { FirebaseModule } from './modules/firebase/firebase.module';
import { PushNotificationModule } from './modules/push-notification/push-notification.module';
import { FeedbackQuestionModule } from './modules/feedback-question/feedback-question.module';
import { RankProgressModule } from './modules/rank-progress/rank-progress.module';
import { LevelProgressModule } from './modules/level-progress/level-progress.module';
import { AchievementProgressModule } from './modules/achievement-progress/achievement-progress.module';
import { validate } from './config/env/env.validation';
import { I18nModule } from 'nestjs-i18n';
import { LocalizationModule } from './modules/localization/localization.module';
import { DeleteAccReqModule } from './modules/delete-acc-req/delete-acc-req.module';
import path from 'path';
import { AssetDataModule } from './modules/assetData/assetData.module';
import { GameDataModule } from './modules/gameData/gameData.module';
import { GameDataTrxnModule } from './modules/game-data-transaction/game-data-transaction.module';
import { CarConfigModule } from './modules/car-config/car-config.module';
import { QueueModule } from './modules/queue/queue.module';
import { UserAuthProviderModule } from './modules/user-auth-provider/user-auth-provider.module';
import { StoreModule } from './modules/store/store.module';
import { ScoreConfigModule } from './modules/score-config/score-config.module';
import { ChallengeModule } from './modules/challenge/challenge.module';
import { RankConfigModule } from './modules/rank-config/rank-config.module';
// RankXP uses SeasonModule (temp seasonId=1). Mission / battle-pass stay off.
import { SeasonModule } from './modules/season/season.module';
import { PlayerRankStateModule } from './modules/player-rank-state/player-rank-state.module';
import { WalletModule } from './modules/wallet/wallet.module';
import { PlateLeaseModule } from './modules/plate-lease/plate-lease.module';
import { PlateAuctionModule } from './modules/plate-auction/plate-auction.module';
// FUTURE: re-enable mission stack when battle-pass work resumes
// import { MissionModule } from './modules/mission/mission.module';
// import { MissionProgressModule } from './modules/mission-progress/mission-progress.module';
// import { MissionProgressTransactionModule } from './modules/mission-progress-transactions/mission-progress-transaction.module';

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
    RoomInviteModule,
    RecentPlayerModule,
    CarModule,
    PlayerlevelModule,
    PlayerInventoryModule,
    CarConfigModule,
    TasksModule,
    DailyRewardModule,
    FirebaseModule,
    PushNotificationModule,
    RankProgressModule,
    LevelProgressModule,
    AchievementProgressModule,
    GameDataModule,
    AssetDataModule,
    GameDataTrxnModule,
    StoreModule,
    ScoreConfigModule,
    RankConfigModule,
    ChallengeModule,
    LocalizationModule,
    DeleteAccReqModule,
    QueueModule,
    UserAuthProviderModule,
    SeasonModule,
    PlayerRankStateModule,
    WalletModule,
    PlateLeaseModule,
    PlateAuctionModule,
    // FUTURE: mission / mission-progress / mission-progress-transactions
    // MissionModule,
    // MissionProgressModule,
    // MissionProgressTransactionModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    RequestContextHook,
    {
      provide: APP_GUARD,
      useClass: AuthGuard,
    },
  ],
})
export class AppModule {}
