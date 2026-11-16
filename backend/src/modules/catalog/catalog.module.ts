import { Module } from '@nestjs/common';
import { CatalogController } from './catalog.controller';
import { CatalogService } from './catalog.service';

/**
 * M15 · P6.1 item master: `GET /catalog`, `GET /catalog/item/:code`. The data
 * (catalog.data.ts) is also read directly by assetData (row fallback),
 * inventory (starter loadout), store (never-sold filter) and daily reward.
 */
@Module({
  controllers: [CatalogController],
  providers: [CatalogService],
  exports: [CatalogService],
})
export class CatalogModule {}
