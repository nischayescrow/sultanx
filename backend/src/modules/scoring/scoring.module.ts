import { Module } from '@nestjs/common';
import { ScoringService } from './scoring.service';

/** Canonical drift scorer shared by every mode (no persistence). */
@Module({
  providers: [ScoringService],
  exports: [ScoringService],
})
export class ScoringModule {}
