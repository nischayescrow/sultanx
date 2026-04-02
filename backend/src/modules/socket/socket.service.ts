import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { REDIS_CLIENT } from '../redis/redis.constant';
import Redis from 'ioredis';
import { Server, Socket } from 'socket.io';
import { ClientConfigService } from '../client-config/client-config.service';
import { SocketGateway, SocketStatus } from 'src/common/gateway/socket.gateway';

@Injectable()
export class SocketService {
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly clientConfigService: ClientConfigService,
    @Inject(forwardRef(() => SocketGateway))
    private readonly socketGateway: SocketGateway,
  ) {}

  async checkUnderMaintainanceStatus(
    client: Socket,
    payload: { version: number },
  ) {
    try {
      const findMaintainanceStatus =
        await this.clientConfigService.findByVersion(payload.version);

      if (client)
        client.emit('undermaintainance:status', findMaintainanceStatus);
    } catch (error) {
      console.log(error);

      client.emit('message', {
        status: 500,
        message: error.message,
      });
    }
  }

  async emitMessageToUser(user_id: string, eventName: string, payload: any) {
    const userSocketId = await this.redis.hget(
      `sessions:${user_id}`,
      'socket_id',
    );

    const userSocketStatus = await this.redis.hget(
      `sessions:${user_id}`,
      'socketStatus',
    );

    console.log(user_id, eventName, userSocketId, userSocketStatus);

    if (userSocketId && userSocketStatus === SocketStatus.CONNECTED) {
      this.socketGateway.server.to(userSocketId).emit(eventName, payload);
    }

    try {
    } catch (error) {
      console.log(error);
    }
  }
}
