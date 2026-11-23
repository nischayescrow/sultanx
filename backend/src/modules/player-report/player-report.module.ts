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

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: ReportCase.name, schema: ReportCaseSchema },
      { name: PlayerReport.name, schema: PlayerReportSchema },
    ]),
    forwardRef(() => UserModule),
    ClockModule,
    forwardRef(() => CrewModule),
  ],
  controllers: [PlayerReportController],
  providers: [PlayerReportService, PlayerReportRepository],
  exports: [PlayerReportService],
})
export class PlayerReportModule {}
