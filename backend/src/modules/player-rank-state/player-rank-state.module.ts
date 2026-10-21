import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { PlayerRankStateService } from './player-rank-state.service';
import { PlayerRankStateRepository } from './repositories/player-rank-state.repository';
import {
  PlayerRankState,
  PlayerRankStateSchema,
} from './schemas/player-rank-state.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: PlayerRankState.name, schema: PlayerRankStateSchema },
    ]),
  ],
  providers: [PlayerRankStateService, PlayerRankStateRepository],
  exports: [PlayerRankStateService],
})
export class PlayerRankStateModule {}
