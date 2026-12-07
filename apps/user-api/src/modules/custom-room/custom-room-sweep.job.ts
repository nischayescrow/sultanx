import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { CustomRoomService } from './custom-room.service';

/**
 * Every 15 s: rooms nobody reads (all players gone, app killed) still close
 * on time: empty timed rooms after 5 min (Room R25), silent lobby players,
 * expired invites, rooms whose mode Lobby Config switched off (LC-R6).
 * Idempotent (CAS on the room), safe on every instance.
 */
@Injectable()
export class CustomRoomSweepJob {
  private readonly logger = new Logger(CustomRoomSweepJob.name);

  constructor(private readonly rooms: CustomRoomService) {}

  @Cron('*/15 * * * * *')
  async tick(): Promise<void> {
    try {
      await this.rooms.sweep();
    } catch (error) {
      this.logger.error(`Custom room sweep failed: ${String(error)}`);
    }
  }
}
