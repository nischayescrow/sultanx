import { Module } from '@nestjs/common';
import { PlayerReportController } from './player-report.controller';

/** ADM-18 Reports on DriftGame's moderation queue API (M10). */
@Module({
  controllers: [PlayerReportController],
})
export class PlayerReportModule {}
