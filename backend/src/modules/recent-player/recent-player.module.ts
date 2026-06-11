import { forwardRef, Module } from '@nestjs/common';
import { RecentPlayerService } from './recent-player.service';
import { RecentPlayerController } from './recent-player.controller';
import { MongooseModule } from '@nestjs/mongoose';
import {
  RecentPlayer,
  RecentPlayerSchema,
} from './schemas/recent-player.schema';
import { RecentPlayerRepository } from './repositories/recent-player.repository';
import { UserModule } from '../user/user.module';
import { FriendReqModule } from '../friend-req/friend-req.module';
import { PlayerInventoryModule } from '../player-inventory/player-inventory.module';
import { RedisModule } from '../redis/redis.module';
import { LocalizationModule } from '../localization/localization.module';
import { GameSettingModule } from '../game-setting/game-setting.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: RecentPlayer.name, schema: RecentPlayerSchema },
    ]),
    forwardRef(() => UserModule),
    forwardRef(() => FriendReqModule),
    forwardRef(() => PlayerInventoryModule),
    forwardRef(() => RedisModule),
    forwardRef(() => LocalizationModule),
    forwardRef(() => GameSettingModule),
  ],
  controllers: [RecentPlayerController],
  providers: [RecentPlayerService, RecentPlayerRepository],
  exports: [RecentPlayerService],
})
export class RecentPlayerModule {}
