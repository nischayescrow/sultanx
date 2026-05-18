import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { Inject, Injectable } from '@nestjs/common';
import type { Cache } from 'cache-manager';
import { REDIS_CLIENT } from './modules/redis/redis.constant';
import Redis from 'ioredis';
import { I18nService } from 'nestjs-i18n';

@Injectable()
export class AppService {
  constructor(
    @Inject(CACHE_MANAGER)
    private cacheManager: Cache,
    @Inject(REDIS_CLIENT) private redis: Redis,
    private readonly i18n: I18nService,
  ) {}

  async getHello() {
    return this.i18n.t('test.HELLO', { lang: 'en' });
  }

  async getHello2() {
    const key1 = await this.cacheManager.get('test1');
    const key2 = await this.redis.get('test2');

    return { key1, key2 };
  }
}
