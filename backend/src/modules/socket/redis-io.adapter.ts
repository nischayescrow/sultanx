import { INestApplicationContext } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import Redis from 'ioredis';
import { Server, ServerOptions } from 'socket.io';

export class RedisIoAdapter extends IoAdapter {
  private adapterConstructor?: ReturnType<typeof createAdapter>;
  private pubClient?: Redis;
  private subClient?: Redis;

  constructor(app: INestApplicationContext) {
    super(app);
  }

  /** Connect pub/sub Redis clients and build the Socket.IO cluster adapter. */
  async connectToRedis(): Promise<void> {
    const redisOptions = {
      host: process.env.REDIS_HOST!,
      port: Number(process.env.REDIS_PORT),
      username: process.env.REDIS_USERNAME,
      password: process.env.REDIS_PASSWORD,
      lazyConnect: true,
      maxRetriesPerRequest: null,
    };

    this.pubClient = new Redis(redisOptions);
    this.subClient = this.pubClient.duplicate();

    await Promise.all([this.pubClient.connect(), this.subClient.connect()]);

    this.adapterConstructor = createAdapter(this.pubClient, this.subClient, {
      key: 'driftgame:socket.io',
    });
  }

  /** Attach Redis adapter so emits fan out across Nest instances. */
  createIOServer(port: number, options?: ServerOptions): Server {
    if (!this.adapterConstructor) {
      throw new Error('Socket.IO Redis adapter has not been initialized');
    }

    const server = super.createIOServer(port, options) as Server;
    server.adapter(this.adapterConstructor);

    return server;
  }

  /** Tear down Socket.IO and quit dedicated pub/sub connections. */
  async close(server: Server): Promise<void> {
    await super.close(server);

    const clients = [this.pubClient, this.subClient].filter(
      (client): client is Redis => Boolean(client),
    );

    await Promise.all(
      clients.map((client) =>
        client.status === 'end' ? Promise.resolve() : client.quit(),
      ),
    );
  }
}
