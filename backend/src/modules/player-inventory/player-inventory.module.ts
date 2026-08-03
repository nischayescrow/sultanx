import { forwardRef, Module } from '@nestjs/common';
import { PlayerInventoryService } from './player-inventory.service';
import { PlayerInventoryController } from './player-inventory.controller';
import { MongooseModule } from '@nestjs/mongoose';
import {
  PlayerInventory,
  PlayerInventorySchema,
} from './schema/player-inventory.schema';
import { PlayerInventoryRepository } from './repository/player-inventory.repository';
import { UserModule } from '../user/user.module';
import { GameDataTrxnModule } from '../game-data-transaction/game-data-transaction.module';
import { GameDataModule } from '../gameData/gameData.module';
import { RedisModule } from '../redis/redis.module';
import { LocalizationModule } from '../localization/localization.module';
import { GameSettingModule } from '../game-setting/game-setting.module';
import { CarConfigModule } from '../car-config/car-config.module';
import { AssetDataModule } from '../assetData/assetData.module';
import { QueueModule } from '@/modules/queue/queue.module';
import { SocketModule } from '../socket/socket.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: PlayerInventory.name, schema: PlayerInventorySchema },
    ]),
    forwardRef(() => UserModule),
    forwardRef(() => GameDataTrxnModule),
    forwardRef(() => GameDataModule),
    forwardRef(() => AssetDataModule),
    forwardRef(() => RedisModule),
    forwardRef(() => LocalizationModule),
    forwardRef(() => GameSettingModule),
    forwardRef(() => SocketModule),
    CarConfigModule,
    QueueModule,
  ],
  controllers: [PlayerInventoryController],
  providers: [PlayerInventoryService, PlayerInventoryRepository],
  exports: [PlayerInventoryService],
})
export class PlayerInventoryModule {}
