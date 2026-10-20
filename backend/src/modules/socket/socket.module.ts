import { forwardRef, Module } from '@nestjs/common';
import { SocketService } from './socket.service';
import { SocketGateway } from './socket.gateway';
import { AuthModule } from '../auth/auth.module';
import { UserModule } from '../user/user.module';
import { ClientConfigModule } from '../client-config/client-config.module';
import { FriendReqModule } from '../friend-req/friend-req.module';
import { RoomInviteModule } from '../room-invite/room-invite.module';
import { RedisModule } from '../redis/redis.module';
import { LocalizationModule } from '../localization/localization.module';
import { GameSettingModule } from '../game-setting/game-setting.module';
import { CrewMemberModule } from '../crew-member/crew-member.module';
import { CrewJoinRequestModule } from '../crew-join-request/crew-join-request.module';
import { RemoteConfigModule } from '../config/config.module';

@Module({
  imports: [
    forwardRef(() => AuthModule),
    forwardRef(() => UserModule),
    forwardRef(() => ClientConfigModule),
    forwardRef(() => FriendReqModule),
    forwardRef(() => RoomInviteModule),
    forwardRef(() => RedisModule),
    LocalizationModule,
    forwardRef(() => GameSettingModule),
    forwardRef(() => CrewMemberModule),
    forwardRef(() => CrewJoinRequestModule),
    forwardRef(() => RemoteConfigModule),
  ],
  providers: [SocketService, SocketGateway],
  exports: [SocketService, SocketGateway],
})
export class SocketModule {}
