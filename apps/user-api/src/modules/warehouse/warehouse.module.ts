import { forwardRef, Global, Module } from '@nestjs/common';
import { RemoteConfigModule } from '@/modules/config/config.module';
import { UserModule } from '@/modules/user/user.module';
import {
  FixtureWarehouseReader,
  NoneWarehouseReader,
  readWarehouseSource,
} from './warehouse-readers';
import { WarehouseAdminController } from './warehouse-admin.controller';
import { WarehouseAdminService } from './warehouse-admin.service';
import { WAREHOUSE_READER } from './warehouse.types';

/**
 * BF34b #3 / #15 (Maulik §101.2): warehouse reader. Global so the notif
 * segment page can read segment counts too.
 */
@Global()
@Module({
  imports: [RemoteConfigModule, forwardRef(() => UserModule)],
  controllers: [WarehouseAdminController],
  providers: [
    {
      provide: WAREHOUSE_READER,
      useFactory: () =>
        readWarehouseSource(process.env) === 'fixture'
          ? new FixtureWarehouseReader()
          : new NoneWarehouseReader(),
    },
    WarehouseAdminService,
  ],
  exports: [WAREHOUSE_READER],
})
export class WarehouseModule {}
