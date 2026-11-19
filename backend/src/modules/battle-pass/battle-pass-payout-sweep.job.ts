import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { BattlePassService } from './battle-pass.service';

/**
 * Every 5 min: finishes Battle Pass purchase payouts left owed (Maulik
 * hand-off §31): a grant that failed after the purchase transaction and the
 * Captain has not opened the pass since. Idempotent (claim keys), safe on
 * every instance.
 */
@Injectable()
export class BattlePassPayoutSweepJob {
  private readonly logger = new Logger(BattlePassPayoutSweepJob.name);

  constructor(private readonly battlePass: BattlePassService) {}

  @Cron('0 */5 * * * *')
  async tick(): Promise<void> {
    try {
      const granted = await this.battlePass.sweepPayouts();
      if (granted)
        this.logger.log(
          `Battle Pass payout sweep: ${granted} reward(s) granted`,
        );
    } catch (error) {
      this.logger.error(`Battle Pass payout sweep failed: ${String(error)}`);
    }
  }
}
