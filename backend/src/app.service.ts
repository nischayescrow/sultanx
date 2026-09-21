import { Inject, Injectable } from '@nestjs/common';
import { REDIS_CLIENT } from './modules/redis/redis.constant';
import Redis from 'ioredis';
import { I18nService } from 'nestjs-i18n';

@Injectable()
export class AppService {
  constructor(
    @Inject(REDIS_CLIENT) private redis: Redis,
    private readonly i18n: I18nService,
  ) {}

  /** Resolves the i18n test greeting for en or ar. */
  async getHello(lang: 'en' | 'ar') {
    return this.i18n.t('test.HELLO', { lang });
  }
}
