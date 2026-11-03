import { forwardRef, Inject, Injectable, Logger } from '@nestjs/common';
import { RemoteConfigService } from '@/modules/config/config.service';
import { RedisService } from '@/modules/redis/redis.service';
import { AccountDataRepository } from './account-data.repository';
import {
  ACCOUNT_IDENTITY_ROWS,
  ACCOUNT_RECORD_ROWS,
  ACCOUNT_STATE_ROWS,
} from './account-data.tables';

/**
 * Name shown in Match History scoreboards after anonymisation. Placeholder:
 * no GDD copy yet (flagged with OI-019).
 */
export const ANONYMISED_CAPTAIN_NAME = 'Deleted Captain';

/**
 * Account deletion steps added in M12 (G03 carry-in). Called by
 * `UserService.deleteUserAllData` as named, resumable steps.
 */
@Injectable()
export class AccountPurgeService {
  private readonly logger = new Logger(AccountPurgeService.name);

  constructor(
    private readonly repo: AccountDataRepository,
    @Inject(forwardRef(() => RemoteConfigService))
    private readonly config: RemoteConfigService,
    private readonly redis: RedisService,
  ) {}

  /** Step 'account-state': per-account state, deleted under every policy. */
  async purgeState(userId: string): Promise<void> {
    await this.repo.deleteOwned(ACCOUNT_STATE_ROWS, userId);
  }

  /**
   * Step 'account-records' (OI-019, Legal Rule 3). With no decision stored it
   * keeps every record as before M12 and logs it, so these accounts can be
   * found again once counsel decides.
   */
  async purgeRecords(
    userId: string,
  ): Promise<'kept' | 'anonymised' | 'purged'> {
    const { deletion_mode } = await this.config.get('account_privacy');
    if (deletion_mode === null) {
      this.logger.warn(
        `account-records kept user=${userId}: account_privacy.deletion_mode not set (OI-019)`,
      );
      return 'kept';
    }

    const user = await this.repo.findUser(userId);
    const ids = [userId];
    if (typeof user?.playerId === 'string' && user.playerId) {
      ids.push(user.playerId);
    }
    await this.repo.anonymiseMatchHistory(ids, ANONYMISED_CAPTAIN_NAME);
    await this.repo.deleteOwned(ACCOUNT_IDENTITY_ROWS, userId);
    if (deletion_mode === 'anonymise') return 'anonymised';

    await this.repo.deleteOwned(ACCOUNT_RECORD_ROWS, userId);
    return 'purged';
  }

  /** Every `driftgame:*<userId>*` key (sessions, caches, locks, presence). */
  async sweepRedis(userId: string): Promise<void> {
    await this.redis.delPattern(`*${userId}*`);
  }
}
