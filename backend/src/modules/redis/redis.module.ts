import { forwardRef, Global, Module, Provider } from '@nestjs/common';
import { RedisService } from './redis.service';
import { RedisController } from './redis.controller';
import Redis from 'ioredis';
import { REDIS_CLIENT } from './redis.constant';
import { SocketGateway } from '../../common/gateway/socket.gateway';
import { TokenService } from '../auth/token.service';
import { FriendService } from '../socket/friend.service';
import { AuthService } from '../auth/auth.service';
import { SocketService } from '../socket/socket.service';
import { UserService } from '../user/user.service';
import { FriendReqService } from '../user/friendReq.service';
import { SocketModule } from '../socket/socket.module';

// export const REDIS_CLIENT = 'REDIS_CLIENT';

console.log('SocketGateway class:', SocketGateway);
console.log('Type of SocketGateway:', typeof SocketGateway);
if (typeof SocketGateway !== 'function') {
  throw new Error('SocketGateway is not a constructor / class!');
}

const redisClientFactory: Provider<Redis> = {
  provide: REDIS_CLIENT,
  useFactory: () => {
    const client = new Redis({
      host: process.env.REDIS_HOST!,
      port: parseInt(process.env.REDIS_PORT!),
      username: process.env.REDIS_USERNAME,
      password: process.env.REDIS_PASSWORD,
      keyPrefix: 'driftgame:',
    });

    client.on('connect', () => console.log('Connected Redis-Data'));
    client.on('error', (err) => console.log('Redis client error: ', err));

    return client;
  },
};

@Global()
@Module({
  imports: [forwardRef(() => SocketModule)],
  controllers: [RedisController],
  providers: [redisClientFactory, RedisService],
  exports: [REDIS_CLIENT, RedisService],
})
export class RedisModule {}
