import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { CrewMemberModule } from '@/modules/crew-member/crew-member.module';
import { CrewModule } from '@/modules/crew/crew.module';
import { FirebaseModule } from '@/modules/firebase/firebase.module';
import { GameSettingModule } from '@/modules/game-setting/game-setting.module';
import { UserModule } from '@/modules/user/user.module';
import { AuthModule } from '@/modules/auth/auth.module';
import { NotificationTemplateController } from './notification-template.controller';
import { NotificationTemplateService } from './notification-template.service';
import { PushNotificationController } from './push-notification.controller';
import { PushNotificationService } from './push-notification.service';
import { PushAccessGuard } from './push-access.guard';
import { PushNotificationWorker } from './push-notification.worker';
import { NotificationAuditRepository } from './repositories/notification-audit.repository';
import { NotificationCampaignRepository } from './repositories/notification-campaign.repository';
import { NotificationSendLogRepository } from './repositories/notification-send-log.repository';
import { NotificationSettingsRepository } from './repositories/notification-settings.repository';
import { NotificationTestPhoneRepository } from './repositories/notification-test-phone.repository';
import { NotificationGroupMemberRepository } from './repositories/notification-group-member.repository';
import { NotificationGroupRepository } from './repositories/notification-group.repository';
import { NotificationTemplateRepository } from './repositories/notification-template.repository';
import {
  NotificationCampaign,
  NotificationCampaignSchema,
} from './schemas/notification-campaign.schema';
import {
  NotificationGroupMember,
  NotificationGroupMemberSchema,
} from './schemas/notification-group-member.schema';
import {
  NotificationAudit,
  NotificationAuditSchema,
} from './schemas/notification-audit.schema';
import {
  NotificationSendLog,
  NotificationSendLogSchema,
} from './schemas/notification-send-log.schema';
import {
  NotificationSettings,
  NotificationSettingsSchema,
} from './schemas/notification-settings.schema';
import {
  NotificationTestPhone,
  NotificationTestPhoneSchema,
} from './schemas/notification-test-phone.schema';
import {
  NotificationGroup,
  NotificationGroupSchema,
} from './schemas/notification-group.schema';
import {
  NotificationTemplate,
  NotificationTemplateSchema,
} from './schemas/notification-template.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: NotificationGroup.name, schema: NotificationGroupSchema },
      {
        name: NotificationGroupMember.name,
        schema: NotificationGroupMemberSchema,
      },
      { name: NotificationCampaign.name, schema: NotificationCampaignSchema },
      { name: NotificationTemplate.name, schema: NotificationTemplateSchema },
      { name: NotificationAudit.name, schema: NotificationAuditSchema },
      { name: NotificationTestPhone.name, schema: NotificationTestPhoneSchema },
      { name: NotificationSettings.name, schema: NotificationSettingsSchema },
      { name: NotificationSendLog.name, schema: NotificationSendLogSchema },
    ]),
    FirebaseModule,
    AuthModule,
    UserModule,
    GameSettingModule,
    CrewModule,
    CrewMemberModule,
  ],
  controllers: [PushNotificationController, NotificationTemplateController],
  providers: [
    PushNotificationService,
    PushNotificationWorker,
    PushAccessGuard,
    NotificationTemplateService,
    NotificationGroupRepository,
    NotificationGroupMemberRepository,
    NotificationCampaignRepository,
    NotificationTemplateRepository,
    NotificationAuditRepository,
    NotificationTestPhoneRepository,
    NotificationSettingsRepository,
    NotificationSendLogRepository,
  ],
})
export class PushNotificationModule {}
