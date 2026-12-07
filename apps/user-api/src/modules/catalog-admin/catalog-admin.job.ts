import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { CatalogAdminService } from './catalog-admin.service';

/**
 * M26c · ADM-15c: a price change signed off while a deal ran on the item
 * goes into the catalog once the deal has ended ("Deal ends first; change
 * waits"). Every minute; safe on every replica (APPROVED → APPLIED claim).
 */
@Injectable()
export class CatalogAdminJob {
  private readonly logger = new Logger(CatalogAdminJob.name);

  constructor(private readonly service: CatalogAdminService) {}

  @Cron('20 * * * * *')
  async minute(): Promise<void> {
    try {
      const n = await this.service.applyDue();
      if (n)
        this.logger.log(`Catalog price changes applied after their deal: ${n}`);
    } catch (err) {
      this.logger.error(`Catalog price change sweep failed: ${String(err)}`);
    }
  }
}
