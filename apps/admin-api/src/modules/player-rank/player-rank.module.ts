import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { GameDataModule } from '../game-data/game-data.module';
import { LocalizationModule } from '../localization/localization.module';
import { RedisModule } from '../redis/redis.module';
import { PlayerRankController } from './player-rank.controller';
import { PlayerRankService } from './player-rank.service';
import { PlayerRankRepository } from './repositories/player-rank.repository';
import { PlayerRank, PlayerRankSchema } from './schemas/player-rank.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: PlayerRank.name, schema: PlayerRankSchema },
    ]),
    forwardRef(() => GameDataModule),
    RedisModule,
    LocalizationModule,
  ],
  controllers: [PlayerRankController],
  providers: [PlayerRankService, PlayerRankRepository],
  exports: [PlayerRankService],
})
export class PlayerRankModule {}
