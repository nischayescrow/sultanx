import { BadRequestException, Injectable } from '@nestjs/common';
import { RemoteConfigService } from '../config/config.service';
import { WalletSource } from '../wallet/types/wallet.type';
import { ServerAnalyticsService } from '../analytics/server-analytics.service';
import {
  MissionDifficulty,
  MissionType,
} from '../mission/types/mission.type';
import { difficultyCode, missionRc } from '../mission/mission-board.rules';
import {
  RewardGrantService,
  type RewardGrantResult,
} from './reward-grant.service';
import { RewardGrantKind } from './schemas/reward-grant.schema';

export type MissionRcGrantInput = {
  /** The board the mission belongs to: a pass id (`BP1`, `mission_boards`) or a legacy season id. */
  seasonId: number | string;
  /** Board mission id (GDD `W1-M1`, `D03-S2`, or the legacy numeric id). */
  missionId: string | number;
  type: MissionType;
  difficulty: MissionDifficulty;
  /** The mission's day or week on the server clock (`YYYY-MM-DD` / `YYYY-Www`). */
  windowKey: string;
};

const DIFFICULTY = {
  easy: MissionDifficulty.EASY,
  medium: MissionDifficulty.MEDIUM,
  hard: MissionDifficulty.HARD,
} as const;

export const missionRcKey = (userId: string, m: MissionRcGrantInput) =>
  `mission_rc:${userId}:${m.seasonId}:${m.missionId}:${m.windowKey}`;

/**
 * Mission RC (Mission Machine R14, MF5): the `economy.mission_rc_table`
 * value for the mission's cadence and difficulty (daily 15/20/35, weekly
 * 35/55/80), × Prosperity Index, once per (player, mission, window). The
 * completion trigger (mission progress at match settle) stays with G06
 * (paused); the claim calls `grantMissionRc`.
 */
@Injectable()
export class MissionRewardService {
  constructor(
    private readonly config: RemoteConfigService,
    private readonly grants: RewardGrantService,
    private readonly analytics: ServerAnalyticsService,
  ) {}

  /** RC the table gives a mission today (before the Prosperity Index). */
  async rcFor(type: MissionType, difficulty: MissionDifficulty) {
    const economy = await this.config.get('economy');
    return missionRc(type, difficulty, economy.mission_rc_table);
  }

  /**
   * RC for a mission of the `mission_boards` key (ADM-48): its cadence and
   * difficulty come from the board, so the caller passes only ids.
   */
  async grantBoardMission(
    userId: string,
    ref: { passId: string; missionId: string; windowKey: string },
  ): Promise<RewardGrantResult> {
    const boards = await this.config.get('mission_boards');
    const mission = boards.passes
      .find((p) => p.pass_id === ref.passId)
      ?.missions.find((m) => m.id === ref.missionId);
    if (!mission) {
      throw new BadRequestException(
        `Unknown mission ${ref.passId} ${ref.missionId}`,
      );
    }
    return this.grantMissionRc(userId, {
      seasonId: ref.passId,
      missionId: mission.id,
      type: mission.type === 'weekly' ? MissionType.WEEKLY : MissionType.DAILY,
      difficulty: DIFFICULTY[mission.difficulty],
      windowKey: ref.windowKey,
    });
  }

  async grantMissionRc(
    userId: string,
    mission: MissionRcGrantInput,
  ): Promise<RewardGrantResult> {
    if (!mission.windowKey) {
      throw new BadRequestException('windowKey is required');
    }
    const base = await this.rcFor(mission.type, mission.difficulty);
    const result = await this.grants.grant({
      userId,
      kind: RewardGrantKind.MISSION,
      grantKey: missionRcKey(userId, mission),
      rc: {
        base,
        source: WalletSource.MISSION,
        referenceType: 'mission',
      },
      meta: {
        seasonId: mission.seasonId,
        missionId: String(mission.missionId),
        type: mission.type,
        difficulty: mission.difficulty,
        windowKey: mission.windowKey,
      },
    });

    if (result.created) {
      this.analytics.emit({
        name: 'mission_event',
        userId,
        params: {
          action: 'completed',
          mission_id: String(mission.missionId),
          cadence: mission.type === MissionType.WEEKLY ? 'weekly' : 'daily',
          difficulty: difficultyCode(mission.difficulty),
          rc: result.rc?.granted ?? 0,
        },
      });
    }
    return result;
  }
}
