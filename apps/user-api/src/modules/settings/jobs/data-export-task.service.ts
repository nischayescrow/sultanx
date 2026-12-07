import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { DataExportService } from '../data-export.service';

@Injectable()
export class DataExportTaskService {
  private readonly logger = new Logger(DataExportTaskService.name);
  private running = false;

  constructor(private readonly exports: DataExportService) {}

  /** Every minute: build due SET-14 exports and send their Inbox rows. */
  @Interval(60 * 1000)
  async processDataExports() {
    if (this.running) return;
    this.running = true;
    try {
      const { built, notified } = await this.exports.processDue();
      if (built || notified) {
        this.logger.log(`Data exports built=${built} notified=${notified}`);
      }
    } catch (error) {
      this.logger.error(
        'Data export job failed',
        error instanceof Error ? error.stack : String(error),
      );
    } finally {
      this.running = false;
    }
  }
}
