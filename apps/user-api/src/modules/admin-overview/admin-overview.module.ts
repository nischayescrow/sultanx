import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ClockModule } from '../clock/clock.module';
import { RemoteConfigModule } from '../config/config.module';
import { StoreModule } from '../store/store.module';
import { UserModule } from '../user/user.module';
import {
  ReportCase,
  ReportCaseSchema,
} from '../player-report/schemas/player-report.schema';
import {
  AntiCheatFlag,
  AntiCheatFlagSchema,
} from '../anti-cheat/schemas/anti-cheat-flag.schema';
import {
  SupportTicket,
  SupportTicketSchema,
} from '../support/schemas/support-ticket.schema';
import {
  NotifCampaign,
  NotifCampaignSchema,
} from '../notif/schemas/notif-campaign.schema';
import {
  MatchmakingEntry,
  MatchmakingEntrySchema,
} from '../matchmaking/schemas/matchmaking-entry.schema';
import { Match, MatchSchema } from '../match/schemas/match.schema';
import {
  CustomRoom,
  CustomRoomSchema,
} from '../custom-room/schemas/custom-room.schema';
import {
  PlaySession,
  PlaySessionSchema,
} from '../play-session/schemas/play-session.schema';
import { AdminOverviewController } from './admin-overview.controller';
import { AdminOverviewService } from './admin-overview.service';
import { AdminLiveCountsService } from './admin-live-counts.service';

/** ADM-02 Overview read (M26) + BF34a live counts. Counts only; owns no collection. */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: ReportCase.name, schema: ReportCaseSchema },
      { name: AntiCheatFlag.name, schema: AntiCheatFlagSchema },
      { name: SupportTicket.name, schema: SupportTicketSchema },
      { name: NotifCampaign.name, schema: NotifCampaignSchema },
      // BF34a #1: live counts (read only).
      { name: MatchmakingEntry.name, schema: MatchmakingEntrySchema },
      { name: Match.name, schema: MatchSchema },
      { name: CustomRoom.name, schema: CustomRoomSchema },
      { name: PlaySession.name, schema: PlaySessionSchema },
    ]),
    ClockModule,
    RemoteConfigModule,
    forwardRef(() => StoreModule),
    // AdminGuard (@AdminRead) needs UserService.
    forwardRef(() => UserModule),
  ],
  controllers: [AdminOverviewController],
  providers: [AdminOverviewService, AdminLiveCountsService],
})
export class AdminOverviewModule {}
