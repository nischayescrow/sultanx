import { Module, forwardRef } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ClockModule } from '@/modules/clock/clock.module';
import { RemoteConfigModule } from '@/modules/config/config.module';
import { NotifModule } from '@/modules/notif/notif.module';
import { SendLogRepository } from '@/modules/notif/repositories/send-log.repository';
import {
  SendLog,
  SendLogSchema,
} from '@/modules/notif/schemas/send-log.schema';
import { NotifInappService } from './notif-inapp.service';
import { NotifSendersController } from './notif-senders.controller';
import { NotifSendersRepository } from './notif-senders.repository';
import { NotifSendersService } from './notif-senders.service';
import { NotifReask, NotifReaskSchema } from './schemas/notif-reask.schema';

/**
 * BF25: the missing notification senders (NT-003, NT-006, NT-007, NT-022,
 * NT-028, permission re-ask). A leaf module: it reads missions, Battle Pass
 * and Earned Edition state through read-only views and sends through the
 * notif module, which never imports it back. NT-025 lives in the friends /
 * crew invite flows (`NotifTriggerService.socialInvite`).
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: SendLog.name, schema: SendLogSchema },
      { name: NotifReask.name, schema: NotifReaskSchema },
    ]),
    ClockModule,
    RemoteConfigModule,
    forwardRef(() => NotifModule),
  ],
  controllers: [NotifSendersController],
  providers: [
    NotifSendersService,
    NotifInappService,
    NotifSendersRepository,
    SendLogRepository,
  ],
  exports: [NotifSendersService],
})
export class NotifSendersModule {}
