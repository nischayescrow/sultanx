import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ClockModule } from '@/modules/clock/clock.module';
import { ClientConfigModule } from '@/modules/client-config/client-config.module';
import { LocalizationModule } from '@/modules/localization/localization.module';
import { RemoteConfigService } from './config.service';
import { RemoteConfigController } from './config.controller';
import { ClientConfigViewService } from './client-config-view.service';
import { ModeGateService } from './mode-gate.service';
import { ProsperityService } from './prosperity.service';
import { AbService } from './ab.service';
import { AppStatusService } from './app-status.service';
import { APP_STATUS } from './app-status.token';
import { ConfigEntryRepository } from './repositories/config-entry.repository';
import { ConfigSnapshotRepository } from './repositories/config-snapshot.repository';
import { ConfigEntry, ConfigEntrySchema } from './schemas/config-entry.schema';
import {
  ConfigSnapshot,
  ConfigSnapshotSchema,
} from './schemas/config-snapshot.schema';

/**
 * Server-owned remote config (Handoff D5): versioned keys, match snapshots
 * and `GET /config/client`. Named Remote* to stay clear of @nestjs/config.
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: ConfigEntry.name, schema: ConfigEntrySchema },
      { name: ConfigSnapshot.name, schema: ConfigSnapshotSchema },
    ]),
    ClockModule,
    ClientConfigModule,
    LocalizationModule,
  ],
  controllers: [RemoteConfigController],
  providers: [
    RemoteConfigService,
    ClientConfigViewService,
    ModeGateService,
    ProsperityService,
    AbService,
    AppStatusService,
    { provide: APP_STATUS, useExisting: AppStatusService },
    ConfigEntryRepository,
    ConfigSnapshotRepository,
  ],
  exports: [
    RemoteConfigService,
    ModeGateService,
    ProsperityService,
    AbService,
    AppStatusService,
    APP_STATUS,
  ],
})
export class RemoteConfigModule {}
