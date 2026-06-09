import { forwardRef, Module } from '@nestjs/common';
import { SocketService } from './socket.service';
import { SocketController } from './socket.controller';
import { SocketGateway } from '../../common/gateway/socket.gateway';
import { AuthModule } from '../auth/auth.module';
import { UserModule } from '../user/user.module';
import { ClientConfigModule } from '../client-config/client-config.module';
import { FriendReqService } from '../friend-req/friend-req.service';
import { FriendReqModule } from '../friend-req/friend-req.module';
import { RedisModule } from '../redis/redis.module';

@Module({
  imports: [
    forwardRef(() => AuthModule),
    forwardRef(() => UserModule),
    forwardRef(() => ClientConfigModule),
    forwardRef(() => FriendReqModule),
    forwardRef(() => RedisModule),
  ],
  controllers: [SocketController],
  providers: [SocketService, SocketGateway],
  exports: [SocketService, SocketGateway],
})
export class SocketModule {}
