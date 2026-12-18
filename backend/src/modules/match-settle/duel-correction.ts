import { applyIndex } from '@/modules/config/prosperity.service';
import { toBp } from '@/modules/config/keys/prosperity.schema';
import { rankRefOf } from '@/modules/match/match-roster.service';
import type {
  CorrectionAmounts,
  ParticipantSettlement,
  RankStateView,
  RxpBlockView,
  RxpLineId,
} from '@/modules/match/types/match.types';
import {
  applyRankXpDelta,
  getLadderTier,
  RankProgressionEventType,
} from '@/modules/player-rank-state/rank-progression.engine';
import {
  ladderTotal,
  type LadderPlace,
} from '@/modules/player-rank-state/rank-reversal';
import { calculateDriftDuelRankXp } from '@/modules/rank-config/rank-xp.calculator';
import type { RankConfigConstants } from '@/modules/rank-config/types/rank-config.types';
import {
  RankedMode,
  RankMatchOutcome,
} from '@/modules/rank-config/types/rank-xp.types';
import {
  ExpLineId,
  type RewardRulesV2,
} from '@/modules/score-config/types/reward-rules.types';
import type { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import { matchRc, streakExp } from './match-exp.calculator';
import { boardRankXp, placeOf } from './match-reversal.service';
import { rxpLines } from './match-settle.service';

type ResultBody = ParticipantSettlement['result'];

export interface DuelWinInput {
  /** The other Captain's paid result. */
  settlement: ParticipantSettlement;
  /** Their slot, and the slot of the voided Captain. */
  slot: number;
  voidedSlot: number;
  /** Wins in a row before this match (Drift Duel MO-02). */
  streakBefore: number;
  rules: RewardRulesV2;
  rankConfig: RankConfigConstants;
  /** The voided Captain's rank at the match start. */
  opponentRank: PlayerRankNo;
}

export interface DuelWinPlan {
  result: ResultBody;
  streakAfter: number;
  add: CorrectionAmounts;
  /** RC missing before the Prosperity Index. */
  rcBase: number;
}

/** The lines of a paid match that do not depend on the opponent. */
const OWN_RXP_LINES: readonly RxpLineId[] = ['SINGLE_DRIFT', 'SPEED'];
const RXP_ORDER: readonly RxpLineId[] = [
  'BASE',
  'RANK_DIFF',
  'DP',
  'SINGLE_DRIFT',
  'SPEED',
  'STREAK',
];

/**
 * The other Captain's Drift Duel as a win against a score of 0 (Rank Algorithm
 * #29, BF73), and what that pays on top of what they were paid. Pure.
 *
 * - The lines the opponent had no part in (drift points, speed, first match of
 *   the day) stay as they were paid; the result, streak, rank and DP lines
 *   become those of the win.
 * - RC and LXP use the Prosperity Index and the boost the match was paid with.
 * - RXP is the ladder movement of the win less the movement the match had, so
 *   what the rank floor absorbed is not added a second time.
 * - A win stays a win: only its DP line can rise.
 *
 * Null when nothing is missing.
 */
export function duelWinAgainstZero(input: DuelWinInput): DuelWinPlan | null {
  const { settlement, streakBefore } = input;
  const old = settlement.result;
  const won = settlement.outcome === 'win';
  const streakAfter = won ? settlement.streakAfter : streakBefore + 1;

  const exp = won ? old.exp : winExp(old.exp, streakAfter, input.rules);
  const { rc, rcBase } = winRc(old.rc, old.exp.final, exp.final, input.rules);
  const lxpOf = (base: number) =>
    Math.floor((base * toBp(old.lxp.multiplier)) / 10_000);
  const addLxp = lxpOf(exp.final) - lxpOf(old.exp.final);
  const rxp = old.rxp ? winRxp(input, old.rxp, won, streakAfter) : null;

  const add: CorrectionAmounts = {
    exp: exp.final - old.exp.final,
    rc: rc.granted - old.rc.granted,
    lxp: addLxp,
    rxp: rxp?.add ?? 0,
    board: rxp?.board ?? 0,
  };
  if (won && Object.values(add).every((n) => n === 0)) return null;

  return {
    streakAfter,
    add,
    rcBase,
    result: {
      ...old,
      outcome: 'win',
      position: 1,
      exp,
      rc,
      lxp: {
        ...old.lxp,
        base: exp.final,
        granted: old.lxp.granted + addLxp,
      },
      rxp: rxp?.block ?? old.rxp,
      standings: old.standings.map((s) =>
        s.slot === input.slot
          ? { ...s, position: 1 }
          : s.slot === input.voidedSlot
            ? { ...s, drift_points: 0, position: 2 }
            : s,
      ),
    },
  };
}

/** MO-01 and MO-02 of the win; never less than the match paid. */
function winExp(
  old: ResultBody['exp'],
  streakAfter: number,
  rules: RewardRulesV2,
): ResultBody['exp'] {
  const lines = old.lines.map((line) => {
    if (line.id === (ExpLineId.MO_01 as string)) {
      return { ...line, input: 'win', exp: rules.mo01!.win };
    }
    if (line.id === (ExpLineId.MO_02 as string)) {
      return {
        ...line,
        input: streakAfter,
        exp: streakExp(rules.mo02_tiers, streakAfter),
      };
    }
    return line;
  });
  const final = lines.reduce((sum, l) => sum + l.exp, 0);
  return final > old.final ? { ...old, lines, base: final, final } : old;
}

function winRc(
  old: ResultBody['rc'],
  oldExp: number,
  newExp: number,
  rules: RewardRulesV2,
): { rc: ResultBody['rc']; rcBase: number } {
  const fromExpOf = (exp: number) =>
    matchRc(rules, exp, 'completed', 0).from_exp;
  const before = old.from_exp ?? fromExpOf(oldExp);
  const paidBefore =
    old.from_exp_paid ?? applyIndex(before, old.prosperity_index);
  const after = Math.max(before, fromExpOf(newExp));
  const add = Math.max(0, applyIndex(after, old.prosperity_index) - paidBefore);
  if (add === 0) return { rc: old, rcBase: 0 };
  return {
    rcBase: after - before,
    rc: {
      ...old,
      base: old.base + after - before,
      from_exp: after,
      from_exp_paid: paidBefore + add,
      granted: old.granted + add,
    },
  };
}

function winRxp(
  input: DuelWinInput,
  old: RxpBlockView,
  won: boolean,
  streakAfter: number,
): { block: RxpBlockView; add: number; board: number } | null {
  const { rankConfig, settlement, opponentRank } = input;
  const { stats } = settlement.result;
  const before = placeOf(old.before);
  const win = rxpLines(
    calculateDriftDuelRankXp(
      {
        mode: RankedMode.DRIFT_DUEL,
        outcome: RankMatchOutcome.WIN,
        playerRank: before.rank,
        opponentRank,
        playerDriftScore: stats.drift_points,
        opponentDriftScore: 0,
        highestSingleDriftScore: stats.best_single_drift,
        topSpeedKmh: stats.peak_drift_speed_dkmh / 10,
        duelWinStreakBeforeMatch: streakAfter - 1,
      },
      rankConfig,
    ),
  );
  const lines = RXP_ORDER.flatMap((id) => {
    const paid = won ? id !== 'DP' : OWN_RXP_LINES.includes(id);
    return (paid ? old.lines : win).filter((l) => l.id === id);
  });
  const total = lines.reduce((sum, l) => sum + l.rxp, 0);
  if (total <= old.total) return null;

  const { state, events } = applyRankXpDelta(
    {
      ...before,
      demotionShieldActive: false,
      duelWinStreak: 0,
      peakRankThisSeason: before.rank,
      lastRankedMatchAt: null,
    },
    total,
    rankConfig,
    { touchLastRankedMatchAt: false },
  );
  const at = (place: LadderPlace) => ladderTotal(place, rankConfig.ladder);
  const promoted = (type: RankProgressionEventType) =>
    events.some((e) => e.type === type);
  return {
    // From the same start, so what the two matches moved differs by this.
    add: Math.max(0, at(state) - at(placeOf(old.after))),
    board: Math.max(0, total - boardRankXp(old)),
    block: {
      lines,
      total,
      before: old.before,
      after: viewOf(state, rankConfig),
      promoted: promoted(RankProgressionEventType.FULL_RANK_PROMOTE)
        ? 'full_rank'
        : promoted(RankProgressionEventType.SUB_TIER_PROMOTE)
          ? 'sub_tier'
          : null,
    },
  };
}

/** A place on the ladder as the result shows it. */
function viewOf(
  place: LadderPlace,
  config: RankConfigConstants,
): RankStateView {
  const { rank, sub_tier } = rankRefOf(place.rank, place.subTier);
  return {
    rank,
    sub_tier,
    rank_xp: place.rankXp,
    need: getLadderTier(config, place.rank).xpPerSubTier,
  };
}
