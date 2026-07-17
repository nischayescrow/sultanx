import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AchievementProgressModule } from '../achievement-progress/achievement-progress.module';
import { DailyRewardModule } from '../daily-reward/daily-reward.module';
import { GameSettingModule } from '../game-setting/game-setting.module';
import { LeaderboardModule } from '../leaderboard/leaderboard.module';
import { PlayerRankModule } from '../player-rank/player-rank.module';
import { RedisModule } from '../redis/redis.module';
import { UserRepository } from './repositories/user.repository';
import { User, UserSchema } from './schemas/user.schema';
import { UserController } from './user.controller';
import { UserService } from './user.service';

@Module({
  imports: [
    MongooseModule.forFeature([{ name: User.name, schema: UserSchema }]),
    forwardRef(() => LeaderboardModule),
    forwardRef(() => GameSettingModule),
    forwardRef(() => DailyRewardModule),
    forwardRef(() => AchievementProgressModule),
    PlayerRankModule,
    RedisModule,
  ],
  controllers: [UserController],
  providers: [UserService, UserRepository],
  exports: [UserService],
})
export class UserModule {}
