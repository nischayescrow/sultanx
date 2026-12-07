import { Module } from '@nestjs/common';
import { NotifController } from './notif.controller';

/**
 * ADM-22…29 on DriftGame's notification admin API (M07). Replaces the
 * admin's own FCM worker and send path (decision 2026-10-22).
 */
@Module({
  controllers: [NotifController],
})
export class NotifModule {}
