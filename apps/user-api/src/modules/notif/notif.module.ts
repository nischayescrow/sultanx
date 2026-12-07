import { Logger, Module, forwardRef } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ClockModule } from '@/modules/clock/clock.module';
import { AnalyticsModule } from '@/modules/analytics/analytics.module';
import { RemoteConfigModule } from '@/modules/config/config.module';
import { GameSettingModule } from '@/modules/game-setting/game-setting.module';
import { InboxModule } from '@/modules/inbox/inbox.module';
import { SocketModule } from '@/modules/socket/socket.module';
import { UserAuthProviderModule } from '@/modules/user-auth-provider/user-auth-provider.module';
import { UserModule } from '@/modules/user/user.module';
import { FCM_TRANSPORT, type FcmTransport } from './fcm/fcm.transport';
import {
  FirebaseFcmTransport,
  StubFcmTransport,
} from './fcm/firebase-fcm.transport';
import { NotifAdminController } from './notif-admin.controller';
import { NotifAdminService } from './notif-admin.service';
import { NotifController } from './notif.controller';
import { NotifQueueService } from './notif-queue.service';
import { NotifSchedulerService } from './notif-scheduler.service';
import { NotifSendService } from './notif-send.service';
import { NotifService } from './notif.service';
import { NotifTriggerService } from './notif-trigger.service';
import { DeliveryEventRepository } from './repositories/delivery-event.repository';
import { DeviceTokenRepository } from './repositories/device-token.repository';
import {
  CampaignRepository,
  SchedMarkRepository,
  TemplateRepository,
  TestDeviceRepository,
} from './repositories/notif-admin.repositories';
import { NotifProfileRepository } from './repositories/notif-profile.repository';
import { NotifSourcesRepository } from './repositories/notif-sources.repository';
import { SendLogRepository } from './repositories/send-log.repository';
import {
  NotifDeliveryEvent,
  NotifDeliveryEventSchema,
} from './schemas/delivery-event.schema';
import { DeviceToken, DeviceTokenSchema } from './schemas/device-token.schema';
import {
  NotifCampaign,
  NotifCampaignSchema,
} from './schemas/notif-campaign.schema';
import {
  NotifProfile,
  NotifProfileSchema,
} from './schemas/notif-profile.schema';
import {
  NotifTemplate,
  NotifTemplateSchema,
} from './schemas/notif-template.schema';
import {
  NotifSchedMark,
  NotifSchedMarkSchema,
} from './schemas/sched-mark.schema';
import { SendLog, SendLogSchema } from './schemas/send-log.schema';
import {
  NotifOptoutEvent,
  NotifOptoutEventSchema,
} from './schemas/optout-event.schema';
import { OptoutEventRepository } from './repositories/optout-event.repository';
import {
  SegmentRequest,
  SegmentRequestSchema,
} from './schemas/segment-request.schema';
import { NotifSegmentRequestsController } from './notif-segment-requests.controller';
import { NotifSegmentRequestsService } from './notif-segment-requests.service';
import { NotifImageController } from './media/notif-image.controller';
import { NotifImageService } from './media/notif-image.service';
import {
  NOTIF_IMAGE_STORE,
  UnconfiguredImageStore,
} from './media/notif-image-store';
import {
  NotifTestDevice,
  NotifTestDeviceSchema,
} from './schemas/test-device.schema';

/**
 * Real FCM only with `FCM_SEND_ENABLED=true` and the Firebase service
 * account env vars set; otherwise the stub (no FCM project per environment
 * yet). Never logs the credentials.
 */
function fcmTransport(): FcmTransport {
  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY;
  if (
    process.env.FCM_SEND_ENABLED === 'true' &&
    projectId &&
    clientEmail &&
    privateKey
  ) {
    return new FirebaseFcmTransport({ projectId, clientEmail, privateKey });
  }
  new Logger('NotifModule').log('FCM stub transport (FCM_SEND_ENABLED off)');
  return new StubFcmTransport();
}

/**
 * Push notifications in the game backend (decision N2, M07): device tokens,
 * category preferences, the send service (the only path to FCM), BullMQ
 * trigger + scheduler queues, the NT catalogue and the admin API that
 * replaces the admin repo's own FCM system (ADM-22…29).
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: DeviceToken.name, schema: DeviceTokenSchema },
      { name: NotifProfile.name, schema: NotifProfileSchema },
      { name: SendLog.name, schema: SendLogSchema },
      { name: NotifDeliveryEvent.name, schema: NotifDeliveryEventSchema },
      { name: NotifTemplate.name, schema: NotifTemplateSchema },
      { name: NotifCampaign.name, schema: NotifCampaignSchema },
      { name: NotifTestDevice.name, schema: NotifTestDeviceSchema },
      { name: NotifSchedMark.name, schema: NotifSchedMarkSchema },
      { name: NotifOptoutEvent.name, schema: NotifOptoutEventSchema },
      { name: SegmentRequest.name, schema: SegmentRequestSchema },
    ]),
    ClockModule,
    RemoteConfigModule,
    // EV-039 exposures of the notification tests (EX-036).
    AnalyticsModule,
    UserAuthProviderModule,
    forwardRef(() => InboxModule),
    forwardRef(() => SocketModule),
    forwardRef(() => GameSettingModule),
    // AdminGuard (@AdminOnly) needs UserService.
    forwardRef(() => UserModule),
  ],
  controllers: [
    NotifController,
    NotifAdminController,
    NotifSegmentRequestsController,
    NotifImageController,
  ],
  providers: [
    { provide: FCM_TRANSPORT, useFactory: fcmTransport },
    NotifService,
    NotifSendService,
    NotifQueueService,
    NotifSchedulerService,
    NotifTriggerService,
    NotifAdminService,
    DeviceTokenRepository,
    NotifProfileRepository,
    SendLogRepository,
    DeliveryEventRepository,
    NotifSourcesRepository,
    CampaignRepository,
    TemplateRepository,
    TestDeviceRepository,
    SchedMarkRepository,
    OptoutEventRepository,
    NotifSegmentRequestsService,
    // BF34b NEW-14: the bucket store replaces this once Nischay's bucket exists.
    {
      provide: NOTIF_IMAGE_STORE,
      useFactory: () => new UnconfiguredImageStore(),
    },
    NotifImageService,
  ],
  // M22: the Store registers the NT-012 wishlist check on the scheduler.
  exports: [
    NotifService,
    NotifTriggerService,
    NotifSendService,
    NotifSchedulerService,
  ],
})
export class NotifModule {}
