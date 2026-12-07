import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { BattlePassService } from './battle-pass.service';

/**
 * Every 10 min: Battle Pass #26, the grace week's end. Every reward a Captain
 * reached on an ended pass and did not claim is granted automatically
 * (nothing is lost). Idempotent (claim keys), safe on every instance; a row
 * is marked settled once all its grants went through.
 */
@Injectable()
export class BattlePassGraceEndJob {
  private readonly logger = new Logger(BattlePassGraceEndJob.name);

  constructor(private readonly battlePass: BattlePassService) {}

  @Cron('0 */10 * * * *')
  async tick(): Promise<void> {
    try {
      const granted = await this.battlePass.autoGrantEnded();
      if (granted)
        this.logger.log(
          `Battle Pass grace end: ${granted} unclaimed reward(s) granted`,
        );
    } catch (error) {
      this.logger.error(`Battle Pass grace-end grant failed: ${String(error)}`);
    }
  }
}
