import { Injectable, NotFoundException } from '@nestjs/common';
import { Types } from 'mongoose';
import { RankConfigService } from '../rank-config/rank-config.service';
import { RankConfigConstants } from '../rank-config/types/rank-config.types';
import { PlayerRankStateService } from './player-rank-state.service';
import { PlayerRankService } from '../player-rank/player-rank.service';
import { RankProgressService } from '../rank-progress/rank-progress.service';
import { GameDataService } from '../gameData/gameData.service';
import { GameDataTrxnService } from '../game-data-transaction/game-data-transaction.service';
import { QueueService } from '../queue/queue.service';
import { JobName, QueueName } from '../queue/queue.constants';
import { GameDataSource } from '../gameData/schemas/gameData.schema';
import { GetGameAssetFullDataType } from '../gameData/types/gameData.type';
import { GameDataTrxnCreatePayload } from '../game-data-transaction/dto/game-data-transaction.dto';
import { GameDataTrxnType } from '../game-data-transaction/schemas/game-data-transaction.schema';
import { PlayerRankNo } from '../user/schemas/user.schema';
import {
  applyRankXpDelta,
  ApplyRankXpOptions,
  RankLadderSnapshot,
  RankProgressionEvent,
  RankProgressionResult,
} from './rank-progression.engine';
import {
  newPeakFullRankPromotes,
  toRankProgressAudits,
} from './rank-progression.audit';
import { MongoEntity } from '@/types/common.type';
import { PlayerRankState } from './schemas/player-rank-state.schema';

export type ApplyRankProgressionOptions = ApplyRankXpOptions & {
  matchId?: string;
  /** Skip resolveSeasonId when caller already knows the season. */
  seasonId?: number;
  /** Skip getActive when caller already loaded rank config. */
  config?: RankConfigConstants;
  /** Skip ensureForUser when caller already loaded seasonal state. */
  currentState?: MongoEntity<PlayerRankState>;
};

export type ApplyRankProgressionResult = RankProgressionResult & {
  seasonId: number;
  previous: RankLadderSnapshot;
  persisted: MongoEntity<PlayerRankState>;
  grantedRewardRanks: PlayerRankNo[];
};

@Injectable()
export class RankProgressionService {
  constructor(
    private readonly rankConfigService: RankConfigService,
    private readonly playerRankStateService: PlayerRankStateService,
    private readonly playerRankService: PlayerRankService,
    private readonly rankProgressService: RankProgressService,
    private readonly gameDataService: GameDataService,
    private readonly gameDataTrxnService: GameDataTrxnService,
    private readonly queueService: QueueService,
  ) {}

  /**
   * Converts a persisted PlayerRankState document into a pure ladder snapshot.
   * Engine/preview helpers only accept this shape — no Mongoose document methods.
   */
  toSnapshot(
    state: Pick<
      PlayerRankState,
      | 'rank'
      | 'subTier'
      | 'rankXp'
      | 'demotionShieldActive'
      | 'duelWinStreak'
      | 'peakRankThisSeason'
      | 'lastRankedMatchAt'
    >,
  ): RankLadderSnapshot {
    return {
      rank: state.rank,
      subTier: state.subTier,
      rankXp: state.rankXp,
      demotionShieldActive: state.demotionShieldActive,
      duelWinStreak: state.duelWinStreak,
      peakRankThisSeason: state.peakRankThisSeason,
      lastRankedMatchAt: state.lastRankedMatchAt ?? null,
    };
  }

  /**
   * Runs applyRankXpDelta without writing Mongo or granting rewards.
   * Useful for previews/tools; production settle always uses applyToUser.
   */
  preview(
    current: RankLadderSnapshot,
    rankXpDelta: number,
    config: RankConfigConstants,
    options?: ApplyRankXpOptions,
  ): RankProgressionResult {
    return applyRankXpDelta(current, rankXpDelta, config, options);
  }

  /**
   * Load active config + user seasonal state (unless shared), apply RankXP delta, persist ladder.
   * Then grant catalog rewards for new-peak FULL_RANK_PROMOTE and write rank-progress audits.
   * Clears lastDecayAt when the match touches lastRankedMatchAt (player is active again).
   */
  async applyToUser(
    userId: string,
    rankXpDelta: number,
    options: ApplyRankProgressionOptions = {},
    seasonId?: number,
  ): Promise<ApplyRankProgressionResult> {
    const {
      matchId,
      seasonId: optionsSeasonId,
      config: sharedConfig,
      currentState,
      ...xpOptions
    } = options;

    const config = sharedConfig ?? (await this.rankConfigService.getActive());
    const sid =
      optionsSeasonId ??
      seasonId ??
      currentState?.seasonId ??
      (await this.playerRankStateService.resolveSeasonId());
    const currentDoc =
      currentState ??
      (await this.playerRankStateService.ensureForUser(userId, sid));
    const previous = this.toSnapshot(currentDoc);
    const result = applyRankXpDelta(
      previous,
      rankXpDelta,
      config,
      xpOptions,
    );

    const persisted = await this.playerRankStateService.updateState(
      userId,
      {
        rank: result.state.rank,
        subTier: result.state.subTier,
        rankXp: result.state.rankXp,
        demotionShieldActive: result.state.demotionShieldActive,
        duelWinStreak: result.state.duelWinStreak,
        peakRankThisSeason: result.state.peakRankThisSeason,
        lastRankedMatchAt: result.state.lastRankedMatchAt,
        ...(xpOptions.touchLastRankedMatchAt === false
          ? {}
          : { lastDecayAt: null }),
      },
      sid,
      currentDoc,
    );

    const grantedRewardRanks = await this.grantAndAudit(
      userId,
      sid,
      previous,
      result.events,
      rankXpDelta,
      xpOptions.now ?? new Date(),
      matchId,
    );

    return {
      ...result,
      seasonId: sid,
      previous,
      persisted,
      grantedRewardRanks,
    };
  }

  /**
   * Filters progression events to FULL_RANK_PROMOTE only (any peak).
   * Prefer newPeakFullRankPromotes for reward gating; this helper is for callers that need all full promotes.
   */
  fullRankPromotes(
    events: RankProgressionEvent[],
  ): Extract<
    RankProgressionEvent,
    { type: 'FULL_RANK_PROMOTE' }
  >[] {
    return events.filter(
      (e): e is Extract<RankProgressionEvent, { type: 'FULL_RANK_PROMOTE' }> =>
        e.type === 'FULL_RANK_PROMOTE',
    );
  }

  /**
   * Grants player-rank catalog rewards for new seasonal peak full promotes,
   * writes rank-progress audit rows, credits inventory via GameDataTrxn, and enqueues queue jobs.
   * Returns the list of ranks that actually received a reward this apply.
   */
  private async grantAndAudit(
    userId: string,
    seasonId: number,
    previous: RankLadderSnapshot,
    events: RankProgressionEvent[],
    rankXpDelta: number,
    changedAt: Date,
    matchId?: string,
  ): Promise<PlayerRankNo[]> {
    const promotes = newPeakFullRankPromotes(
      previous.peakRankThisSeason,
      events,
    );
    const gameDataTrnxIdByToRank = new Map<PlayerRankNo, string>();
    const trxns: GameDataTrxnCreatePayload[] = [];

    if (promotes.length) {
      const catalogs = await Promise.all(
        promotes.map((p) =>
          this.playerRankService.findCatalogByRank(p.toRank, {
            rewardId: 1,
            rank: 1,
          }),
        ),
      );
      const rewardIds = catalogs.map((doc, i) => {
        if (!doc?.rewardId) {
          throw new NotFoundException(
            `Rank ${promotes[i].toRank} reward not found`,
          );
        }
        return String(doc.rewardId);
      });
      const rewards =
        await this.gameDataService.getGameAndAssetFullDocs(rewardIds);

      for (let i = 0; i < promotes.length; i++) {
        const trxnId = new Types.ObjectId();
        gameDataTrnxIdByToRank.set(promotes[i].toRank, String(trxnId));
        trxns.push(this.toRewardTrxn(userId, String(trxnId), rewards[i]));
      }
    }

    const progressDocs = toRankProgressAudits(previous, events, {
      userId,
      seasonId,
      rankXpDelta,
      changedAt,
      matchId,
      gameDataTrnxIdByToRank,
    });

    if (progressDocs.length || trxns.length) {
      await Promise.all([
        progressDocs.length
          ? this.rankProgressService.createMany(progressDocs)
          : Promise.resolve(),
        trxns.length
          ? this.gameDataTrxnService.grantInventoryCredits(trxns)
          : Promise.resolve(),
      ]);
    }

    await this.enqueueRankRewardTrxns(userId, trxns, matchId);
    return promotes.map((p) => p.toRank);
  }

  /**
   * Builds a CREDIT GameDataTrxn payload from a catalog reward's game+asset docs.
   * Source is REWARD_SYSTEM so inventory/ledger treat it as a rank unlock grant.
   */
  private toRewardTrxn(
    userId: string,
    trxnId: string,
    getData: GetGameAssetFullDataType,
  ): GameDataTrxnCreatePayload {
    const payload: GameDataTrxnCreatePayload = {
      _id: trxnId,
      userId,
      source: GameDataSource.REWARD_SYSTEM,
      assetName: getData.assetData.assetName,
      assetType: getData.assetData.assetType,
      assetId: getData.assetData.assetId,
      assetDescription:
        getData.assetData.description !== null
          ? getData.assetData.description
          : undefined,
      quantity: getData.gameData.quantity,
      transactionType: GameDataTrxnType.CREDIT,
      isConsumable: getData.gameData.isConsumable,
      isTradable: getData.gameData.isTradable,
      expiresAt: getData.gameData.expiresAt,
    };

    if (getData.assetData.currencyType !== undefined) {
      payload.currencyType = getData.assetData.currencyType;
    }
    if (getData.assetData.rarity !== undefined) {
      payload.rarity = getData.assetData.rarity;
    }

    return payload;
  }

  /**
   * Enqueues CREATE_ASSET_TRXNS for rank reward credits (idempotent jobId).
   * On duplicate-job errors, no-ops; on other failures, falls back to audit-only insert.
   */
  private async enqueueRankRewardTrxns(
    userId: string,
    trxns: GameDataTrxnCreatePayload[],
    matchId?: string,
  ): Promise<void> {
    if (!trxns.length) return;

    const jobId = `rank-rewards-${userId}-${matchId ?? trxns[0]?._id}-${trxns.length}`;

    try {
      await this.queueService.addJob(
        QueueName.GAME_DATA_TRXN,
        JobName.CREATE_ASSET_TRXNS,
        { userId, trxns },
        {
          jobId,
          attempts: 3,
          backoff: { type: 'exponential', delay: 1000 },
          removeOnComplete: 100,
          removeOnFail: 50,
        },
      );
    } catch (error) {
      const msg = String((error as Error)?.message ?? error).toLowerCase();
      if (msg.includes('already') || msg.includes('exists')) {
        return;
      }
      console.error(
        'enqueueRankRewardTrxns failed, inserting audit trxns inline',
        error,
      );
      await this.gameDataTrxnService.createAuditOnlyMany(trxns);
    }
  }
}
