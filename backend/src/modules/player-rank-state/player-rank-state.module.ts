import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  PlayerRankState,
  PlayerRankStateSchema,
} from './schemas/player-rank-state.schema';
import { PlayerRankStateRepository } from './repositories/player-rank-state.repository';
import { PlayerRankStateService } from './player-rank-state.service';
import { RankProgressionService } from './rank-progression.service';
import { SeasonModule } from '../season/season.module';
import { UserModule } from '../user/user.module';
import { RankConfigModule } from '../rank-config/rank-config.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: PlayerRankState.name, schema: PlayerRankStateSchema },
    ]),
    SeasonModule,
    RankConfigModule,
    forwardRef(() => UserModule),
  ],
  providers: [
    PlayerRankStateService,
    PlayerRankStateRepository,
    RankProgressionService,
  ],
  exports: [PlayerRankStateService, RankProgressionService],
})
export class PlayerRankStateModule {}
