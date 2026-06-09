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
      console.log(
        'checkUnderMaintainanceStatus: ',
        payload.version,
        client.data.user,
      );

      const findMaintainanceStatus =
        await this.clientConfigService.findByVersion(
          payload.version,
          client.data.user,
        );

      if (client)
        client.emit('undermaintainance:status', findMaintainanceStatus);
    } catch (error: any) {
      console.log(error);

      client.emit('message', {
        status: 500,
        message: error.message,
      });
    }
  }

  async emitUnfriend(user_id: string) {
    const userSocketId = await this.redisService.hget(
      `sessions:${user_id}`,
      'socket_id',
    );

    const userSocketStatus = await this.redisService.hget(
      `sessions:${user_id}`,
      'socketStatus',
    );

    if (userSocketId && userSocketStatus === SocketStatus.CONNECTED) {
      if (!this.socketGateway.server) {
        throw new InternalServerErrorException('Socket server do not found!');
      }

      this.socketGateway.server
        .to(userSocketId)
        .emit('friend:list:update', { friendListUpdated: true });
    }

    try {
    } catch (error) {
      console.log(error);
    }
  }
}
