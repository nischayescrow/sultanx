import { forwardRef, Module } from '@nestjs/common';
import { UserService } from './user.service';
import { UserController } from './user.controller';
import { MongooseModule } from '@nestjs/mongoose';
import { User, UserSchema } from './schemas/user.schema';
import { UserRepository } from './repositories/user.repository';
import { UserNameHistoryRepository } from './repositories/user-name-history.repository';
import {
  UserNameHistory,
  UserNameHistorySchema,
} from './schemas/user-name-history.schema';
import { GameSettingModule } from '../game-setting/game-setting.module';
import { FriendReqModule } from '../friend-req/friend-req.module';
import { LeaderboardModule } from '../leaderboard/leaderboard.module';
import { GamemodeModule } from '../gamemode/gamemode.module';
import { DailyRewardModule } from '../daily-reward/daily-reward.module';
import { AchievementProgressModule } from '../achievement-progress/achievement-progress.module';
import { LevelProgressModule } from '../level-progress/level-progress.module';
import { PlayerlevelModule } from '../playerlevel/playerlevel.module';
import { PlayerInventoryModule } from '../player-inventory/player-inventory.module';
import { PlayerRankModule } from '../player-rank/player-rank.module';
import { DeleteAccReqModule } from '../delete-acc-req/delete-acc-req.module';
import { FeedbackModule } from '../feedback/feedback.module';
import { GameOpenModule } from '../game-open/game-open.module';
import { MatchPlayerDataModule } from '../match-player-data/match-player-data.module';
import { RankProgressModule } from '../rank-progress/rank-progress.module';
import { PlayerRankStateModule } from '../player-rank-state/player-rank-state.module';
import { RecentPlayerModule } from '../recent-player/recent-player.module';
import { RedisModule } from '../redis/redis.module';
import { LocalizationModule } from '../localization/localization.module';
import { GameDataTrxnModule } from '../game-data-transaction/game-data-transaction.module';
import { UserAuthProviderModule } from '../user-auth-provider/user-auth-provider.module';
import { AssetDataModule } from '../assetData/assetData.module';
import { CarConfigModule } from '../car-config/car-config.module';
import { SocketModule } from '../socket/socket.module';
import { AuthModule } from '../auth/auth.module';
import { AdminGuard } from '@/common/guards/admin.guard';
import { MissionModule } from '../mission/mission.module';
import { MissionProgressModule } from '../mission-progress/mission-progress.module';
import { InboxModule } from '../inbox/inbox.module';
import { NotifModule } from '../notif/notif.module';
import { PlayerBlockModule } from '../player-block/player-block.module';
import { PlaySessionModule } from '../play-session/play-session.module';
import { WalletModule } from '../wallet/wallet.module';
import { AccountPurgeModule } from '../account-purge/account-purge.module';
import { RemoteConfigModule } from '../config/config.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: User.name, schema: UserSchema },
      { name: UserNameHistory.name, schema: UserNameHistorySchema },
    ]),
    forwardRef(() => GameSettingModule),
    forwardRef(() => FriendReqModule),
    forwardRef(() => LeaderboardModule),
    forwardRef(() => DailyRewardModule),
    forwardRef(() => AchievementProgressModule),
    forwardRef(() => LevelProgressModule),
    forwardRef(() => PlayerlevelModule),
    forwardRef(() => PlayerInventoryModule),
    forwardRef(() => PlayerRankModule),
    forwardRef(() => DeleteAccReqModule),
    forwardRef(() => FeedbackModule),
    forwardRef(() => GameOpenModule),
    forwardRef(() => MatchPlayerDataModule),
    forwardRef(() => RankProgressModule),
    forwardRef(() => PlayerRankStateModule),
    forwardRef(() => RecentPlayerModule),
    forwardRef(() => GameDataTrxnModule),
    forwardRef(() => UserAuthProviderModule),
    forwardRef(() => AssetDataModule),
    forwardRef(() => CarConfigModule),
    forwardRef(() => SocketModule),
    forwardRef(() => AuthModule),
    forwardRef(() => MissionModule),
    forwardRef(() => InboxModule),
    forwardRef(() => NotifModule),
    forwardRef(() => PlaySessionModule),
    forwardRef(() => WalletModule),
    AccountPurgeModule,
    RemoteConfigModule,
    MissionProgressModule,
    PlayerBlockModule,
    RedisModule,
    LocalizationModule,
  ],
  controllers: [UserController],
  providers: [
    UserService,
    UserRepository,
    UserNameHistoryRepository,
    AdminGuard,
  ],
  exports: [UserService, AdminGuard],
})
export class UserModule {}
