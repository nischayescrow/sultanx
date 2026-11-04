import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { PlateLeaseModule } from '../plate-lease/plate-lease.module';
import { AchievementProgressModule } from '../achievement-progress/achievement-progress.module';
import { CarConfigModule } from '../car-config/car-config.module';
import { DailyRewardModule } from '../daily-reward/daily-reward.module';
import { DeleteAccReqModule } from '../delete-acc-req/delete-acc-req.module';
import { FeedbackModule } from '../feedback/feedback.module';
import { FriendReqModule } from '../friend-req/friend-req.module';
import { GameDataTransactionModule } from '../game-data-transaction/game-data-transaction.module';
import { GameOpenModule } from '../game-open/game-open.module';
import { GameSettingModule } from '../game-setting/game-setting.module';
import { LeaderboardModule } from '../leaderboard/leaderboard.module';
import { LevelProgressModule } from '../level-progress/level-progress.module';
import { MatchPlayerDataModule } from '../match-player-data/match-player-data.module';
import { PlayerInventoryModule } from '../player-inventory/player-inventory.module';
import { PlayerRankModule } from '../player-rank/player-rank.module';
import { RankProgressModule } from '../rank-progress/rank-progress.module';
import { RecentPlayerModule } from '../recent-player/recent-player.module';
import { RedisModule } from '../redis/redis.module';
import { UserAuthProviderModule } from '../user-auth-provider/user-auth-provider.module';
import { UserRepository } from './repositories/user.repository';
import { User, UserSchema } from './schemas/user.schema';
import { UserController } from './user.controller';
import { UserService } from './user.service';
import { InboxModule } from '../inbox/inbox.module';
import { MissionProgressModule } from '../mission-progress/mission-progress.module';
import { PlayerRankStateModule } from '../player-rank-state/player-rank-state.module';
import { SupportModule } from '../support/support.module';

@Module({
  imports: [
    MongooseModule.forFeature([{ name: User.name, schema: UserSchema }]),
    forwardRef(() => LeaderboardModule),
    forwardRef(() => GameSettingModule),
    forwardRef(() => DailyRewardModule),
    forwardRef(() => AchievementProgressModule),
    forwardRef(() => FeedbackModule),
    forwardRef(() => GameOpenModule),
    forwardRef(() => MatchPlayerDataModule),
    forwardRef(() => GameDataTransactionModule),
    forwardRef(() => UserAuthProviderModule),
    forwardRef(() => DeleteAccReqModule),
    forwardRef(() => PlateLeaseModule),
    FriendReqModule,
    LevelProgressModule,
    RankProgressModule,
    RecentPlayerModule,
    PlayerInventoryModule,
    CarConfigModule,
    PlayerRankModule,
    RedisModule,
    InboxModule,
    MissionProgressModule,
    PlayerRankStateModule,
    SupportModule,
  ],
  controllers: [UserController],
  providers: [UserService, UserRepository],
  exports: [UserService],
})
export class UserModule {}
