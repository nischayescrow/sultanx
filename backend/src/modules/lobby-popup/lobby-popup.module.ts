import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ClockModule } from '../clock/clock.module';
import { RemoteConfigModule } from '../config/config.module';
import { UserModule } from '../user/user.module';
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
  ],
  controllers: [LobbyPopupController],
  providers: [LobbyPopupService, LobbyPopupStateRepository],
  exports: [LobbyPopupService],
})
export class LobbyPopupModule {}
