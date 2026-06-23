import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { PlayerRankRepository } from './repository/player-rank.repository';
import { GameDataModule } from '../gameData/gameData.module';
import { PlayerRankService } from './player-rank.service';
import { PlayerRankController } from './player-rank.controller';
import { PlayerRankSchema } from './schemas/player-rank.schema';
import { PlayerRank } from './schemas/player-rank.schema';
import { UserModule } from '../user/user.module';
import { MatchPlayerDataModule } from '../match-player-data/match-player-data.module';
import { RedisModule } from '../redis/redis.module';
import { LocalizationModule } from '../localization/localization.module';
import { AssetDataModule } from '../assetData/assetData.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: PlayerRank.name, schema: PlayerRankSchema },
    ]),
    GameDataModule,
    AssetDataModule,
    forwardRef(() => UserModule),
    forwardRef(() => MatchPlayerDataModule),
    RedisModule,
    LocalizationModule,
    RedisModule,
  ],
  controllers: [PlayerRankController],
  providers: [PlayerRankService, PlayerRankRepository],
  exports: [PlayerRankService],
})
export class PlayerRankModule {}
