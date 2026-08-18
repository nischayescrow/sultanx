import { forwardRef, Module } from '@nestjs/common';
import { GameDataTrxnService } from './game-data-transaction.service';
import { MongooseModule } from '@nestjs/mongoose';
import { PlayerInventoryModule } from '../player-inventory/player-inventory.module';
import { RedisModule } from '../redis/redis.module';
import {
  GameDataTrxn,
  GameDataTrxnSchema,
} from './schemas/game-data-transaction.schema';
import { GameDataTrxnRepository } from './repositories/game-data-transaction.repository';
import { GameDataTrxnController } from './game-data-transaction.controller';
import { CarConfigModule } from '../car-config/car-config.module';
import { GameDataModule } from '../gameData/gameData.module';
import { UserModule } from '../user/user.module';
import { AssetDataModule } from '../assetData/assetData.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: GameDataTrxn.name, schema: GameDataTrxnSchema },
    ]),
    forwardRef(() => PlayerInventoryModule),
    forwardRef(() => RedisModule),
    forwardRef(() => CarConfigModule),
    forwardRef(() => UserModule),
    forwardRef(() => AssetDataModule),
    GameDataModule,
  ],
  controllers: [GameDataTrxnController],
  providers: [GameDataTrxnService, GameDataTrxnRepository],
  exports: [GameDataTrxnService],
})
export class GameDataTrxnModule {}
