import { Injectable, Logger, Optional } from '@nestjs/common';
import { AbHooksService, type AbArm } from '../ab-hooks/ab-hooks.service';
import { ServerAnalyticsService } from '../analytics/server-analytics.service';
import { riyadhDayKey } from '../clock/clock.util';
import type { MissionRcTable } from '../config/keys/economy.schema';
import { RedisService } from '../redis/redis.service';
import { difficultyCode } from './mission-board.rules';
import { MissionDifficulty } from './types/mission.type';

/** Guard lifetime: the mission day plus a margin (keys carry the day). */
export const MISSION_ASSIGNED_TTL_MS = 2 * 86_400_000;

/** One daily mission the board shows, with the RC it offers. */
export interface AssignedDailyMission {
  missionId: number;
  difficulty: MissionDifficulty;
  /** Table RC offered on the board (EX-007 arm included; before Prosperity). */
  rc: number;
}

/**
 * BF16 (Maulik §86, A/B Testing › Specs EX-007): EV-010 `mission_event`
 * action=assigned, once per Captain, mission and mission day, when the board
 * first shows the day's daily missions. The EX-007 exposure (EV-039, once
 * per Captain) is logged at the same point.
 */
@Injectable()
export class MissionAssignedService {
  private readonly logger = new Logger(MissionAssignedService.name);

  constructor(
    private readonly redis: RedisService,
    private readonly analytics: ServerAnalyticsService,
    @Optional() private readonly abHooks?: AbHooksService,
  ) {}

  /** Guard key: one per Captain, mission day (Riyadh) and mission. */
  static key(userId: string, missionDay: Date, missionId: number): string {
    return `mission_assigned:${userId}:${riyadhDayKey(missionDay)}:${missionId}`;
  }

  /**
   * Sends EV-010 assigned for each daily mission not yet sent this mission
   * day; when at least one was new and the Captain has an EX-007 arm, logs
   * the exposure. Returns the mission ids sent. Never throws (a guard failure
   * sends nothing, so an event is never doubled).
   */
  async noteDailyShown(
    userId: string,
    missionDay: Date,
    missions: AssignedDailyMission[],
    rcArm: AbArm<MissionRcTable> | null,
  ): Promise<number[]> {
    const sent: number[] = [];
    for (const m of missions) {
      try {
        const first = await this.redis.tryLock(
          MissionAssignedService.key(userId, missionDay, m.missionId),
          '1',
          MISSION_ASSIGNED_TTL_MS,
        );
        if (!first) continue;
      } catch (err) {
        this.logger.warn(
          `mission assigned guard failed: ${(err as Error)?.message ?? err}`,
        );
        continue;
      }
      this.analytics.emit({
        name: 'mission_event',
        userId,
        params: {
          action: 'assigned',
          mission_id: String(m.missionId),
          cadence: 'daily',
          difficulty: difficultyCode(m.difficulty),
          rc: m.rc,
        },
      });
      sent.push(m.missionId);
    }
    if (sent.length > 0 && rcArm && this.abHooks) {
      await this.abHooks.exposeMissionAssigned(userId, rcArm.variant);
    }
    return sent;
  }
}
