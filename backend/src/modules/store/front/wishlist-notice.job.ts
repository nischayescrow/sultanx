import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { ClockService } from '@/modules/clock/clock.service';
import { RedisService } from '../../redis/redis.service';
import { WishlistNoticeService } from './wishlist-notice.service';

/** Riyadh minute of day the NT-012 check starts (19:30). */
export const WISH_CHECK_MINUTE = 19 * 60 + 30;

/**
 * M22 NT-012: every 10 minutes; the first tick at or after 19:30 Riyadh runs
 * the day's check once (a Redis day lock keeps it to one instance and one run).
 * `NOTIF_SCHEDULER=off` disables it (tests call the service directly).
 */
@Injectable()
export class WishlistNoticeJob {
  private readonly logger = new Logger(WishlistNoticeJob.name);

  constructor(
    private readonly notices: WishlistNoticeService,
    private readonly clock: ClockService,
    private readonly redis: RedisService,
  ) {}

  @Cron('15 */10 * * * *')
  async tick(): Promise<void> {
    if (process.env.NOTIF_SCHEDULER === 'off') return;
    try {
      const now = this.clock.now();
      const dayStart = this.clock.startOfDay(now);
      if (now.getTime() - dayStart.getTime() < WISH_CHECK_MINUTE * 60_000) return;
      const key = `nt012:check:${this.clock.dayKey(now)}`;
      if (!(await this.redis.tryLock(key, '1', 2 * 86_400_000))) return;
      const n = await this.notices.run();
      if (n) this.logger.log(`NT-012 wishlist notices: ${n}`);
    } catch (error) {
      this.logger.error(`NT-012 check failed: ${String(error)}`);
    }
  }
}
