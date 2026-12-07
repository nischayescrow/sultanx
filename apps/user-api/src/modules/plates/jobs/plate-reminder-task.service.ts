import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PlatesService } from '../plates.service';

/** Drop Day "Remind me" (round 2): pushes the reminders due this minute. */
@Injectable()
export class PlateReminderTaskService {
  private readonly logger = new Logger(PlateReminderTaskService.name);

  constructor(private readonly plates: PlatesService) {}

  @Cron('* * * * *', { timeZone: 'Asia/Riyadh' })
  async sendDropReminders() {
    try {
      const sent = await this.plates.sendDueDropReminders();
      if (sent > 0) this.logger.log(`Drop Day reminders sent=${sent}`);
    } catch (error) {
      this.logger.error(
        'Drop Day reminder sweep failed',
        error instanceof Error ? error.stack : String(error),
      );
    }
  }
}
