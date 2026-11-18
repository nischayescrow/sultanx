import { Inject, Injectable, forwardRef } from '@nestjs/common';
import { MissionBoardService } from './mission-board.service';
import { MissionProgressService } from '../mission-progress/mission-progress.service';
import { MissionProgressTransactionService } from '../mission-progress-transactions/mission-progress-transaction.service';
import { SeasonService } from '../season/season.service';
import { LocalizationService } from '../localization/localization.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { DoNotFinishReason } from '../match-player-data/schemas/match-players-data.schema';
import {
  MissionMatchType,
  MissionMode,
  MissionProgressStatus,
  MissionTaskType,
  MissionType,
  catalogModeMatches,
  resolveMissionModeFromMatch,
} from './types/mission.type';
import {
  MissionChange,
  MissionMatchEvalInput,
  MissionPopUpItem,
} from './types/mission-board.type';
import { computeSeasonMissionWindow } from './mission-window.util';
import { SR6_MODES } from './mission-board.rules';
import { Mission } from './schemas/mission.schema';
import { MongoEntity } from '@/types/common.type';
import { Language } from '../game-setting/schemas/game-setting.schema';

@Injectable()
export class MissionEvaluatorService {
  constructor(
    private readonly boardService: MissionBoardService,
    private readonly progressService: MissionProgressService,
    @Inject(forwardRef(() => MissionProgressTransactionService))
    private readonly trxnService: MissionProgressTransactionService,
    private readonly seasonService: SeasonService,
    private readonly localizationService: LocalizationService,
    private readonly gameSettingService: GameSettingService,
  ) {}

  /** Runs domain rules and persists resulting state. */
  async applyForSettledMatch(
    input: MissionMatchEvalInput,
  ): Promise<{ missionPopUp: MissionPopUpItem[]; changes: MissionChange[] }> {
    const mode = resolveMissionModeFromMatch(
      input.gameModeIdentity,
      input.roomType,
      input.isPrivateRoom,
    );
    if (!mode) {
      return { missionPopUp: [], changes: [] };
    }

    try {
      const season = await this.seasonService.requireActiveSeason();
      const { currentDay, currentWeek } = computeSeasonMissionWindow(season);

      const { progress, catalog } = await this.boardService.syncActiveWindow(
        input.userId,
        season.seasonId,
        currentDay,
        currentWeek,
      );

      const lang =
        (input.userLang as Language | undefined) ??
        (await this.gameSettingService.getUserLang(input.userId));

      const progressId =
        typeof progress._id === 'string'
          ? progress._id
          : typeof (progress._id as { toHexString?: () => string })
                ?.toHexString === 'function'
            ? (progress._id as { toHexString: () => string }).toHexString()
            : String(progress._id ?? '');
      if (!progressId) {
        return { missionPopUp: [], changes: [] };
      }
      const isWin =
        input.dnfReason === DoNotFinishReason.NONE &&
        input.position === 1 &&
        !input.isDraw;
      // SR1 counts whole seconds, summed across matches (Mission Machine #1).
      const playSeconds = Math.max(
        0,
        Math.floor(
          (input.serverSettle ? input.playSeconds : input.finishTimeSec) ?? 0,
        ),
      );

      const activeForMode = catalog.filter(
        (m) =>
          catalogModeMatches(m.mode, mode) &&
          this.boardService.isInCurrentWindow(m, currentDay, currentWeek),
      );

      const progressById = new Map(
        (progress.progress ?? []).map((p) => [p.missionId, p]),
      );

      const newlyClaimed: MissionPopUpItem[] = [];
      const changes: MissionChange[] = [];

      for (const mission of activeForMode) {
        const item = progressById.get(mission.missionId);
        if (!item || item.status !== MissionProgressStatus.ACTIVE) {
          continue;
        }

        if (
          (mission.taskType === MissionTaskType.SR5 ||
            mission.taskType === MissionTaskType.SR6) &&
          mode === MissionMode.TRAINING
        ) {
          continue;
        }

        const next = this.applyTaskProgress({
          mission,
          count: item.count ?? 0,
          stateCount: item.stateCount ?? 0,
          isWin,
          ...(input.serverSettle
            ? { mode, isTop2: input.isTop2, isDraw: input.isDraw }
            : {}),
          playSeconds,
          driftScore: input.driftScore ?? 0,
          topSpeed: input.topSpeed ?? 0,
          highestSingleDriftScore: input.highestSingleDriftScore ?? 0,
        });

        const reached = next.count >= mission.target;
        const unchanged =
          next.count === (item.count ?? 0) &&
          next.stateCount === (item.stateCount ?? 0);
        if (unchanged && !reached) {
          continue;
        }

        await this.progressService.updateProgressItemStatus(
          progressId,
          mission.missionId,
          {
            status: reached
              ? MissionProgressStatus.COMPLETED
              : MissionProgressStatus.ACTIVE,
            count: next.count,
            stateCount: next.stateCount,
          },
        );

        const change: MissionChange = {
          mission_id: mission.missionId,
          cadence: mission.type === MissionType.WEEKLY ? 'weekly' : 'daily',
          task: mission.taskType,
          text: this.localizationService.translate(mission.missionText, lang),
          before: item.count ?? 0,
          after: next.count,
          target: mission.target,
          completed: reached,
          reward: null,
          bpxp: null,
        };
        changes.push(change);

        if (!reached) {
          continue;
        }

        const claimed = await this.completeAndAutoGrant({
          userId: input.userId,
          seasonId: season.seasonId,
          missionId: mission.missionId,
          mission,
          lang,
        });

        if (claimed) {
          newlyClaimed.push(claimed);
          change.reward = {
            name: claimed.assetName,
            quantity: claimed.quantity,
            asset_type: claimed.assetType,
          };
          change.bpxp = claimed.bpxp ?? null;
        }
      }

      return { missionPopUp: newlyClaimed, changes };
    } catch (error) {
      console.error(
        'MissionEvaluatorService.applyForSettledMatch failed',
        error,
      );
      return { missionPopUp: [], changes: [] };
    }
  }

  /** Runs domain rules and persists resulting state. */
  applyTaskProgress(args: {
    mission: Pick<Mission, 'taskType' | 'matchType' | 'target'>;
    count: number;
    stateCount: number;
    isWin: boolean;
    /** A draw keeps the SR6 streak (Mission Machine SR6, decision 2026-10-22). */
    isDraw?: boolean;
    /**
     * Mode of the settled match (MF5). When given: Elimination SR5 counts a
     * top-2 finish (`isTop2`, Mission Machine R5) and SR6 counts Drift Duel
     * only (R6). Omitted = the legacy rule (SR5 on a win); the settle wiring
     * comes with G06.
     */
    mode?: MissionMode;
    /** Finished in the top 2 (Elimination SR5, R5). */
    isTop2?: boolean;
    /** Match play time in seconds (SR1). */
    playSeconds: number;
    driftScore: number;
    topSpeed: number;
    highestSingleDriftScore: number;
  }): { count: number; stateCount: number } {
    const { mission } = args;
    let count = args.count;
    let stateCount = args.stateCount;

    switch (mission.taskType) {
      case MissionTaskType.SR1: {
        // Cumulative play time in seconds; the target is in seconds too
        // (toProgressUnits on the catalog).
        count = count + args.playSeconds;
        break;
      }
      case MissionTaskType.SR2: {
        if (mission.matchType === MissionMatchType.SINGLE_MATCH) {
          count = Math.max(count, args.driftScore);
        } else {
          count = count + args.driftScore;
        }
        break;
      }

      case MissionTaskType.SR3: {
        count = Math.max(count, args.highestSingleDriftScore);
        break;
      }

      case MissionTaskType.SR4: {
        // Threshold: peak speed reaches target km/h → count = target.
        if (args.topSpeed >= mission.target) {
          count = mission.target;
        }
        break;
      }

      case MissionTaskType.SR5: {
        const counts =
          args.mode === MissionMode.ELIMINATION && args.isTop2 !== undefined
            ? args.isTop2
            : args.isWin;
        if (counts) {
          count = count + 1;
        }
        break;
      }

      case MissionTaskType.SR6: {
        // Drift Duel only (R6): other modes neither extend nor reset it.
        if (args.mode !== undefined && !SR6_MODES.has(args.mode)) {
          break;
        }
        // Win +1; draw keeps the streak; loss or quit resets it.
        if (args.isWin) {
          stateCount = stateCount + 1;
          count = stateCount;
        } else if (!args.isDraw) {
          stateCount = 0;
          count = 0;
        }
        break;
      }
      default:
        break;
    }

    if (count > mission.target) {
      count = mission.target;
    }

    return { count, stateCount };
  }

  /** Internal: complete and auto grant. */
  private async completeAndAutoGrant(args: {
    userId: string;
    seasonId: number;
    missionId: number;
    mission: MongoEntity<Mission>;
    lang: Language;
  }): Promise<MissionPopUpItem | null> {
    try {
      await this.trxnService.completeMission({
        userId: args.userId,
        seasonId: args.seasonId,
        missionId: args.missionId,
      });
    } catch (error) {
      const msg = String((error as Error)?.message ?? error).toLowerCase();
      if (
        !msg.includes('already') &&
        !msg.includes('completed') &&
        !msg.includes('claimed')
      ) {
        console.error('completeMission failed', error);
        return null;
      }
    }

    try {
      const paid = await this.trxnService.claimReward({
        userId: args.userId,
        seasonId: args.seasonId,
        missionId: args.missionId,
      });
      // M23: the claim credits the mission's BPXP on the active pass
      const bpxp = (paid as { bpxp?: { bpxp: number } | null } | undefined)
        ?.bpxp?.bpxp;

      const reward = await this.boardService.resolveReward(
        String(args.mission.rewardId),
        args.lang,
      );

      return {
        missionId: args.missionId,
        missionText: this.localizationService.translate(
          args.mission.missionText,
          args.lang,
        ),
        target: args.mission.target,
        quantity: reward.quantity,
        assetName: reward.assetName,
        assetId: reward.assetId,
        assetType: reward.assetType,
        bpxp: bpxp && bpxp > 0 ? bpxp : null,
      };
    } catch (error) {
      console.error('auto claimReward failed', error);
      // Leave COMPLETED for manual CLAIM fallback.
      const reward = await this.boardService.resolveReward(
        String(args.mission.rewardId),
        args.lang,
      );
      return {
        missionId: args.missionId,
        missionText: this.localizationService.translate(
          args.mission.missionText,
          args.lang,
        ),
        target: args.mission.target,
        quantity: reward.quantity,
        assetName: reward.assetName,
        assetId: reward.assetId,
        assetType: reward.assetType,
      };
    }
  }
}
