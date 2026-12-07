import { forwardRef, Module } from '@nestjs/common';
import { AppStatusModule } from '@/modules/app-status/app-status.module';
import { RemoteConfigModule } from '@/modules/config/config.module';
import { UserModule } from '@/modules/user/user.module';
import { ConfigAdminController } from './config-admin.controller';
import { ConfigAdminService } from './config-admin.service';

/** Generic config admin API (T35) used by the admin website (M26). */
@Module({
  imports: [
    RemoteConfigModule,
    AppStatusModule,
    // AdminGuard (@AdminOnly) needs UserService.
    forwardRef(() => UserModule),
  ],
  controllers: [ConfigAdminController],
  providers: [ConfigAdminService],
})
export class ConfigAdminModule {}
