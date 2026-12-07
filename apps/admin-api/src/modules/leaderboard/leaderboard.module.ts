import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { GamemodeModule } from '../gamemode/gamemode.module';
import { UserModule } from '../user/user.module';
import {
  AdminLeaderboardController,
  LeaderboardController,
} from './leaderboard.controller';
import { LeaderboardService } from './leaderboard.service';
import { LeaderboardRepository } from './repositories/leaderboard.repository';
import { Leaderboard, LeaderboardSchema } from './schemas/leaderboard.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Leaderboard.name, schema: LeaderboardSchema },
    ]),
    forwardRef(() => UserModule),
    forwardRef(() => GamemodeModule),
  ],
  controllers: [LeaderboardController, AdminLeaderboardController],
  providers: [LeaderboardService, LeaderboardRepository],
  exports: [LeaderboardService, LeaderboardRepository],
})
export class LeaderboardModule {}
