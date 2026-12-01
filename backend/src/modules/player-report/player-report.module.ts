import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  PlayerReport,
  PlayerReportSchema,
  ReportCase,
  ReportCaseSchema,
} from './schemas/player-report.schema';
import { PlayerReportRepository } from './repositories/player-report.repository';
import { PlayerReportService } from './player-report.service';
import { PlayerReportController } from './player-report.controller';
import { UserModule } from '../user/user.module';
import { ClockModule } from '../clock/clock.module';
import { CrewModule } from '../crew/crew.module';
import {
  ReportChatEvidence,
  ReportChatEvidenceSchema,
} from './schemas/report-chat-evidence.schema';
import { ReportEvidenceService } from './services/report-evidence.service';
import {
  CrewChatMessage,
  CrewChatMessageSchema,
} from '../crew-chat/schemas/crew-chat-message.schema';
import {
  CrewChatOriginal,
  CrewChatOriginalSchema,
} from '../crew-chat/schemas/crew-chat-original.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: ReportCase.name, schema: ReportCaseSchema },
      { name: PlayerReport.name, schema: PlayerReportSchema },
      // BF34a #11: chat evidence; crew chat models are read only here.
      { name: ReportChatEvidence.name, schema: ReportChatEvidenceSchema },
      { name: CrewChatMessage.name, schema: CrewChatMessageSchema },
      { name: CrewChatOriginal.name, schema: CrewChatOriginalSchema },
    ]),
    forwardRef(() => UserModule),
    ClockModule,
    forwardRef(() => CrewModule),
  ],
  controllers: [PlayerReportController],
  providers: [
    PlayerReportService,
    PlayerReportRepository,
    ReportEvidenceService,
  ],
  exports: [PlayerReportService],
})
export class PlayerReportModule {}
