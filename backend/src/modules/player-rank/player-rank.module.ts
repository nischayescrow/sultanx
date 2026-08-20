import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { PlayerRankRepository } from './repository/player-rank.repository';
import { PlayerRankService } from './player-rank.service';
import { PlayerRankController } from './player-rank.controller';
import { PlayerRank, PlayerRankSchema } from './schemas/player-rank.schema';
import { LocalizationModule } from '../localization/localization.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: PlayerRank.name, schema: PlayerRankSchema },
    ]),
    LocalizationModule,
  ],
  controllers: [PlayerRankController],
  providers: [PlayerRankService, PlayerRankRepository],
  exports: [PlayerRankService],
})
export class PlayerRankModule {}
