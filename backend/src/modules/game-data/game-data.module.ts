import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AssetDataModule } from '../asset-data/asset-data.module';
import { Car, CarSchema } from '../car/schemas/car.schema';
import { RedisModule } from '../redis/redis.module';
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
    AssetDataModule,
    RedisModule,
  ],
  controllers: [GameDataController],
  providers: [GameDataService, GameDataRepository],
  exports: [GameDataService],
})
export class GameDataModule {}
