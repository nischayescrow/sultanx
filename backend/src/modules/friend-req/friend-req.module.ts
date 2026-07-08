import { forwardRef, Module } from '@nestjs/common';
import { FriendReqService } from './friend-req.service';
import { FriendReqController } from './friend-req.controller';
import { MongooseModule } from '@nestjs/mongoose';
import { FriendReq, FriendReqSchema } from './schemas/friend-req.schema';
import { UserModule } from '../user/user.module';
import { FriendReqRepository } from './repository/friend-req.repository';
import { RecentPlayerModule } from '../recent-player/recent-player.module';
import { SocketModule } from '../socket/socket.module';
import { PlayerInventoryModule } from '../player-inventory/player-inventory.module';
import { RedisModule } from '../redis/redis.module';
import { LocalizationModule } from '../localization/localization.module';
import { GameSettingModule } from '../game-setting/game-setting.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: FriendReq.name, schema: FriendReqSchema },
    ]),
    forwardRef(() => UserModule),
    forwardRef(() => RecentPlayerModule),
    forwardRef(() => SocketModule),
    PlayerInventoryModule,
    forwardRef(() => RedisModule),
    LocalizationModule,
    forwardRef(() => GameSettingModule),
  ],
  controllers: [FriendReqController],
  providers: [FriendReqService, FriendReqRepository],
  exports: [FriendReqService, FriendReqRepository],
})
export class FriendReqModule {}
