import { Module } from '@nestjs/common';
import { SocketService } from './socket.service';
import { SocketController } from './socket.controller';
import { SocketGateway } from '../../common/gateway/socket.gateway';
import { AuthModule } from '../auth/auth.module';
import { UserModule } from '../user/user.module';
import { FriendService } from './friend.service';
import { ClientConfig } from '../client-config/schemas/client-config.schema';
import { ClientConfigModule } from '../client-config/client-config.module';

@Module({
  imports: [AuthModule, UserModule, ClientConfigModule],
  controllers: [SocketController],
  providers: [SocketService, SocketGateway, FriendService],
  exports: [SocketService, SocketGateway],
})
export class SocketModule {}
