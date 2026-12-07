import { Module } from '@nestjs/common';
import { AuthModule } from '@/modules/auth/auth.module';
import { ItemCatalogController } from './item-catalog.controller';
import { ItemCatalogService } from './item-catalog.service';

/** M26c · ADM-15 / 15b / 15c on DriftGame's catalog admin API (GameApiModule is global). */
@Module({
  imports: [AuthModule],
  controllers: [ItemCatalogController],
  providers: [ItemCatalogService],
})
export class ItemCatalogModule {}
