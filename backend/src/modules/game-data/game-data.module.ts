import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AchievementModule } from '../achievement/achievement.module';
import { AssetDataModule } from '../asset-data/asset-data.module';
import { Car, CarSchema } from '../car/schemas/car.schema';
import { DailyRewardModule } from '../daily-reward/daily-reward.module';
import { PlayerlevelModule } from '../playerlevel/playerlevel.module';
import { PlayerRankModule } from '../player-rank/player-rank.module';
import { RedisModule } from '../redis/redis.module';
import { StoreModule } from '../store/store.module';
import { GameDataController } from './game-data.controller';
import { GameDataService } from './game-data.service';
import { GameDataRepository } from './repositories/gameData.repository';
import { GameData, GameDataSchema } from './schemas/gameData.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: GameData.name, schema: GameDataSchema },
      { name: Car.name, schema: CarSchema },
    ]),
    forwardRef(() => AssetDataModule),
    forwardRef(() => AchievementModule),
    forwardRef(() => DailyRewardModule),
    forwardRef(() => PlayerlevelModule),
    forwardRef(() => PlayerRankModule),
    forwardRef(() => StoreModule),
    RedisModule,
  ],
  controllers: [GameDataController],
  providers: [GameDataService, GameDataRepository],
  exports: [GameDataService],
})
export class GameDataModule {}
