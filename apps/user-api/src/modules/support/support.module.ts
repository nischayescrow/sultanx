import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from '../auth/auth.module';
import { ClockModule } from '../clock/clock.module';
import { RemoteConfigModule } from '../config/config.module';
import { DeleteAccReqModule } from '../delete-acc-req/delete-acc-req.module';
import { NotifModule } from '../notif/notif.module';
import { PlayerReportModule } from '../player-report/player-report.module';
import { RedisModule } from '../redis/redis.module';
import { UserModule } from '../user/user.module';
import { ProfileModule } from '../profile/profile.module';
import { CrewModule } from '../crew/crew.module';
import { PlayerInventoryModule } from '../player-inventory/player-inventory.module';
import { RenameCardCreditsModule } from '../rename-card/rename-card-credits.module';
import {
  SupportTicket,
  SupportTicketSchema,
} from './schemas/support-ticket.schema';
import {
  SupportAttachment,
  SupportAttachmentSchema,
} from './schemas/support-attachment.schema';
import {
  SupportCounter,
  SupportCounterSchema,
} from './schemas/support-counter.schema';
import { Suspension, SuspensionSchema } from './schemas/suspension.schema';
import { SupportRepository } from './repositories/support.repository';
import { SuspensionRepository } from './repositories/suspension.repository';
import { SupportService } from './support.service';
import { SuspensionService } from './suspension.service';
import { SupportRenameService } from './support-rename.service';
import { SupportContentService } from './support-content.service';
import { SuspensionExpiryService } from './jobs/suspension-expiry.service';
import { SupportController } from './support.controller';
import { SupportAdminController } from './support-admin.controller';
import { TicketPurchaseService } from './ticket-purchase.service';
import {
  IapPurchase,
  IapPurchaseSchema,
} from '../iap/schemas/iap-purchase.schema';
import {
  Subscription,
  SubscriptionSchema,
} from '../iap/schemas/subscription.schema';

/** M13 Support, Help Centre, legal pages, suspensions and appeals (canvas 7). */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: SupportTicket.name, schema: SupportTicketSchema },
      { name: SupportAttachment.name, schema: SupportAttachmentSchema },
      { name: SupportCounter.name, schema: SupportCounterSchema },
      { name: Suspension.name, schema: SuspensionSchema },
      // BF34a #13: ADM-21b order state (read only).
      { name: IapPurchase.name, schema: IapPurchaseSchema },
      { name: Subscription.name, schema: SubscriptionSchema },
    ]),
    forwardRef(() => AuthModule),
    forwardRef(() => UserModule),
    forwardRef(() => PlayerReportModule),
    forwardRef(() => NotifModule),
    forwardRef(() => ProfileModule),
    forwardRef(() => CrewModule),
    // VipStatusService: VIP priority support (24 h SLA, §63 / M19).
    forwardRef(() => PlayerInventoryModule),
    RenameCardCreditsModule,
    DeleteAccReqModule,
    RedisModule,
    RemoteConfigModule,
    ClockModule,
  ],
  controllers: [SupportController, SupportAdminController],
  providers: [
    SupportRepository,
    SuspensionRepository,
    SupportService,
    SuspensionService,
    SupportRenameService,
    SupportContentService,
    TicketPurchaseService,
    SuspensionExpiryService,
  ],
  exports: [SuspensionService, SupportService],
})
export class SupportModule {}
