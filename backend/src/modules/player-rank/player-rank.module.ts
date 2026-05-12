import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { PlayerRankRepository } from './repository/player-rank.repository';
import { RewardModule } from '../reward/reward.module';
import { RewardItemModule } from '../reward-item/reward-item.module';
import { PlayerRankService } from './player-rank.service';
import { PlayerRankController } from './player-rank.controller';
import { PlayerRankSchema } from './schemas/player-rank.schema';
import { PlayerRank } from './schemas/player-rank.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: PlayerRank.name, schema: PlayerRankSchema },
    ]),
    RewardModule,
    RewardItemModule,
  ],
  controllers: [PlayerRankController],
  providers: [PlayerRankService, PlayerRankRepository],
  exports: [PlayerRankService],
})
export class PlayerRankModule {}
