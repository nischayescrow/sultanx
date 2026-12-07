import { Module, forwardRef } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AnalyticsModule } from '@/modules/analytics/analytics.module';
import { ClockModule } from '@/modules/clock/clock.module';
import { RemoteConfigModule } from '@/modules/config/config.module';
import { DailyRewardModule } from '@/modules/daily-reward/daily-reward.module';
import { MissionModule } from '@/modules/mission/mission.module';
import { NotifSendersModule } from '@/modules/notif-senders/notif-senders.module';
import { NotifProfileRepository } from '@/modules/notif/repositories/notif-profile.repository';
import { SendLogRepository } from '@/modules/notif/repositories/send-log.repository';
import {
  NotifProfile,
  NotifProfileSchema,
} from '@/modules/notif/schemas/notif-profile.schema';
import {
  SendLog,
  SendLogSchema,
} from '@/modules/notif/schemas/send-log.schema';
import {
  PlaySession,
  PlaySessionSchema,
} from '@/modules/play-session/schemas/play-session.schema';
import { LocalNotifController } from './local-notif.controller';
import { LocalNotifService } from './local-notif.service';
import { LocalSessionRepository } from './local-session.repository';

/**
 * BF17: NT-001 / NT-002 local notifications and the EX-031 / EX-032 hooks.
 * A leaf module (nothing imports it), so it can read the Daily Reward,
 * missions, sessions and the notification tables without a cycle.
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: NotifProfile.name, schema: NotifProfileSchema },
      { name: SendLog.name, schema: SendLogSchema },
      { name: PlaySession.name, schema: PlaySessionSchema },
    ]),
    ClockModule,
    RemoteConfigModule,
    AnalyticsModule,
    forwardRef(() => DailyRewardModule),
    forwardRef(() => MissionModule),
    // BF25: NT-003 send time (NT-001 collision rule).
    NotifSendersModule,
  ],
  controllers: [LocalNotifController],
  providers: [
    LocalNotifService,
    LocalSessionRepository,
    NotifProfileRepository,
    SendLogRepository,
  ],
})
export class LocalNotifModule {}
