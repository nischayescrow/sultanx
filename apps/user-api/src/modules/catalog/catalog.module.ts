import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { RedisModule } from '../redis/redis.module';
import { CatalogController } from './catalog.controller';
import { CatalogLiveService } from './catalog-live.service';
import { CatalogService } from './catalog.service';
import { CatalogAdminRepository } from './repositories/catalog-admin.repository';
import {
  CatalogItemRow,
  CatalogItemRowSchema,
  CatalogPriceChange,
  CatalogPriceChangeSchema,
} from './schemas/catalog-item-row.schema';

/**
 * M15 · P6.1 item master: `GET /catalog`, `GET /catalog/item/:code`. The data
 * (catalog.data.ts) is also read directly by assetData (row fallback),
 * inventory (starter loadout), store (never-sold filter) and daily reward.
 * M26c: the catalog is live: the GDD seed plus the ADM-15 rows
 * (`catalog_items`), kept in step by `CatalogLiveService`; the admin API is
 * `CatalogAdminModule`.
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: CatalogItemRow.name, schema: CatalogItemRowSchema },
      { name: CatalogPriceChange.name, schema: CatalogPriceChangeSchema },
    ]),
    forwardRef(() => RedisModule),
  ],
  controllers: [CatalogController],
  providers: [CatalogService, CatalogLiveService, CatalogAdminRepository],
  exports: [CatalogService, CatalogLiveService, CatalogAdminRepository],
})
export class CatalogModule {}
