import { Module } from '@nestjs/common';
import { TestAccountsController } from './test-accounts.controller';

/** M26d · ADM-17b test accounts, on DriftGame's `/admin/qa` API. */
@Module({ controllers: [TestAccountsController] })
export class TestAccountsModule {}
