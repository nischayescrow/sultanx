import { forwardRef, Module, OnModuleInit } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AccountPurgeModule } from '@/modules/account-purge/account-purge.module';
import { AccountPurgeRegistry } from '@/modules/account-purge/account-purge.registry';
import { AbHooksModule } from '@/modules/ab-hooks/ab-hooks.module';
import { AssetDataModule } from '@/modules/assetData/assetData.module';
import { MatchIdentityReader } from '@/modules/match-settle/match-identity';
import { MatchIdentityRepository } from '@/modules/match-settle/repositories/match-identity.repository';
import { AnalyticsModule } from '@/modules/analytics/analytics.module';
import { ClockModule } from '@/modules/clock/clock.module';
import { RemoteConfigModule } from '@/modules/config/config.module';
import { MatchModule } from '@/modules/match/match.module';
import { PlayerRankStateModule } from '@/modules/player-rank-state/player-rank-state.module';
import { RankConfigModule } from '@/modules/rank-config/rank-config.module';
import { SocketModule } from '@/modules/socket/socket.module';
import { UserModule } from '@/modules/user/user.module';
import { MatchmakingController } from './matchmaking.controller';
import { MatchmakingService } from './matchmaking.service';
import { MatchmakingEntryRepository } from './repositories/matchmaking-entry.repository';
import {
  MatchmakingEntry,
  MatchmakingEntrySchema,
} from './schemas/matchmaking-entry.schema';

/** Auto Room MMR queue + bot fill (G02, Room System R1/R3/R27–R32). */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: MatchmakingEntry.name, schema: MatchmakingEntrySchema },
    ]),
    ClockModule,
    RemoteConfigModule,
    MatchModule,
    RankConfigModule,
    forwardRef(() => PlayerRankStateModule),
    forwardRef(() => UserModule),
    forwardRef(() => SocketModule),
    AccountPurgeModule,
    // BF26 EX-005: EV-039 at the search start; exclusions (BF16).
    AnalyticsModule,
    AbHooksModule,
    // the search / versus cards' identity (the G06 result-card reader)
    AssetDataModule,
  ],
  controllers: [MatchmakingController],
  providers: [
    MatchmakingService,
    MatchmakingEntryRepository,
    MatchIdentityRepository,
    MatchIdentityReader,
  ],
  exports: [MatchmakingService],
})
export class MatchmakingModule implements OnModuleInit {
  constructor(
    private readonly purge: AccountPurgeRegistry,
    private readonly matchmakingService: MatchmakingService,
  ) {}

  onModuleInit() {
    this.purge.register('matchmaking', ({ userId }) =>
      this.matchmakingService.deleteByUserId(userId),
    );
  }
}
