import {
  forwardRef,
  Inject,
  Injectable,
  InternalServerErrorException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { REDIS_CLIENT } from './redis.constant';
import Redis from 'ioredis';
import { SocketGateway } from 'src/common/gateway/socket.gateway';
import { UnderMaintenanceDoc } from './types/redis.type';

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private subscriber: Redis;
  private umInteralId?: NodeJS.Timeout;
  private prevMaintenanceState: string[] = [];

  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(forwardRef(() => SocketGateway))
    private readonly socketGateway: SocketGateway,
  ) {
    this.subscriber = new Redis({
      host: process.env.REDIS_HOST!,
      port: parseInt(process.env.REDIS_PORT!),
      username: process.env.REDIS_USERNAME,
      password: process.env.REDIS_PASSWORD,
      keyPrefix: 'driftgame:',
      lazyConnect: true,
      maxRetriesPerRequest: null,
    });

    this.subscriber.on('connect', async () => {
      console.log('Redis subscriber connected');
    });

    this.subscriber.on('close', () =>
      console.log('Redis subscriber connection closed!'),
    );

    this.subscriber.on('error', (error) =>
      console.log('Redis subscriber error', error),
    );
  }

  async onModuleInit() {
    // console.log('Redis client initialized (lazy connect)!');

    const InMaintainance = await this.redis.smembers(`undermaintainance:list`);
    console.log('InMaintainance: ', InMaintainance);

    await this.subscribe('under-maintenance:changed');

    this.subscriber.on('message', async (channel: string, message: any) => {
      console.log('Redis Publish Message: ', channel, message);

      if (channel === 'under-maintenance:changed') {
        const payload = JSON.parse(message) as UnderMaintenanceDoc;
        payload.isBroadcatedOnce = true;

        if (!this.socketGateway.server) {
          throw new InternalServerErrorException('Socket server do not found!');
        }

        this.socketGateway.server.emit(
          'undermaintainance:status',
          JSON.stringify(payload),
        );

        await this.redis.hset(
          `undermaintainance:version:${payload.clientBuildVersion}`,
          'isBroadcatedOnce',
          'true',
        );
      }
    });

    // Under maintenance fall back interval continously check redis "undermaintainance:list"
    // this.umInteralId = setInterval(async () => {
    //   console.log('UnderMaintenance-check running...');
    //   const allUnderMaintenanceNow = await this.redis.smembers(
    //     `undermaintainance:list`,
    //   );

    //   console.log('allUnderMaintenanceNow: ', allUnderMaintenanceNow);

    //   if (allUnderMaintenanceNow.length > this.prevMaintenanceState.length) {
    //     this.prevMaintenanceState = allUnderMaintenanceNow;

    //     const newVer = allUnderMaintenanceNow.filter(
    //       (v) => !this.prevMaintenanceState.includes(v),
    //     );

    //     console.log('newVer: ', newVer);

    //     const newVerDoc = (await this.redis.hgetall(
    //       `undermaintainance:version:${newVer}`,
    //     )) as unknown as UnderMaintenanceDoc;

    //     console.log('newVerDoc: ', newVerDoc);

    //     if (
    //       newVerDoc &&
    //       Object.hasOwn(newVerDoc, 'isBroadcatedOnce') &&
    //       !newVerDoc.isBroadcatedOnce
    //     ) {
    //       const maintainancePayload = {
    //         clientBuildVersion: newVer,
    //         isUnderMaintainance: true,
    //         appliedAt: Date.now(),
    //         isBroadcatedOnce: true,
    //       };

    //       console.log('Maintenance Broadcasted....!!');

    //       this.socketGateway.server.emit(
    //         'undermaintainance:status',
    //         JSON.stringify(maintainancePayload),
    //       );
    //     }
    //   } else if (
    //     allUnderMaintenanceNow.length < this.prevMaintenanceState.length
    //   ) {
    //     this.prevMaintenanceState = allUnderMaintenanceNow;

    //     const removedVer = this.prevMaintenanceState.filter(
    //       (v) => !allUnderMaintenanceNow.includes(v),
    //     );

    //     await Promise.all(
    //       removedVer.map(async (rv) => {
    //         const removedVerDoc = (await this.redis.hgetall(
    //           `undermaintainance:version:${rv}`,
    //         )) as unknown as UnderMaintenanceDoc;

    //         console.log('removedVerDoc: ', removedVerDoc);

    //         if (!removedVerDoc || Object.entries(removedVerDoc).length <= 0) {
    //           const maintainancePayload = {
    //             clientBuildVersion: rv,
    //             isUnderMaintainance: false,
    //             removedAt: Date.now(),
    //             isBroadcatedOnce: true,
    //           };

    //           console.log('Maintenance removal Broadcasted....!!');

    //           this.socketGateway.server.emit(
    //             'undermaintainance:status',
    //             JSON.stringify(maintainancePayload),
    //           );
    //         }
    //       }),
    //     );
    //   }
    // }, 10000);
  }

  onModuleDestroy() {
    console.log('Redis subscriber desconnected!!');
    if (this.umInteralId) clearInterval(this.umInteralId);
  }

  gerSubscriber() {
    return this.subscriber;
  }

  async subscribe(channel: string) {
    return await this.subscriber.subscribe(channel);
  }

  async unsubscribe(channel: string) {
    return await this.subscriber.unsubscribe(channel);
  }
}
