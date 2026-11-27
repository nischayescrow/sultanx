import { forwardRef, Module } from '@nestjs/common';
import { AssetDataModule } from '../assetData/assetData.module';
import { CatalogModule } from '../catalog/catalog.module';
import { RemoteConfigModule } from '../config/config.module';
import { StoreFrontDataModule } from '../store/store-front-data.module';
import { StoreModule } from '../store/store.module';
import { UserModule } from '../user/user.module';
import { CatalogAdminController } from './catalog-admin.controller';
import { CatalogAdminJob } from './catalog-admin.job';
import { CatalogAdminService } from './catalog-admin.service';

/**
 * M26c · ADM-15 Item catalog, 15b Item editor, 15c Price change sign-off:
 * `catalog/admin/*`. Store context for live deals, store clock + drops for
 * the lifecycle, assetData for the mirror rows.
 */
@Module({
  imports: [
    CatalogModule,
    forwardRef(() => AssetDataModule),
    RemoteConfigModule,
    StoreFrontDataModule,
    forwardRef(() => StoreModule),
    // AdminGuard reads the staff role.
    forwardRef(() => UserModule),
  ],
  controllers: [CatalogAdminController],
  providers: [CatalogAdminService, CatalogAdminJob],
})
export class CatalogAdminModule {}
