import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import type Redis from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.constant';
import { RedisService } from '../redis/redis.service';
import { applyCatalogOverlay, type CatalogOverlayRow } from './catalog-overlay';
import type { CatalogLifecycle } from './catalog.data';
import { CatalogAdminRepository } from './repositories/catalog-admin.repository';

/** Every replica reloads the catalog rows when one of them writes (ADM-15). */
export const CATALOG_CHANGED_CHANNEL = 'catalog:changed';

/**
 * M26c · keeps this process's live catalog (`CATALOG.items` and the store
 * lists) in step with `catalog_items`: loaded before the app serves, again on
 * every `catalog:changed` message, and once a minute as a fallback.
 */
@Injectable()
export class CatalogLiveService implements OnModuleInit {
  private readonly logger = new Logger(CatalogLiveService.name);
  private loading: Promise<void> | null = null;
  private again: Promise<void> | null = null;

  constructor(
    private readonly repo: CatalogAdminRepository,
    private readonly redis: RedisService,
    @Inject(REDIS_CLIENT) private readonly redisClient: Redis,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.reload();
    try {
      await this.redis.subscribe(CATALOG_CHANGED_CHANNEL);
      this.redis.gerSubscriber().on('message', (channel: string) => {
        if (channel === CATALOG_CHANGED_CHANNEL) void this.reload();
      });
    } catch (err) {
      this.logger.error(`Catalog pub/sub unavailable: ${String(err)}`);
    }
  }

  @Cron('45 * * * * *')
  async minute(): Promise<void> {
    await this.reload();
  }

  /**
   * Re-reads every row and rebuilds the live catalog. One load at a time; a
   * call during a load runs one more load after it (it may have missed a write).
   */
  async reload(): Promise<void> {
    if (this.loading) {
      const running = this.loading;
      this.again ??= running.then(() => {
        this.again = null;
        return this.reload();
      });
      return this.again;
    }
    this.loading = (async () => {
      try {
        const rows = await this.repo.allRows();
        applyCatalogOverlay(
          rows.map((row): CatalogOverlayRow => ({
            code: row.code,
            created: row.created,
            fields: row.fields ?? {},
            lifecycle: (row.lifecycle as CatalogLifecycle | null) ?? null,
            releaseAt: row.releaseAt ?? null,
          })),
        );
      } catch (err) {
        // Keep serving the last good catalog.
        this.logger.error(`Catalog reload failed: ${String(err)}`);
      } finally {
        this.loading = null;
      }
    })();
    return this.loading;
  }

  /** After a write: reload here, then tell the other replicas. */
  async changed(): Promise<void> {
    await this.reload();
    try {
      await this.redisClient.publish(CATALOG_CHANGED_CHANNEL, '{}');
    } catch (err) {
      this.logger.error(`Catalog change publish failed: ${String(err)}`);
    }
  }
}
