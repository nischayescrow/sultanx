import { Module, OnModuleInit } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AccountPurgeModule } from '../account-purge/account-purge.module';
import { AccountPurgeRegistry } from '../account-purge/account-purge.registry';
import {
  AchievementProgressTrxn,
  AchievementProgressTrxnSchema,
} from './schemas/achievement-progress-trxn.schema';
import { AchievementProgressTrxnRepository } from './repositories/achievement-progress-trxn.repository';
import { AchievementProgressTrxnService } from './achievement-progress-trxn.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      {
        name: AchievementProgressTrxn.name,
        schema: AchievementProgressTrxnSchema,
      },
    ]),
    AccountPurgeModule,
  ],
  providers: [
    AchievementProgressTrxnService,
    AchievementProgressTrxnRepository,
  ],
  exports: [AchievementProgressTrxnService],
})
export class AchievementProgressTrxnModule implements OnModuleInit {
  constructor(
    private readonly purge: AccountPurgeRegistry,
    private readonly achmtTrxnService: AchievementProgressTrxnService,
  ) {}

  onModuleInit() {
    this.purge.register('achievement-trxn', ({ userId }) =>
      this.achmtTrxnService.deleteByUserId(userId),
    );
  }
}
