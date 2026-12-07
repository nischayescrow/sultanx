import { Module } from '@nestjs/common';
import { ClockService } from './clock.service';

/** Asia/Riyadh server clock (day/week/month/season keys and boundaries). */
@Module({
  providers: [ClockService],
  exports: [ClockService],
})
export class ClockModule {}
