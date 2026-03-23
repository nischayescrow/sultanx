import { Inject, Injectable } from '@nestjs/common';
import { REDIS_CLIENT } from '../redis/redis.constant';
import Redis from 'ioredis';
import { Socket } from 'socket.io';
import { ClientConfigService } from '../client-config/client-config.service';

@Injectable()
export class SocketService {
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly clientConfigService: ClientConfigService,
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
}
