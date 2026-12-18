import { forwardRef, Inject, Injectable, Logger } from '@nestjs/common';
import type { AntiCheatCorrection } from '@/modules/anti-cheat/schemas/anti-cheat-flag.schema';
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
import type { MatchParticipant } from '@/modules/match/schemas/match.schema';
import type {
  DuelCorrection,
  ParticipantSettlement,
} from '@/modules/match/types/match.types';
import { MatchHistoryService } from '@/modules/match-history/match-history.service';
import { MatchPlayerDataService } from '@/modules/match-player-data/match-player-data.service';
import { PlayerRankStateService } from '@/modules/player-rank-state/player-rank-state.service';
import { RankProgressionService } from '@/modules/player-rank-state/rank-progression.service';
import { levelForXp } from '@/modules/playerlevel/level-curve';
import { RankConfigService } from '@/modules/rank-config/rank-config.service';
import { ScoreConfigService } from '@/modules/score-config/score-config.service';
import { UserService } from '@/modules/user/user.service';
import { LedgerAsset, WalletSource } from '@/modules/wallet/types/wallet.type';
import { WalletService } from '@/modules/wallet/wallet.service';
import { duelWinAgainstZero } from './duel-correction';
import { countersHolding, seasonOfMatch } from './match-reversal.service';
import { correctionGrantKey, RANK_NO, STEP } from './match-settle.service';

/** The parts of a correction; a failed one is listed in `pending`. */
export enum CorrectionPart {
  /** The other Captain's result is still being settled. */
  SETTLING = 'settling',
  RC = 'rc',
  LXP = 'lxp',
  RXP = 'rxp',
  BOARDS = 'leaderboards',
  EXP = 'exp',
  HISTORY = 'history',
  CREW_SCORE = 'crew_score',
  /** NT-041 to the corrected Captain. */
  MESSAGE = 'message',
}

/** A paid result with the correction saved on it. */
type Corrected = ParticipantSettlement & { correction: DuelCorrection };

/**
 * BF73 (Rank Algorithm #29): when staff void one Captain of a Drift Duel, the
 * other Captain, who was already paid, is corrected to a win against a score
 * of 0.
 *
 * - The missing RC, EXP, LXP and RXP are added (duel-correction.ts), with any
 *   level-up or rank-up this causes and its rewards. Nothing they have is
 *   taken away.
 * - Match History, Statistics, the ladder, the boards, the Crew EXP (while
 *   they are still in that Crew) and the Crew score follow.
 * - NT-041 "Match result corrected" goes to their Inbox once, when all of it
 *   is in. A Captain who had already won gets the missing RXP and no message.
 * - Stays: missions, achievements, BPXP, the first-match bonus, their later
 *   matches, season-end rewards.
 *
 * Nothing changes for a bot, a Captain who quit or disconnected, one whose own
 * result is void, on hold or was never paid (Custom Rooms), and in Elimination
 * and Drift Club.
 *
 * Every part can run again: the plan is saved on the result first, and a
 * ledger key or the match id stored with the new value makes each part happen
 * once. A part that fails does not stop the others; it is returned in
 * `pending` and the next call finishes it. The caller marks the voided
 * Captain's result voided first.
 */
@Injectable()
export class MatchCorrectionService {
  private readonly logger = new Logger(MatchCorrectionService.name);

  constructor(
    private readonly matches: MatchRepository,
    @Inject(forwardRef(() => WalletService))
    private readonly wallet: WalletService,
    @Inject(forwardRef(() => UserService))
    private readonly users: UserService,
    private readonly rankStates: PlayerRankStateService,
    private readonly rankProgression: RankProgressionService,
    private readonly rankConfig: RankConfigService,
    private readonly scoreConfig: ScoreConfigService,
    private readonly leaderboards: LeaderboardService,
    private readonly ladderBoards: LadderBoardService,
    private readonly gamemodes: GamemodeService,
    @Inject(forwardRef(() => CrewService))
    private readonly crew: CrewService,
    private readonly crewScores: CrewSeasonScoreService,
    private readonly playerData: MatchPlayerDataService,
    private readonly history: MatchHistoryService,
    private readonly clock: ClockService,
    private readonly inbox: InboxService,
  ) {}

  /** Null when there is nothing to correct. */
  async correct(input: {
    matchId: string;
    /** The slot of the voided Captain. */
    voidedSlot: number;
  }): Promise<AntiCheatCorrection | null> {
    const match = await this.matches.findById(input.matchId);
    if (match?.mode !== GameModeCode.DRIFT_DUEL || !match.progression) {
      return null;
    }
    const other = match.participants.find((p) => p.slot !== input.voidedSlot);
    if (!other) return null; // a bot (Rank Algorithm #30)
    const { settlement } = other;
    if (!settlement || settlement.state === 'settling') {
      return {
        userId: other.userId,
        outcomeBefore: null,
        rcAdded: 0,
        lxpAdded: 0,
        expAdded: 0,
        rxpAdded: 0,
        messageSent: false,
        at: this.clock.now(),
        pending: [CorrectionPart.SETTLING],
      };
    }
    // Their own result was voided, is on hold or was never paid; a quit or a
    // disconnect keeps its penalty.
    if (
      settlement.state !== 'settled' ||
      !settlement.paid ||
      settlement.rewardExit !== 'completed'
    ) {
      return null;
    }
    const userId = String(other.userId);
    if (!(await this.users.findLeanById(userId, { _id: 1 }))) return null;

    const corrected = settlement.correction
      ? (settlement as Corrected)
      : await this.plan(match, other, settlement, input.voidedSlot);
    if (!corrected) return null;
    return this.addMissing(match, other, corrected);
  }

  /** Works the win out and saves it as the Captain's result, before any part. */
  private async plan(
    match: MatchRow,
    other: MatchParticipant,
    settlement: ParticipantSettlement,
    voidedSlot: number,
  ): Promise<Corrected | null> {
    const mode = await this.gamemodes.findByCode(match.mode);
    const [rules, rankConfig, streakBefore] = await Promise.all([
      this.scoreConfig.getRewardRules(
        GameModeCode.DRIFT_DUEL,
        String(mode._id),
      ),
      this.rankConfig.getActive(),
      this.streakBefore(match, other, settlement),
    ]);
    const opponent = match.roster.find((r) => r.slot === voidedSlot);
    const own = settlement.result.rxp?.before.rank ?? 'salik';
    const plan = duelWinAgainstZero({
      settlement,
      slot: other.slot,
      voidedSlot,
      streakBefore,
      rules,
      rankConfig,
      opponentRank: RANK_NO[opponent?.rank.rank ?? own],
    });
    if (!plan) return null;
    const { outcome, position, streakAfter, result } = settlement;
    const next = {
      outcome: 'win' as const,
      position: 1,
      streakAfter: plan.streakAfter,
      result: plan.result,
      correction: {
        at: this.clock.now(),
        from: {
          outcome,
          position,
          streakAfter,
          exp: result.exp,
          rc: result.rc,
          lxp: result.lxp,
          rxp: result.rxp,
        },
        add: plan.add,
        added: { exp: 0, rc: 0, lxp: 0, rxp: 0, board: 0 },
      },
    };
    await this.matches.setSettlementFields(match._id, other.ticketId, next);
    return { ...settlement, ...next };
  }

  /** Wins in a row this play session before the match (as at settle). */
  private async streakBefore(
    match: MatchRow,
    other: MatchParticipant,
    settlement: ParticipantSettlement,
  ): Promise<number> {
    if (settlement.outcome === 'win') return settlement.streakAfter - 1;
    if (settlement.outcome === 'draw') return settlement.streakAfter;
    const prior = await this.matches.lastSessionSettlement(
      String(other.userId),
      other.playSessionId,
      match.mode,
      match._id,
      match.endedAt ?? settlement.settledAt ?? this.clock.now(),
    );
    return prior?.streakAfter ?? 0;
  }

  private async addMissing(
    match: MatchRow,
    other: MatchParticipant,
    settlement: Corrected,
  ): Promise<AntiCheatCorrection> {
    const matchId = String(match._id);
    const userId = String(other.userId);
    const { correction, steps } = settlement;
    const { from, add } = correction;
    const added = { ...correction.added };
    const result = { ...settlement.result };
    const paidAt = new Date(
      settlement.settledAt ?? match.endedAt ?? correction.at,
    );
    const out: AntiCheatCorrection = {
      userId: other.userId,
      outcomeBefore: from.outcome,
      rcAdded: 0,
      lxpAdded: 0,
      expAdded: add.exp,
      rxpAdded: 0,
      messageSent: false,
      at: correction.at,
      pending: [],
    };
    const part = async (name: CorrectionPart, run: () => Promise<void>) => {
      try {
        await run();
      } catch (err) {
        out.pending.push(name);
        this.logger.error(
          `correct ${name} match=${matchId} user=${userId}: ${String(err)}`,
        );
      }
    };
    const grant = {
      userId,
      source: WalletSource.MATCH,
      referenceType: 'match',
      referenceId: matchId,
      meta: { mode: match.mode, corrected: true },
    };

    if (add.rc > 0) {
      await part(CorrectionPart.RC, async () => {
        const res = await this.wallet.grant({
          ...grant,
          asset: LedgerAsset.RC,
          amount: result.rc.base - from.rc.base,
          atIndex: { index: from.rc.prosperity_index, granted: add.rc },
          idempotencyKey: correctionGrantKey(matchId, userId, LedgerAsset.RC),
        });
        added.rc = res.granted;
      });
    }
    if (add.lxp > 0) {
      await part(CorrectionPart.LXP, async () => {
        const key = correctionGrantKey(matchId, userId, LedgerAsset.LXP);
        // The boost is in the amount; Level 50 takes only what fits.
        const res = await this.wallet.grant({
          ...grant,
          asset: LedgerAsset.LXP,
          amount: add.lxp,
          idempotencyKey: key,
        });
        added.lxp = res.granted;
        result.lxp = { ...result.lxp, granted: from.lxp.granted + res.granted };
        // A repeat finds the row written and still owes the level-up.
        await this.users.applyLevelUpsAfterXpGrant(userId);
        const row = await this.wallet.findTransactionByIdempotencyKey(key);
        if (row) {
          out.levelBefore = levelForXp(row.balanceBefore);
          out.levelAfter = levelForXp(row.balanceAfter);
        }
      });
    }
    if (add.rxp > 0) {
      await part(CorrectionPart.RXP, async () => {
        const seasonId = await seasonOfMatch(
          match,
          settlement,
          paidAt,
          this.rankStates,
        );
        out.seasonId = seasonId;
        const done = await this.rankProgression.correctMatch(userId, seasonId, {
          matchId,
          add: add.rxp,
          paidAt,
          at: correction.at,
        });
        if (!done) return;
        added.rxp = done.added;
        out.rankBefore = done.from;
        out.rankAfter = done.to;
      });
    }
    if (add.board > 0) {
      await part(CorrectionPart.BOARDS, async () => {
        const mode = await this.gamemodes.findByCode(match.mode);
        await this.leaderboards.addCorrectedRankXp(userId, String(mode._id), {
          matchId,
          rankXp: add.board,
          still: await countersHolding(paidAt, this.clock, this.rankStates),
        });
        added.board = add.board;
      });
    }
    if (add.exp > 0 && steps.includes(STEP.CREW_EXP)) {
      await part(CorrectionPart.EXP, async () => {
        const moved = await this.crew.addCorrectedMatchExp(userId, {
          matchId,
          exp: add.exp,
          earnedAt: paidAt,
        });
        // 0 when they have left that Crew since an earlier call added it.
        added.exp = Math.max(added.exp, moved);
      });
    }
    out.rcAdded = added.rc;
    out.lxpAdded = added.lxp;
    out.rxpAdded = added.rxp;

    await part(CorrectionPart.HISTORY, async () => {
      await this.matches.setSettlementFields(match._id, other.ticketId, {
        result,
        correction: { ...correction, added },
      });
      await this.playerData.markCorrectedWin(userId, matchId, {
        xp: result.lxp.granted,
        coins: result.rc.granted,
        rankXP: result.rxp?.total ?? 0,
      });
      const me = match.roster.find((r) => r.slot === other.slot);
      if (me) await this.history.zeroOpponent(matchId, me.player_id);
    });
    // After the rank and the won row: the boards and the Crew score read them.
    this.ladderBoards.clearSnapshots();
    if (match.ranked) {
      await part(CorrectionPart.CREW_SCORE, () =>
        this.crewScores.addMatchRankXp(userId),
      );
    }

    // "Corrected to a win and the missing rewards were added": so not for a
    // win, and only once all of it is in.
    if (from.outcome === 'win') return out;
    if (out.pending.length > 0) {
      out.pending.push(CorrectionPart.MESSAGE);
      return out;
    }
    await part(CorrectionPart.MESSAGE, async () => {
      await this.inbox.write({
        userId,
        type: InboxMessageType.MATCH_CORRECTED,
        sourceRef: `match:${matchId}`,
      });
      out.messageSent = true;
    });
    return out;
  }
}
