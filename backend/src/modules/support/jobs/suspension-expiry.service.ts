import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { SuspensionService } from '../suspension.service';

/** Ends temporary suspensions past their length (Customer Support rule 11). */
@Injectable()
export class SuspensionExpiryService {
  private readonly logger = new Logger(SuspensionExpiryService.name);
  private running = false;

  constructor(private readonly suspensions: SuspensionService) {}

  @Interval(60 * 1000)
  async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const lifted = await this.suspensions.liftDue();
      if (lifted > 0) this.logger.log(`lifted ${lifted} suspension(s)`);
    } catch (error) {
      this.logger.error(`suspension sweep failed: ${String(error)}`);
    } finally {
      this.running = false;
    }
  }
}
