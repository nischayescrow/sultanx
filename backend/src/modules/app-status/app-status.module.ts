import { forwardRef, Module } from '@nestjs/common';
import { ClockModule } from '@/modules/clock/clock.module';
import { RemoteConfigModule } from '@/modules/config/config.module';
import { SocketModule } from '@/modules/socket/socket.module';
import { UserModule } from '@/modules/user/user.module';
import { MaintenanceService } from './maintenance.service';
import { VersionPolicyService } from './version-policy.service';
import { AppStatusAdminController } from './app-status-admin.controller';

/**
 * Maintenance & version control (P8.2): admin editor API, socket pushes and
 * the timers. Clients read the result on `GET /config/client?build=`.
 */
@Module({
  imports: [
    ClockModule,
    RemoteConfigModule,
    forwardRef(() => SocketModule),
    // AdminGuard (@AdminOnly) needs UserService.
    forwardRef(() => UserModule),
  ],
  controllers: [AppStatusAdminController],
  providers: [MaintenanceService, VersionPolicyService],
  exports: [MaintenanceService, VersionPolicyService],
})
export class AppStatusModule {}
