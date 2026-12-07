import { forwardRef, Module, OnModuleInit } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AccountPurgeModule } from '../account-purge/account-purge.module';
import { AccountPurgeRegistry } from '../account-purge/account-purge.registry';
import { ClockModule } from '../clock/clock.module';
import { RemoteConfigModule } from '../config/config.module';
import { UserModule } from '../user/user.module';
import { NotifModule } from '../notif/notif.module';
import { LobbyPopupController } from './lobby-popup.controller';
import { LobbyPopupService } from './lobby-popup.service';
import { LobbyPopupStateRepository } from './repositories/lobby-popup-state.repository';
import {
  LobbyPopupState,
  LobbyPopupStateSchema,
} from './schemas/lobby-popup-state.schema';

/** Lobby surfacing popups per Captain (M05): eligibility and impressions. */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: LobbyPopupState.name, schema: LobbyPopupStateSchema },
    ]),
    ClockModule,
    RemoteConfigModule,
    forwardRef(() => UserModule),
    // BF34b #5: popup audience by segment (NotifSchedulerService.isInSegment).
    forwardRef(() => NotifModule),
    AccountPurgeModule,
  ],
  controllers: [LobbyPopupController],
  providers: [LobbyPopupService, LobbyPopupStateRepository],
  exports: [LobbyPopupService],
})
export class LobbyPopupModule implements OnModuleInit {
  constructor(
    private readonly purge: AccountPurgeRegistry,
    private readonly lobbyPopupService: LobbyPopupService,
  ) {}

  onModuleInit() {
    this.purge.register('lobby-popups', ({ userId }) =>
      this.lobbyPopupService.deleteByUserId(userId),
    );
  }
}
