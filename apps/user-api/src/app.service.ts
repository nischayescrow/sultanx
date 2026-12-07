import { Inject, Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { ConnectionStates, type Connection } from 'mongoose';
import { REDIS_CLIENT } from './modules/redis/redis.constant';
import Redis from 'ioredis';
import { I18nService } from 'nestjs-i18n';

@Injectable()
export class AppService {
  constructor(
    @Inject(REDIS_CLIENT) private redis: Redis,
    private readonly i18n: I18nService,
    @InjectConnection() private readonly mongo: Connection,
  ) {}

  /** Readiness: Mongo connected (readyState 1) and Redis answers PING. */
  async readiness(): Promise<{ mongo: boolean; redis: boolean }> {
    const mongo = this.mongo.readyState === ConnectionStates.connected;
    let redis = false;
    try {
      redis = (await this.redis.ping()) === 'PONG';
    } catch {
      redis = false;
    }
    return { mongo, redis };
  }

  /** Resolves the i18n test greeting for en or ar. */
  async getHello(lang: 'en' | 'ar') {
    return this.i18n.t('test.HELLO', { lang });
  }
}
