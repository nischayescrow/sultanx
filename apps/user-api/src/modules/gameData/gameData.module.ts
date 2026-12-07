import { forwardRef, Module } from '@nestjs/common';
import { GameDataService } from './gameData.service';
import { MongooseModule } from '@nestjs/mongoose';
import { GameData, GameDataSchema } from './schemas/gameData.schema';
import { GameDataRepository } from './repositories/gameData.repository';
import { RedisModule } from '../redis/redis.module';
import { AssetDataModule } from '../assetData/assetData.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: GameData.name, schema: GameDataSchema },
    ]),
    AssetDataModule,
    forwardRef(() => RedisModule),
  ],
  providers: [GameDataService, GameDataRepository],
  exports: [GameDataService],
})
export class GameDataModule {}
