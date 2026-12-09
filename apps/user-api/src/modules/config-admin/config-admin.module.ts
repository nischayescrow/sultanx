import { forwardRef, Module } from '@nestjs/common';
import { AppStatusModule } from '@/modules/app-status/app-status.module';
import { RemoteConfigModule } from '@/modules/config/config.module';
import { ClockModule } from '@/modules/clock/clock.module';
import { UserModule } from '@/modules/user/user.module';
import { ConfigAdminController } from './config-admin.controller';
import { ConfigAdminService } from './config-admin.service';
import { LobbyBackgroundAdminController } from './lobby-background-admin.controller';

/** Generic config admin API (T35) used by the admin website (M26). */
@Module({
  imports: [
    RemoteConfigModule,
    ClockModule,
    AppStatusModule,
    // AdminGuard (@AdminOnly) needs UserService.
    forwardRef(() => UserModule),
  ],
  // BF42 ADM-51 read route first (static `lobby-backgrounds` beside `:key`).
  controllers: [LobbyBackgroundAdminController, ConfigAdminController],
  providers: [ConfigAdminService],
})
export class ConfigAdminModule {}
