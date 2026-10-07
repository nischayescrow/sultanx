import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { CrewMemberModule } from '@/modules/crew-member/crew-member.module';
import { CrewModule } from '@/modules/crew/crew.module';
import { FirebaseModule } from '@/modules/firebase/firebase.module';
import { GameSettingModule } from '@/modules/game-setting/game-setting.module';
import { UserModule } from '@/modules/user/user.module';
import { PushNotificationController } from './push-notification.controller';
import { PushNotificationService } from './push-notification.service';
import { PushNotificationWorker } from './push-notification.worker';
import { NotificationCampaignRepository } from './repositories/notification-campaign.repository';
import { NotificationGroupMemberRepository } from './repositories/notification-group-member.repository';
import { NotificationGroupRepository } from './repositories/notification-group.repository';
import {
  NotificationCampaign,
  NotificationCampaignSchema,
} from './schemas/notification-campaign.schema';
import {
  NotificationGroupMember,
  NotificationGroupMemberSchema,
} from './schemas/notification-group-member.schema';
import {
  NotificationGroup,
  NotificationGroupSchema,
} from './schemas/notification-group.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: NotificationGroup.name, schema: NotificationGroupSchema },
      {
        name: NotificationGroupMember.name,
        schema: NotificationGroupMemberSchema,
      },
      { name: NotificationCampaign.name, schema: NotificationCampaignSchema },
    ]),
    FirebaseModule,
    UserModule,
    GameSettingModule,
    CrewModule,
    CrewMemberModule,
  ],
  controllers: [PushNotificationController],
  providers: [
    PushNotificationService,
    PushNotificationWorker,
    NotificationGroupRepository,
    NotificationGroupMemberRepository,
    NotificationCampaignRepository,
  ],
})
export class PushNotificationModule {}
