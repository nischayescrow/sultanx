import { forwardRef, Inject, Injectable, Logger } from '@nestjs/common';
import type { Types } from 'mongoose';
import type { AntiCheatReclaim } from '@/modules/anti-cheat/schemas/anti-cheat-flag.schema';
import { ClockService } from '@/modules/clock/clock.service';
import { CrewService } from '@/modules/crew/crew.service';
import { CrewSeasonScoreService } from '@/modules/crew-season-score/crew-season-score.service';
import { GamemodeService } from '@/modules/gamemode/gamemode.service';
import { GameModeCode } from '@/modules/gamemode/types/game-mode-code';
import { InboxService } from '@/modules/inbox/inbox.service';
import { InboxMessageType } from '@/modules/inbox/types/inbox.types';
import { LadderBoardService } from '@/modules/leaderboard/ladder-board.service';
import { LeaderboardService } from '@/modules/leaderboard/leaderboard.service';
import {
  MatchRepository,
  type MatchRow,
} from '@/modules/match/repositories/match.repository';
import type {
  ParticipantSettlement,
  RankStateView,
  RxpBlockView,
} from '@/modules/match/types/match.types';
import { MatchPlayerDataService } from '@/modules/match-player-data/match-player-data.service';
import { PlayerRankStateService } from '@/modules/player-rank-state/player-rank-state.service';
import type { LadderPlace } from '@/modules/player-rank-state/rank-reversal';
import { RankProgressionService } from '@/modules/player-rank-state/rank-progression.service';
import { levelForXp } from '@/modules/playerlevel/level-curve';
import { UserService } from '@/modules/user/user.service';
import { LedgerAsset } from '@/modules/wallet/types/wallet.type';
import { WalletService } from '@/modules/wallet/wallet.service';
import {
  correctionGrantKey,
  matchGrantKey,
  RANK_NO,
  STEP,
} from './match-settle.service';
import { TrainingBestRepository } from './repositories/training-best.repository';

/** The parts of a take-back; a failed one is listed in `reclaim.pending`. */
export enum ReversalPart {
  RC = 'rc',
  LXP = 'lxp',
  RXP = 'rxp',
  BOARDS = 'leaderboards',
  EXP = 'exp',
  HISTORY = 'history',
  TRAINING_BEST = 'training_best',
  CREW_SCORE = 'crew_score',
  /** BF73: the Inbox message to the voided Captain (NT-040). */
  MESSAGE = 'message',
}

export type ReversalInput = {
  matchId: string;
  userId: string;
  slot: number;
  /** The anti-cheat flag the match was voided for. */
  flagId: string;
  /** What earlier calls took back. */
  prior: AntiCheatReclaim | null;
  /** The Captain is suspended: the Suspension Screen tells them, not NT-040. */
  suspended: boolean;
};

/**
 * BF69 (Anti-Cheat #12): takes back what a match paid, as if it never
 * happened, when staff void it after it was paid (Void, Suspend, Reclaim).
 *
 * - RC, LXP, RXP and EXP: what the match really paid, each never below 0; a
 *   loss of RXP is given back. Level, rank and sub-tier are worked out again.
 * - The ladder, the boards, Statistics, the Training best and the Crew score
 *   follow; the Match History row stays with nothing earned.
 * - Stays: level-up and rank-up rewards, missions, achievements, BPXP, the
 *   win-streak and first-match bonuses, daily caps and the other Captains'
 *   results.
 * - A Drift Duel an earlier void had corrected to a win (BF73) goes back with
 *   what that correction added.
 * - The Captain gets NT-040 "Match not counted" in the Inbox, once per match
 *   (BF73), unless they are suspended.
 *
 * Every part can run again: a ledger key or the match id stored with the new
 * value makes it happen once. A part that fails does not stop the others; it
 * is returned in `pending` and the next call finishes it. The caller marks the
 * result voided first. A match that was never paid only gets its Match History
 * row marked (Statistics & History #13): nothing goes back and no NT-040.
 */
@Injectable()
export class MatchReversalService {
  private readonly logger = new Logger(MatchReversalService.name);

  constructor(
    private readonly matches: MatchRepository,
    @Inject(forwardRef(() => WalletService))
    private readonly wallet: WalletService,
    @Inject(forwardRef(() => UserService))
    private readonly users: UserService,
    private readonly rankStates: PlayerRankStateService,
    private readonly rankProgression: RankProgressionService,
    private readonly leaderboards: LeaderboardService,
    private readonly ladderBoards: LadderBoardService,
    private readonly gamemodes: GamemodeService,
    @Inject(forwardRef(() => CrewService))
    private readonly crew: CrewService,
    private readonly crewScores: CrewSeasonScoreService,
    private readonly playerData: MatchPlayerDataService,
    private readonly trainingBests: TrainingBestRepository,
    private readonly clock: ClockService,
    private readonly inbox: InboxService,
  ) {}

  /** RC a match paid this Captain: the match RC, or its Drift Club prizes. */
  async rcPaid(
    match: Pick<MatchRow, '_id' | 'mode'>,
    userId: string,
  ): Promise<number> {
    const matchId = String(match._id);
    if (match.mode === GameModeCode.DRIFT_CLUB) {
      return this.wallet.clubPrizesOfMatch(userId, matchId);
    }
    return this.granted(matchId, userId, LedgerAsset.RC);
  }

  async reverse(input: ReversalInput): Promise<AntiCheatReclaim | null> {
    const { matchId, userId, flagId, prior } = input;
    const match = await this.matches.findById(matchId);
    const settlement =
      match?.participants.find(
        (p) => p.slot === input.slot && String(p.userId) === userId,
      )?.settlement ?? null;
    if (!match || !settlement) return null;

    // The ledger says what was paid. Everything else goes with a paid result:
    // a held match, or one voided at settle, has nothing to take back.
    const paid = settlement.paid === true;
    const [rcOwed, lxpOwed] = await Promise.all([
      this.rcPaid(match, userId),
      this.granted(matchId, userId, LedgerAsset.LXP),
    ]);
    if (!paid && rcOwed <= 0 && lxpOwed <= 0) {
      return this.markNeverPaid(input, settlement);
    }

    const paidAt = new Date(
      settlement.settledAt ?? match.endedAt ?? match.createdAt ?? 0,
    );
    const out: AntiCheatReclaim = {
      ...prior,
      rcOwed,
      rcTaken: prior?.rcTaken ?? 0,
      lxpOwed,
      lxpTaken: prior?.lxpTaken ?? 0,
      at: this.clock.now(),
      pending: [],
    };
    const part = async (name: ReversalPart, run: () => Promise<void>) => {
      try {
        await run();
      } catch (err) {
        out.pending!.push(name);
        this.logger.error(
          `take back ${name} match=${matchId} user=${userId} flag=${flagId}: ${String(err)}`,
        );
      }
    };
    const debit = {
      userId,
      referenceType: 'anti_cheat_flag',
      referenceId: flagId,
    };

    await part(ReversalPart.RC, async () => {
      const res = await this.wallet.takeBack({
        ...debit,
        asset: LedgerAsset.RC,
        owed: rcOwed,
        taken: prior?.rcTaken ?? 0,
        keyPrefix: `ac:${flagId}:RC`,
        meta: { matchId, owed: rcOwed },
      });
      out.rcTaken = res.taken;
    });

    await part(ReversalPart.LXP, async () => {
      const res = await this.wallet.takeBack({
        ...debit,
        asset: LedgerAsset.LXP,
        owed: lxpOwed,
        taken: 0,
        keyPrefix: `ac:${flagId}:LXP`,
        meta: { matchId, owed: lxpOwed },
      });
      out.lxpTaken = res.taken;
      if (res.balanceBefore !== null && res.balanceAfter !== null) {
        out.levelBefore = levelForXp(res.balanceBefore);
        out.levelAfter = levelForXp(res.balanceAfter);
      }
      if (res.taken > 0) await this.users.lowerLevelToXp(userId);
    });

    if (paid) {
      await this.takeBackRest(match, settlement, input, paidAt, out, part);
    } else {
      // Settle died before `paid` was saved: only the ledger paid, and the
      // row still reads NOT COUNTED (Statistics & History #13).
      await part(ReversalPart.HISTORY, () =>
        this.playerData.markVoided(userId, matchId),
      );
    }
    if (!input.suspended) {
      await part(ReversalPart.MESSAGE, () => this.tellVoided(userId, matchId));
    }
    return out;
  }

  /**
   * BF84 · Statistics & History #13 (Anti-Cheat #12): a match voided before it
   * was paid (held, then voided by staff, or voided at settle). Nothing went
   * out, so nothing comes back and there is no NT-040, but the Match History
   * row reads NOT COUNTED. Null when that is done; a mark that failed is named
   * in `pending` like any part, and the next call (Reclaim) finishes it.
   */
  private async markNeverPaid(
    input: ReversalInput,
    settlement: ParticipantSettlement,
  ): Promise<AntiCheatReclaim | null> {
    if (settlement.state !== 'voided') return null; // still held: undecided
    const { matchId, userId, flagId, prior } = input;
    try {
      await this.playerData.markVoided(userId, matchId);
    } catch (err) {
      this.logger.error(
        `take back ${ReversalPart.HISTORY} match=${matchId} user=${userId} flag=${flagId}: ${String(err)}`,
      );
      return {
        rcOwed: 0,
        rcTaken: 0,
        lxpOwed: 0,
        lxpTaken: 0,
        at: this.clock.now(),
        pending: [ReversalPart.HISTORY],
      };
    }
    // An earlier call that could not mark the row is finished now.
    return prior?.pending?.length
      ? { ...prior, at: this.clock.now(), pending: [] }
      : null;
  }

  /**
   * NT-040 (Anti-Cheat #12): Inbox only, one per voided match. It never names
   * what triggered the void. A deleted account has no Inbox.
   */
  private async tellVoided(userId: string, matchId: string): Promise<void> {
    if (!(await this.users.findLeanById(userId, { _id: 1 }))) return;
    await this.inbox.write({
      userId,
      type: InboxMessageType.MATCH_VOIDED,
      sourceRef: `match:${matchId}`,
    });
  }

  /** Everything outside the ledger, for a paid result. */
  private async takeBackRest(
    match: MatchRow,
    settlement: ParticipantSettlement,
    input: ReversalInput,
    paidAt: Date,
    out: AntiCheatReclaim,
    part: (name: ReversalPart, run: () => Promise<void>) => Promise<void>,
  ): Promise<void> {
    const { matchId, userId } = input;
    const { result, steps, correction } = settlement;
    // What the match paid first; what a correction added comes on top (BF73).
    const first = correction?.from ?? result;
    const rxp = first?.rxp ?? null;

    out.rxpOwed ??= 0;
    out.rxpTaken ??= 0;
    out.rxpReturned ??= 0;
    if (rxp) {
      await part(ReversalPart.RXP, () =>
        this.takeBackRxp(match, settlement, rxp, input, paidAt, out),
      );
      await part(ReversalPart.BOARDS, () =>
        this.takeBackBoards(
          match,
          boardRankXp(rxp) + (correction?.added.board ?? 0),
          userId,
          paidAt,
        ),
      );
    }

    // EXP is stored only as Crew EXP (Crew #14); RC and LXP came from it.
    out.expOwed = steps?.includes(STEP.CREW_EXP)
      ? Math.max(0, Math.floor(first?.exp?.final ?? 0)) +
        (correction?.added.exp ?? 0)
      : 0;
    out.expTaken ??= 0;
    if (out.expOwed > 0) {
      await part(ReversalPart.EXP, async () => {
        const taken = await this.crew.takeBackMatchExp(userId, {
          matchId,
          exp: out.expOwed!,
          earnedAt: paidAt,
        });
        // 0 when the Captain has left that Crew since an earlier call took it.
        out.expTaken = Math.max(out.expTaken ?? 0, taken);
      });
    }

    await part(ReversalPart.HISTORY, () =>
      this.playerData.markVoided(userId, matchId),
    );
    if (match.mode === GameModeCode.TRAINING) {
      await part(ReversalPart.TRAINING_BEST, () =>
        this.resetTrainingBest(userId, match._id),
      );
    }
    // After the rank and the voided row: both boards and the Crew score read them.
    this.ladderBoards.clearSnapshots();
    if (match.ranked) {
      await part(ReversalPart.CREW_SCORE, () =>
        this.crewScores.addMatchRankXp(userId),
      );
    }
  }

  private async takeBackRxp(
    match: MatchRow,
    settlement: ParticipantSettlement,
    rxp: RxpBlockView,
    input: ReversalInput,
    paidAt: Date,
    out: AntiCheatReclaim,
  ): Promise<void> {
    const seasonId = await seasonOfMatch(
      match,
      settlement,
      paidAt,
      this.rankStates,
    );
    out.seasonId = seasonId;
    const done = await this.rankProgression.reverseMatch(
      input.userId,
      seasonId,
      {
        matchId: input.matchId,
        before: placeOf(rxp.before),
        after: placeOf(rxp.after),
        paidAt,
        at: out.at,
      },
    );
    if (!done) return; // no rank row: the account was deleted
    out.rxpOwed = Math.max(0, done.paid);
    out.rxpTaken = Math.max(0, done.taken);
    out.rxpReturned = Math.max(0, -done.taken);
    out.rankBefore = done.from;
    out.rankAfter = done.to;
  }

  /** The daily / weekly / season Rank XP counters that still hold the match. */
  private async takeBackBoards(
    match: MatchRow,
    rankXp: number,
    userId: string,
    paidAt: Date,
  ): Promise<void> {
    if (rankXp === 0) return;
    const mode = await this.gamemodes.findByCode(match.mode);
    await this.leaderboards.takeBackRankXp(userId, String(mode._id), {
      matchId: String(match._id),
      rankXp,
      still: await countersHolding(paidAt, this.clock, this.rankStates),
    });
  }

  private async resetTrainingBest(
    userId: string,
    matchId: Types.ObjectId,
  ): Promise<void> {
    const next = await this.matches.bestTrainingDrift(userId, matchId);
    await this.trainingBests.replace(userId, matchId, next);
  }

  private async granted(
    matchId: string,
    userId: string,
    asset: LedgerAsset,
  ): Promise<number> {
    const rows = await Promise.all(
      [matchGrantKey, correctionGrantKey].map((key) =>
        this.wallet.findTransactionByIdempotencyKey(
          key(matchId, userId, asset),
        ),
      ),
    );
    return rows.reduce((sum, row) => sum + (row?.amount ?? 0), 0);
  }
}

/** A match counts for the season it started in (Rank Algorithm #16). */
export async function seasonOfMatch(
  match: MatchRow,
  settlement: ParticipantSettlement,
  paidAt: Date,
  rankStates: Pick<PlayerRankStateService, 'currentSeasonId'>,
): Promise<number> {
  return (
    settlement.rankBefore?.seasonId ??
    (await rankStates.currentSeasonId(
      new Date(match.startedAt ?? match.createdAt ?? paidAt),
    ))
  );
}

/** Which board counters still hold a match paid at `paidAt`. */
export async function countersHolding(
  paidAt: Date,
  clock: Pick<ClockService, 'dayKey' | 'weekKey'>,
  rankStates: Pick<PlayerRankStateService, 'currentSeasonId'>,
): Promise<{ daily: boolean; weekly: boolean; season: boolean }> {
  const [then, now] = await Promise.all([
    rankStates.currentSeasonId(paidAt),
    rankStates.currentSeasonId(),
  ]);
  return {
    daily: clock.dayKey(paidAt) === clock.dayKey(),
    weekly: clock.weekKey(paidAt) === clock.weekKey(),
    season: then === now,
  };
}

/** The ladder place a stored result shows. */
export const placeOf = (s: RankStateView): LadderPlace => ({
  rank: RANK_NO[s.rank],
  subTier: s.sub_tier ?? 0,
  rankXp: s.rank_xp,
});

/**
 * Rank XP the settle added to the board counters: the match's RXP, less what
 * the rank floor absorbed (its FLOOR line).
 */
export function boardRankXp(
  rxp: Pick<RxpBlockView, 'total' | 'lines'>,
): number {
  return rxp.lines
    .filter((l) => l.id === 'FLOOR')
    .reduce((sum, l) => sum + l.rxp, rxp.total);
}
