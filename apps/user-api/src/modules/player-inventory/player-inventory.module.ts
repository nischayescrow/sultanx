import { forwardRef, Module } from '@nestjs/common';
import { PlayerInventoryService } from './player-inventory.service';
import { PlayerInventoryController } from './player-inventory.controller';
import { MongooseModule } from '@nestjs/mongoose';
import {
  PlayerInventory,
  PlayerInventorySchema,
} from './schema/player-inventory.schema';
import { PlayerInventoryRepository } from './repository/player-inventory.repository';
import { GarageEquipService } from './garage-equip.service';
import { VipStatusService } from './vip-status.service';
import { UserModule } from '../user/user.module';
import { GameDataModule } from '../gameData/gameData.module';
import { RedisModule } from '../redis/redis.module';
import { GameSettingModule } from '../game-setting/game-setting.module';
import { CarConfigModule } from '../car-config/car-config.module';
import { CarModule } from '../car/car.module';
import { AssetDataModule } from '../assetData/assetData.module';
import { QueueModule } from '@/modules/queue/queue.module';
import { SocketModule } from '../socket/socket.module';
import { LocalizationModule } from '../localization/localization.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: PlayerInventory.name, schema: PlayerInventorySchema },
    ]),
    forwardRef(() => UserModule),
    forwardRef(() => GameDataModule),
    forwardRef(() => AssetDataModule),
    forwardRef(() => RedisModule),
    forwardRef(() => GameSettingModule),
    forwardRef(() => SocketModule),
    forwardRef(() => CarModule),
    forwardRef(() => CarConfigModule),
    QueueModule,
    LocalizationModule,
  ],
  controllers: [PlayerInventoryController],
  providers: [
    PlayerInventoryService,
    PlayerInventoryRepository,
    GarageEquipService,
    VipStatusService,
  ],
  exports: [PlayerInventoryService, GarageEquipService, VipStatusService],
})
export class PlayerInventoryModule {}
