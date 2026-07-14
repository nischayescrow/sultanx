import {
  forwardRef,
  Inject,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { Server, Socket } from 'socket.io';
import { ClientConfigService } from '../client-config/client-config.service';
import { SocketGateway, SocketStatus } from '@/common/gateway/socket.gateway';
import { FriendReqService } from '../friend-req/friend-req.service';
import { RedisService } from '../redis/redis.service';

@Injectable()
export class SocketService {
  constructor(
    private readonly clientConfigService: ClientConfigService,
    @Inject(forwardRef(() => SocketGateway))
    private readonly socketGateway: SocketGateway,
    @Inject(forwardRef(() => FriendReqService))
    private readonly friendReqService: FriendReqService,
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
  ) {}

  async checkUnderMaintainanceStatus(
    client: Socket,
    payload: { version: number },
  ) {
    try {
      const findMaintainanceStatus =
        await this.clientConfigService.findByVersion(
          payload.version,
          client.data.user,
        );

      if (client)
        client.emit('undermaintainance:status', {
          id: String(findMaintainanceStatus.data._id),
          clientBuildVersion: findMaintainanceStatus.data.clientBuildVersion,
          updateRequired: findMaintainanceStatus.data.updateRequired,
          underMaintenance: {
            currentStatus:
              findMaintainanceStatus.data.underMaintenance.currentStatus,
            message: findMaintainanceStatus.data.underMaintenance.message,
            upcomingStatus:
              findMaintainanceStatus.data.underMaintenance.currentStatus,
          },
        });
    } catch (error: any) {
      console.log(error);

      client.emit('message', {
        status: 500,
        message: error.message,
      });
    }
  }

  async emitUnfriend(user_id: string) {
    try {
      const [userSocketId, userSocketStatus] = await Promise.all([
        this.redisService.hget(`sessions:${user_id}`, 'socket_id'),
        this.redisService.hget(`sessions:${user_id}`, 'socketStatus'),
      ]);

      if (
        userSocketId &&
        userSocketStatus === SocketStatus.CONNECTED &&
        this.socketGateway.server
      ) {
        this.socketGateway.server
          .to(userSocketId)
          .emit('friend:list:update', { friendListUpdated: true });
      }
    } catch (error) {
      console.log(error);
    }
  }
}
