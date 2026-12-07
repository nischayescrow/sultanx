import { forwardRef, Module } from '@nestjs/common';
import { CrewMemberModule } from '@/modules/crew-member/crew-member.module';
import { DeleteAccReqModule } from '@/modules/delete-acc-req/delete-acc-req.module';
import { InboxModule } from '@/modules/inbox/inbox.module';
import { MatchPlayerDataModule } from '@/modules/match-player-data/match-player-data.module';
import { MissionProgressModule } from '@/modules/mission-progress/mission-progress.module';
import { PlayerInventoryModule } from '@/modules/player-inventory/player-inventory.module';
import { PlayerRankStateModule } from '@/modules/player-rank-state/player-rank-state.module';
import { UserAuthProviderModule } from '@/modules/user-auth-provider/user-auth-provider.module';
import { UserModule } from '@/modules/user/user.module';
import { WalletModule } from '@/modules/wallet/wallet.module';
import { PlayerLookupController } from './player-lookup.controller';
import { PlayerLookupService } from './player-lookup.service';

/** Read-only, cross-module support view of one player. */
@Module({
  imports: [
    forwardRef(() => UserModule),
    UserAuthProviderModule,
    WalletModule,
    PlayerInventoryModule,
    CrewMemberModule,
    PlayerRankStateModule,
    MissionProgressModule,
    InboxModule,
    forwardRef(() => MatchPlayerDataModule),
    forwardRef(() => DeleteAccReqModule),
  ],
  controllers: [PlayerLookupController],
  providers: [PlayerLookupService],
})
export class PlayerLookupModule {}
