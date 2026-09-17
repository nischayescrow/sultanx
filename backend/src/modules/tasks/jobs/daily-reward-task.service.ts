import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { RewardProgressService } from '@/modules/daily-reward/reward-progress.service';

const MAX_ATTEMPTS = 3;
const RETRY_BASE_DELAY_MS = 60_000;

@Injectable()
export class DailyRewardTaskService {
  private readonly logger = new Logger(DailyRewardTaskService.name);

  constructor(private readonly rewardProgressService: RewardProgressService) {}

  /** Midnight Asia/Riyadh: resets daily reward progress for all users with retries on failure. */
  @Cron('0 0 * * *', { timeZone: 'Asia/Riyadh' })
  async updateUserDailyRewardProgress() {
    this.logger.log('User daily reward progress update started');

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      try {
        await this.rewardProgressService.resetAllUserDailyReward();
        this.logger.log(
          `User daily reward progress update succeeded (attempt ${attempt})`,
        );
        return;
      } catch (error) {
        this.logger.error(
          `User daily reward progress update failed (attempt ${attempt}/${MAX_ATTEMPTS})`,
          error instanceof Error ? error.stack : String(error),
        );

        if (attempt === MAX_ATTEMPTS) {
          throw error;
        }

        const delayMs = RETRY_BASE_DELAY_MS * attempt;
        this.logger.warn(`Retrying daily reward reset in ${delayMs}ms`);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  }
}
