import { forwardRef, Module } from '@nestjs/common';
import { RoomInviteService } from './room-invite.service';
import { UserModule } from '../user/user.module';
import { SocketModule } from '../socket/socket.module';
import { PlayerInventoryModule } from '../player-inventory/player-inventory.module';
import { LocalizationModule } from '../localization/localization.module';
import { GameSettingModule } from '../game-setting/game-setting.module';

@Module({
  imports: [
    forwardRef(() => UserModule),
    forwardRef(() => SocketModule),
    forwardRef(() => PlayerInventoryModule),
    LocalizationModule,
    forwardRef(() => GameSettingModule),
  ],
  providers: [RoomInviteService],
  exports: [RoomInviteService],
})
export class RoomInviteModule {}
