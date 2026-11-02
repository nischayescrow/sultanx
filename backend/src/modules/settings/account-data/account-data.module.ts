import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { RemoteConfigModule } from '@/modules/config/config.module';
import { AccountDataRepository } from './account-data.repository';
import { AccountPurgeService } from './account-purge.service';
import { ACCOUNT_DATA_MODELS } from './account-data.tables';

/** Cross-module account reads (SET-14 export) and purge steps (G03, OI-019). */
@Module({
  imports: [
    MongooseModule.forFeature(ACCOUNT_DATA_MODELS),
    forwardRef(() => RemoteConfigModule),
  ],
  providers: [AccountDataRepository, AccountPurgeService],
  exports: [AccountDataRepository, AccountPurgeService],
})
export class AccountDataModule {}
