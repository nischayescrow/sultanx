import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { Connection } from 'mongoose';
import { ThrottlerModule } from '@nestjs/throttler';
import { ThrottlerStorageRedisService } from '@nest-lab/throttler-storage-redis';
import { AuthModule } from './modules/auth/auth.module';
import { RedisModule } from './modules/redis/redis.module';
import { JwtModule } from '@nestjs/jwt';
import { AuthGuard } from './common/guards/auth.guard';
import { ThrottlerBehindProxyGuard } from './common/guards/throttler-behind-proxy.guard';
import { RequestContextHook } from './common/request-context/request-context.hook';
import { ClientConfigModule } from './modules/client-config/client-config.module';
import { SocketModule } from './modules/socket/socket.module';
import { GameOpenModule } from './modules/game-open/game-open.module';
import { GameSettingModule } from './modules/game-setting/game-setting.module';
import { UserModule } from './modules/user/user.module';
import { FeedbackModule } from './modules/feedback/feedback.module';
import { VivoxModule } from './modules/vivox/vivox.module';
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
import { CatalogModule } from './modules/catalog/catalog.module';
import { CatalogAdminModule } from './modules/catalog-admin/catalog-admin.module';
import { TasksModule } from './modules/tasks/tasks.module';
import { DailyRewardModule } from './modules/daily-reward/daily-reward.module';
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
import { SeasonModule } from './modules/season/season.module';
import { PlayerRankStateModule } from './modules/player-rank-state/player-rank-state.module';
import { WalletModule } from './modules/wallet/wallet.module';
import { PlateAuctionModule } from './modules/plate-auction/plate-auction.module';
import { PlatesModule } from './modules/plates/plates.module';
import { RenameCardModule } from './modules/rename-card/rename-card.module';
import { QaTestAccountModule } from './modules/qa-test-account/qa-test-account.module';
// FUTURE: re-enable mission stack when battle-pass work resumes
// import { MissionModule } from './modules/mission/mission.module';
// import { MissionProgressModule } from './modules/mission-progress/mission-progress.module';
// import { MissionProgressTransactionModule } from './modules/mission-progress-transactions/mission-progress-transaction.module';
import { MissionModule } from './modules/mission/mission.module';
import { MissionProgressModule } from './modules/mission-progress/mission-progress.module';
import { MissionProgressTransactionModule } from './modules/mission-progress-transactions/mission-progress-transaction.module';
import { BattlePassModule } from './modules/battle-pass/battle-pass.module';
import { LiveEventsModule } from './modules/live-events/live-events.module';
import { AdminOverviewModule } from './modules/admin-overview/admin-overview.module';
import { AbAdminModule } from './modules/ab-admin/ab-admin.module';
import { IapModule } from './modules/iap/iap.module';
import { AchievementProgressTrxnModule } from './modules/achievement-progress-trxn/achievement-progress-trxn.module';
import { CrewModule } from './modules/crew/crew.module';
import { CrewConfigModule } from './modules/crew-config/crew-config.module';
import { ClockModule } from './modules/clock/clock.module';
import { ScoringModule } from './modules/scoring/scoring.module';
import { AdminAuditModule } from './modules/admin-audit/admin-audit.module';
import { MailerModule } from './modules/mailer/mailer.module';
import { WarehouseModule } from './modules/warehouse/warehouse.module';
import { RankedActivationModule } from './modules/ranked-activation/ranked-activation.module';
import { DesignChangeModule } from './modules/design-change/design-change.module';
import { RemoteConfigModule } from './modules/config/config.module';
import { ConfigAdminModule } from './modules/config-admin/config-admin.module';
import { LobbyPopupModule } from './modules/lobby-popup/lobby-popup.module';
import { ProfileModule } from './modules/profile/profile.module';
import { PlayerBlockModule } from './modules/player-block/player-block.module';
import { PlayerReportModule } from './modules/player-report/player-report.module';
import { PlayerRecordModule } from './modules/player-record/player-record.module';
import { FriendsModule } from './modules/friend-req/friends.module';
import { PlaySessionModule } from './modules/play-session/play-session.module';
import { MatchModule } from './modules/match/match.module';
import { TelemetryModule } from './modules/telemetry/telemetry.module';
import { AntiCheatModule } from './modules/anti-cheat/anti-cheat.module';
import { AntiCheatAdminModule } from './modules/anti-cheat/admin/anti-cheat-admin.module';
import { BotModule } from './modules/bot/bot.module';
import { MatchSettleModule } from './modules/match-settle/match-settle.module';
import { MatchmakingModule } from './modules/matchmaking/matchmaking.module';
import { CustomRoomModule } from './modules/custom-room/custom-room.module';
import { ReplayModule } from './modules/replay/replay.module';
import { InboxModule } from './modules/inbox/inbox.module';
import { NotifModule } from './modules/notif/notif.module';
import { LocalNotifModule } from './modules/notif-local/local-notif.module';
import { NotifSendersModule } from './modules/notif-senders/notif-senders.module';
import { ProfileViewsModule } from './modules/profile-views/profile-views.module';
import { SettingsModule } from './modules/settings/settings.module';
import { SupportModule } from './modules/support/support.module';
import { safeConnError } from '@/common/logging/safe-conn-error';

@Module({
  imports: [
    ConfigModule.forRoot({
      validate,
      isGlobal: true,
    }),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        // Options (not a client) so the storage owns the connection and
        // disconnects it in its onModuleDestroy on app.close().
        const throttleStorage = new ThrottlerStorageRedisService({
          host: config.getOrThrow<string>('REDIS_HOST'),
          port: parseInt(config.getOrThrow<string>('REDIS_PORT'), 10),
          username: config.get<string>('REDIS_USERNAME'),
          password: config.get<string>('REDIS_PASSWORD'),
          keyPrefix: 'driftgame:throttle:',
        });

        // BF84: never the whole error (its AUTH command holds the password).
        throttleStorage.redis.on('error', (err) =>
          console.log('Throttle Redis client error: ', safeConnError(err)),
        );

        return {
          throttlers: [
            {
              name: 'short',
              ttl: parseInt(
                config.getOrThrow<string>('THROTTLE_SHORT_TTL_MS'),
                10,
              ),
              limit: parseInt(
                config.getOrThrow<string>('THROTTLE_SHORT_LIMIT'),
                10,
              ),
            },
            {
              name: 'default',
              ttl: parseInt(config.getOrThrow<string>('THROTTLE_TTL_MS'), 10),
              limit: parseInt(config.getOrThrow<string>('THROTTLE_LIMIT'), 10),
            },
          ],
          storage: throttleStorage,
        };
      },
    }),
    MongooseModule.forRoot(process.env.MONGODB_URI!, {
      onConnectionCreate: (connection: Connection) => {
        connection.on('connected', () => console.log('Connected to MongoDB!!'));

        connection.on('disconnected', () =>
          console.log('MongoDB disconnected'),
        );

        connection.on('error', (err) =>
          console.log('MongoDB Error: ', safeConnError(err)),
        );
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
    // M28 R2 A27: POST /vivox/token (server-signed Vivox tokens)
    VivoxModule,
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
    CatalogModule,
    // M26c: ADM-15 / 15b / 15c item catalog admin API
    CatalogAdminModule,
    CarConfigModule,
    TasksModule,
    DailyRewardModule,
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
    PlateAuctionModule,
    PlatesModule,
    RenameCardModule,
    QaTestAccountModule,
    // FUTURE: mission / mission-progress / mission-progress-transactions
    // MissionModule,
    // MissionProgressModule,
    // MissionProgressTransactionModule,
    MissionModule,
    MissionProgressModule,
    MissionProgressTransactionModule,
    BattlePassModule,
    LiveEventsModule,
    AdminOverviewModule,
    AbAdminModule,
    IapModule,
    AchievementProgressTrxnModule,
    CrewModule,
    CrewConfigModule,
    ClockModule,
    ScoringModule,
    AdminAuditModule,
    MailerModule,
    WarehouseModule,
    RemoteConfigModule,
    ConfigAdminModule,
    RankedActivationModule,
    DesignChangeModule,
    LobbyPopupModule,
    ProfileModule,
    PlayerBlockModule,
    PlayerReportModule,
    PlayerRecordModule,
    FriendsModule,
    PlaySessionModule,
    MatchModule,
    TelemetryModule,
    AntiCheatModule,
    AntiCheatAdminModule,
    BotModule,
    MatchSettleModule,
    MatchmakingModule,
    CustomRoomModule,
    ReplayModule,
    InboxModule,
    NotifModule,
    // BF17: NT-001 / NT-002 local notifications + EX-031 / 032 hooks.
    LocalNotifModule,
    // BF25: NT-003 / 006 / 007 / 022 / 028 senders + permission re-ask.
    NotifSendersModule,
    // BF24: SOC-05 "Who viewed you" (VIP) + the view log.
    ProfileViewsModule,
    SettingsModule,
    SupportModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    RequestContextHook,
    // AuthGuard runs first so the throttler can key signed-in calls by user (P0.2.7.3).
    {
      provide: APP_GUARD,
      useClass: AuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: ThrottlerBehindProxyGuard,
    },
  ],
})
export class AppModule {}
