import { forwardRef, Module, OnModuleInit } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  Plate,
  PlateDrop,
  PlateDropSchema,
  PlateSchema,
  PlateSegmentRow,
  PlateSegmentSchema,
} from './schemas/plate.schema';
import {
  PlateReminder,
  PlateReminderSchema,
} from './schemas/plate-reminder.schema';
import { PlatesRepository } from './plates.repository';
import { PlateReminderRepository } from './plate-reminder.repository';
import { PlateReminderTaskService } from './jobs/plate-reminder-task.service';
import { PlatesService } from './plates.service';
import { PlatesAdminService } from './plates-admin.service';
import { PlatesController } from './plates.controller';
import { PlatesAdminController } from './plates-admin.controller';
import { RemoteConfigModule } from '../config/config.module';
import { ClockModule } from '../clock/clock.module';
import { StoreModule } from '../store/store.module';
import { PlayerInventoryModule } from '../player-inventory/player-inventory.module';
import { UserModule } from '../user/user.module';
import { AccountPurgeModule } from '../account-purge/account-purge.module';
import { AccountPurgeRegistry } from '../account-purge/account-purge.registry';
import { NotifModule } from '../notif/notif.module';
import { AnalyticsModule } from '../analytics/analytics.module';

/** M20 · Number plates: registry, shop, Drop Day (+ feed, Remind me), Holders wall. */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Plate.name, schema: PlateSchema },
      { name: PlateSegmentRow.name, schema: PlateSegmentSchema },
      { name: PlateDrop.name, schema: PlateDropSchema },
      { name: PlateReminder.name, schema: PlateReminderSchema },
    ]),
    RemoteConfigModule,
    ClockModule,
    forwardRef(() => StoreModule),
    forwardRef(() => PlayerInventoryModule),
    // AdminGuard (@AdminOnly) needs UserService.
    forwardRef(() => UserModule),
    AccountPurgeModule,
    // Drop Day "Remind me" push (round 2).
    forwardRef(() => NotifModule),
    // EV-031 reminder_set.
    AnalyticsModule,
  ],
  controllers: [PlatesController, PlatesAdminController],
  providers: [
    PlatesRepository,
    PlateReminderRepository,
    PlatesService,
    PlatesAdminService,
    PlateReminderTaskService,
  ],
  // The Crown auction "Remind me" shares the reminder store.
  exports: [PlatesService, PlateReminderRepository],
})
export class PlatesModule implements OnModuleInit {
  constructor(
    private readonly purge: AccountPurgeRegistry,
    private readonly plates: PlatesService,
  ) {}

  /**
   * Account deletion: owned plates stay retired, never resold (one owner
   * forever, #1); the registry row loses its owner link. The Captain's
   * "Remind me" rows go too (inside `plates.purge`).
   */
  onModuleInit() {
    this.purge.register('plates', ({ userId }) => this.plates.purge(userId));
  }
}
