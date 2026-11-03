import { Module } from '@nestjs/common';
import { AccountPurgeRegistry } from './account-purge.registry';

/** Imports nothing, so any module can register a purge step without a loop. */
@Module({
  providers: [AccountPurgeRegistry],
  exports: [AccountPurgeRegistry],
})
export class AccountPurgeModule {}
