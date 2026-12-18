import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { LevelItemHandOverService } from './level-item-hand-over.service';

/**
 * Every 5 min (BF71, Level Rewards #14): level items that became real go to
 * the Captains who already reached the level. Safe on every instance: the
 * grant row is taken by one of them.
 */
@Injectable()
export class LevelItemHandOverJob {
  private readonly logger = new Logger(LevelItemHandOverJob.name);

  constructor(private readonly handOver: LevelItemHandOverService) {}

  @Cron('30 */5 * * * *')
  async tick(): Promise<void> {
    try {
      const given = await this.handOver.run();
      if (given)
        this.logger.log(`Level item hand-over: ${given} item(s) given`);
    } catch (error) {
      this.logger.error(`Level item hand-over failed: ${String(error)}`);
    }
  }
}
