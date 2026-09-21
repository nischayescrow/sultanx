import { forwardRef, Module } from '@nestjs/common';
import { LeaderboardService } from './leaderboard.service';
import { LeaderboardController } from './leaderboard.controller';
import { MongooseModule } from '@nestjs/mongoose';
import { Leaderboard, LeaderboardSchema } from './schemas/leaderboard.schema';
import { UserModule } from '../user/user.module';
import { LeaderboardRepository } from './repositories/leaderboard.repository';
import { GamemodeModule } from '../gamemode/gamemode.module';
import { SeasonModule } from '../season/season.module';
import { FriendReqModule } from '../friend-req/friend-req.module';
import { GameSettingModule } from '../game-setting/game-setting.module';
import { LocalizationModule } from '../localization/localization.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Leaderboard.name, schema: LeaderboardSchema },
    ]),
    forwardRef(() => UserModule),
    forwardRef(() => FriendReqModule),
    GamemodeModule,
    SeasonModule,
    GameSettingModule,
    LocalizationModule,
  ],
  controllers: [LeaderboardController],
  providers: [LeaderboardService, LeaderboardRepository],
  exports: [LeaderboardService],
})
export class LeaderboardModule {}
