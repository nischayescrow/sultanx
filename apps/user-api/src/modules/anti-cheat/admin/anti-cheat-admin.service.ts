import {
  ConflictException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { randomUUID } from 'node:crypto';
import { AdminAuditService } from '@/modules/admin-audit/admin-audit.service';
import { playerAuditTarget } from '@/modules/player-report/moderation-audit';
import { ClockService } from '@/modules/clock/clock.service';
import { RemoteConfigService } from '@/modules/config/config.service';
import {
  AC_LAYERS,
  AC_LAYER_NAMES,
  type AntiCheatLayersConfig,
} from '@/modules/config/keys/anti-cheat-layers.schema';
import { MatchRepository } from '@/modules/match/repositories/match.repository';
import type { MatchRow } from '@/modules/match/repositories/match.repository';
import { rankRefOf } from '@/modules/match/match-roster.service';
import { MatchCorrectionService } from '@/modules/match-settle/match-correction.service';
import { MatchReversalService } from '@/modules/match-settle/match-reversal.service';
import { RedisService } from '@/modules/redis/redis.service';
import { SuspensionService } from '@/modules/support/suspension.service';
import type { SuspensionView } from '@/modules/support/types/support.types';
import { UserService } from '@/modules/user/user.service';
import { classifyFlag, layerOfRule } from '../anti-cheat-layers';
import type { FlagLayerView } from '../anti-cheat-layers';
import {
  AntiCheatFlagRepository,
  type AntiCheatFlagRow,
} from '../repositories/anti-cheat-flag.repository';
import {
  AntiCheatFlagStatus,
  AntiCheatOutcome,
  type AntiCheatCorrection,
  type AntiCheatLadderPlace,
  type AntiCheatReclaim,
} from '../schemas/anti-cheat-flag.schema';
import type {
  AntiCheatCountsQueryDto,
  AntiCheatFlagQueryDto,
  AntiCheatSuspendDto,
} from './dto/anti-cheat-admin.dto';

export const FLAG_NOT_FOUND = 'FLAG_NOT_FOUND';
/** The flag is no longer open (another reviewer decided it first). */
export const FLAG_ALREADY_DECIDED = 'FLAG_ALREADY_DECIDED';
/**
 * A HOLD result was never paid and the server has no path that pays a held
 * match later, so No action on it is refused (question for Maulik).
 */
export const HELD_RELEASE_NEEDS_SETTLE = 'HELD_RELEASE_NEEDS_SETTLE';
/** The match is still settling: try again in a moment. */
export const SETTLEMENT_PENDING = 'SETTLEMENT_PENDING';
/** Reclaim needs an open, voided or suspended flag. */
export const FLAG_NOT_RECLAIMABLE = 'FLAG_NOT_RECLAIMABLE';
/**
 * BF69: the decision is saved, but a part of what the match paid could not be
 * taken back yet, or (BF73) the other Captain is not fully corrected. Reclaim
 * on the same flag finishes it.
 */
export const REVERSAL_INCOMPLETE = 'REVERSAL_INCOMPLETE';

const COUNTS_TTL_MS = 60_000;
/** BF73: one decision at a time per match (both Captains can be flagged). */
const MATCH_LOCK_MS = 60_000;
const EARLIER_FLAGS = 10;
const DEFAULT_DAYS = 7;
const DEFAULT_LIMIT = 25;

type PlayerRef = { player_id: string | null; username: string | null };

export type AntiCheatReclaimView = {
  rc_owed: number;
  rc_taken: number;
  /** RC the Captain had already spent (RC never goes below 0). */
  rc_short: number;
  at: string;
  // BF69: what else the match paid and what was taken back. Absent on a match
  // decided before BF69.
  lxp_owed?: number;
  lxp_taken?: number;
  /** RXP the match really added to the season ladder. */
  rxp_owed?: number;
  rxp_taken?: number;
  /** RXP given back: the voided match had cost RXP. */
  rxp_returned?: number;
  /** Match EXP; `exp_taken` = taken off the Crew EXP (0: no Crew, or another Crew now). */
  exp_owed?: number;
  exp_taken?: number;
  /** Captain Level before / after the LXP was taken back (null: no LXP taken). */
  level_before?: number | null;
  level_after?: number | null;
  /** The season of the match, and the place on its ladder before / after. */
  season_id?: number | null;
  rank_before?: LadderPlaceView | null;
  rank_after?: LadderPlaceView | null;
  /** Parts not taken back yet; Reclaim finishes them. Empty when all is done. */
  pending?: string[];
};

/**
 * BF73 (Rank Algorithm #29): the other Drift Duel Captain, corrected to a win
 * against 0 by this void. All amounts are what was added.
 */
export type AntiCheatCorrectionView = {
  player: PlayerRef;
  /** Their result before; null while their match is still settling. */
  result_before: 'win' | 'loss' | 'draw' | null;
  result_after: 'win';
  rc_added: number;
  lxp_added: number;
  /** Match EXP. */
  exp_added: number;
  rxp_added: number;
  level_before: number | null;
  level_after: number | null;
  season_id: number | null;
  rank_before: LadderPlaceView | null;
  rank_after: LadderPlaceView | null;
  /** NT-041 is in their Inbox (false for a match they had already won). */
  message_sent: boolean;
  at: string;
  /** Parts not done yet; Reclaim finishes them. Empty when all is done. */
  pending: string[];
};

type LadderPlaceView = {
  rank: string;
  sub_tier: number | null;
  rank_xp: number;
};

export type AntiCheatFlagView = FlagLayerView & {
  flag_id: string;
  match_id: string;
  /** ADM-19a "Where": the mode the match was played in. */
  mode: string;
  slot: number;
  player: PlayerRef;
  layer_name: string | null;
  level: string;
  reasons: string[];
  status: AntiCheatFlagStatus;
  auto_closed_reason: string | null;
  outcome: AntiCheatOutcome | null;
  decided_by: PlayerRef | null;
  decided_at: string | null;
  decision_reason: string | null;
  suspension_id: string | null;
  reclaim: AntiCheatReclaimView | null;
  /** BF73: null when no other Captain had to be corrected. */
  correction: AntiCheatCorrectionView | null;
  created_at: string | null;
};

export type AntiCheatFlagDetail = AntiCheatFlagView & {
  findings: {
    rule: string;
    layer: string | null;
    verdict: string;
    detail: string | null;
  }[];
  settlement: {
    state: string | null;
    paid: boolean;
    verdict: string | null;
    /** RC the match paid (its ledger rows), 0 when it paid none. */
    rc_granted: number;
  };
  earlier_flags: {
    flag_id: string;
    match_id: string;
    mode: string;
    layer: string | null;
    level: string;
    status: AntiCheatFlagStatus;
    outcome: AntiCheatOutcome | null;
    created_at: string | null;
  }[];
  /** The suspension a Suspend made, with its appeal (ADM-20). */
  suspension: SuspensionView | null;
};

export type AntiCheatCounts = {
  open: number;
  voided: number;
  suspended: number;
  released: number;
  /** Flags whose match the server voided on its own (VOID verdict). */
  auto_voided: number;
  period_days: number;
  since: string;
};

export type AntiCheatDecisionResult = {
  flag: AntiCheatFlagView;
  reclaim: AntiCheatReclaimView | null;
  correction: AntiCheatCorrectionView | null;
};

/**
 * BF34a #12 (Ashish admin audit #12, Anti-Cheat › Enforcement 11–16): the
 * ADM-19a queue and the ADM-19b decisions. Never changes how flags are made
 * or how drift is scored. Decisions are server-side and idempotent: a flag is
 * decided once (conditional update), and what the match paid goes back through
 * MatchReversalService (BF69), each part once. The other Captain of a Drift
 * Duel is corrected by MatchCorrectionService (BF73).
 */
@Injectable()
export class AntiCheatAdminService {
  private readonly counts$ = new Map<
    number,
    { at: number; data: AntiCheatCounts }
  >();

  constructor(
    private readonly flags: AntiCheatFlagRepository,
    private readonly matches: MatchRepository,
    private readonly reversal: MatchReversalService,
    private readonly correction: MatchCorrectionService,
    @Inject(forwardRef(() => SuspensionService))
    private readonly suspensions: SuspensionService,
    @Inject(forwardRef(() => UserService))
    private readonly users: UserService,
    private readonly config: RemoteConfigService,
    private readonly audit: AdminAuditService,
    private readonly clock: ClockService,
    private readonly redis: RedisService,
  ) {}

  // -------------------------------------------------------------- reads

  /** The `anti_cheat_layers` defaults, read-only ("Default (config)"). */
  async layers(): Promise<{
    data: {
      layer: string;
      name: string;
      default_action: string | null;
      confidence: string | null;
    }[];
  }> {
    const cfg = await this.config.get('anti_cheat_layers');
    return {
      data: AC_LAYERS.map((l) => ({
        layer: l,
        name: AC_LAYER_NAMES[l],
        default_action: cfg.layers[l].default_action,
        confidence: cfg.layers[l].confidence,
      })),
    };
  }

  async list(q: AntiCheatFlagQueryDto): Promise<{
    data: AntiCheatFlagView[];
    total: number;
    page: number;
    limit: number;
  }> {
    const page = q.page ?? 1;
    const limit = q.limit ?? DEFAULT_LIMIT;
    let userId: Types.ObjectId | undefined;
    if (q.player_id) {
      const user = /^\d{10}$/.test(q.player_id)
        ? await this.users.findPlayerByPlayerId(q.player_id, { _id: 1 })
        : null;
      if (!user?._id) return { data: [], total: 0, page, limit };
      userId = new Types.ObjectId(String(user._id));
    }
    const [{ rows, total }, cfg] = await Promise.all([
      this.flags.adminList(
        {
          status: q.status,
          level: q.level,
          userId,
          matchId: q.match_id ? new Types.ObjectId(q.match_id) : undefined,
        },
        limit,
        (page - 1) * limit,
      ),
      this.config.get('anti_cheat_layers'),
    ]);
    return { data: await this.views(rows, cfg), total, page, limit };
  }

  async detail(flagId: string): Promise<{ data: AntiCheatFlagDetail }> {
    const flag = await this.requireFlag(flagId);
    const cfg = await this.config.get('anti_cheat_layers');
    const [[view], match, earlier, suspension] = await Promise.all([
      this.views([flag], cfg),
      this.matches.findById(String(flag.matchId)),
      this.flags.recentOfUser(flag.userId, flag._id, EARLIER_FLAGS),
      flag.suspensionId ? this.suspensions.byId(flag.suspensionId) : null,
    ]);
    const settlement = this.participantOf(match, flag)?.settlement ?? null;
    const rcGranted = match
      ? await this.reversal.rcPaid(match, String(flag.userId))
      : 0;
    return {
      data: {
        ...view,
        findings: (flag.findings ?? []).map((f) => ({
          rule: f.rule,
          layer: layerOfRule(f.rule),
          verdict: f.verdict,
          detail: f.detail ?? null,
        })),
        settlement: {
          state: settlement?.state ?? null,
          paid: settlement?.paid ?? false,
          verdict: settlement?.verdict ?? null,
          rc_granted: rcGranted,
        },
        earlier_flags: earlier.map((r) => ({
          flag_id: String(r._id),
          match_id: String(r.matchId),
          mode: r.mode,
          layer: classifyFlag(r, cfg).layer,
          level: r.level,
          status: r.status,
          outcome: r.outcome ?? null,
          created_at: r.createdAt ? r.createdAt.toISOString() : null,
        })),
        suspension: suspension ? await this.suspensions.view(suspension) : null,
      },
    };
  }

  /**
   * ADM-19a tiles. Index-backed counts (status_1_decidedAt_-1,
   * status_1_level_1_createdAt_-1), kept 60 s per period.
   */
  async counts(q: AntiCheatCountsQueryDto): Promise<{ data: AntiCheatCounts }> {
    const days = q.days ?? DEFAULT_DAYS;
    const hit = this.counts$.get(days);
    const nowMs = this.clock.now().getTime();
    if (hit && nowMs - hit.at < COUNTS_TTL_MS) return { data: hit.data };
    const since = new Date(nowMs - days * 24 * 60 * 60 * 1000);
    const [open, voided, suspended, released, autoVoided] = await Promise.all([
      this.flags.countOpen(),
      this.flags.countDecidedSince(AntiCheatFlagStatus.VOIDED, since),
      this.flags.countDecidedSince(AntiCheatFlagStatus.SUSPENDED, since),
      this.flags.countDecidedSince(AntiCheatFlagStatus.RELEASED, since),
      this.flags.countAutoVoidedSince(since),
    ]);
    const data: AntiCheatCounts = {
      open,
      voided,
      suspended,
      released,
      auto_voided: autoVoided,
      period_days: days,
      since: since.toISOString(),
    };
    this.counts$.set(days, { at: nowMs, data });
    return { data };
  }

  // ---------------------------------------------------------- decisions

  /** No action (review only): the result stands. */
  async release(
    flagId: string,
    staffId: string,
    reason: string,
  ): Promise<{ data: AntiCheatDecisionResult }> {
    const flag = await this.requireOpen(flagId);
    const { settlement } = await this.settledParticipant(flag);
    if (settlement.state === 'held') {
      throw new ConflictException({
        code: HELD_RELEASE_NEEDS_SETTLE,
        message:
          'This result is on hold and was never paid; it can only be voided for now.',
      });
    }
    const decided = await this.decide(flag, staffId, reason, {
      status: AntiCheatFlagStatus.RELEASED,
      outcome: AntiCheatOutcome.RELEASE,
    });
    return this.finish(flag, decided, reason, null, null);
  }

  /** Void the match (No EXP, RXP or RC): what it already paid goes back (#12). */
  async void(
    flagId: string,
    staffId: string,
    reason: string,
  ): Promise<{ data: AntiCheatDecisionResult }> {
    const flag = await this.requireOpen(flagId);
    return this.oneAtATime(flag, async () => {
      const decided = await this.voidOpen(flag, staffId, reason, {
        status: AntiCheatFlagStatus.VOIDED,
        outcome: AntiCheatOutcome.VOID,
      });
      return this.settleVoid(flag, decided, reason);
    });
  }

  /** Suspend (Anti-Cheat #13): void + suspension for `cheating` + Ban Appeal. */
  async suspend(
    flagId: string,
    staffId: string,
    dto: AntiCheatSuspendDto,
  ): Promise<{ data: AntiCheatDecisionResult }> {
    const flag = await this.requireOpen(flagId);
    return this.oneAtATime(flag, () => this.suspendOpen(flag, staffId, dto));
  }

  private async suspendOpen(
    flag: AntiCheatFlagRow,
    staffId: string,
    dto: AntiCheatSuspendDto,
  ): Promise<{ data: AntiCheatDecisionResult }> {
    await this.settledParticipant(flag);
    const decided = await this.decide(flag, staffId, dto.reason, {
      status: AntiCheatFlagStatus.SUSPENDED,
      outcome: AntiCheatOutcome.SUSPEND,
    });
    // The suspension before the match: a refused suspension (already
    // suspended, staff, blocked) puts the flag back to open with nothing
    // changed. A failed void after it is retried by Reclaim.
    let suspensionId: Types.ObjectId;
    try {
      const row = await this.suspensions.suspendForFlags(
        String(flag.userId),
        staffId,
        {
          permanent: dto.permanent,
          duration_days: dto.duration_days,
          note: dto.note,
        },
        [flag._id],
      );
      suspensionId = row._id;
    } catch (error) {
      await this.flags.restore(flag);
      throw error;
    }
    await this.flags.linkSuspension(flag._id, suspensionId);
    decided.suspensionId = suspensionId;
    await this.ensureVoided(decided);
    return this.settleVoid(flag, decided, dto.reason);
  }

  /**
   * Reclaim (Anti-Cheat #14): voids an open flag's match and takes back what
   * it paid. On a voided or suspended flag it retries the RC the Captain had
   * already spent last time and finishes any part that failed.
   */
  async reclaim(
    flagId: string,
    staffId: string,
    reason: string,
  ): Promise<{ data: AntiCheatDecisionResult }> {
    const flag = await this.requireFlag(flagId);
    return this.oneAtATime(flag, () => this.reclaimFlag(flag, staffId, reason));
  }

  private async reclaimFlag(
    flag: AntiCheatFlagRow,
    staffId: string,
    reason: string,
  ): Promise<{ data: AntiCheatDecisionResult }> {
    let decided: AntiCheatFlagRow;
    if (flag.status === AntiCheatFlagStatus.OPEN) {
      decided = await this.voidOpen(flag, staffId, reason, {
        status: AntiCheatFlagStatus.VOIDED,
        outcome: AntiCheatOutcome.RECLAIM,
      });
    } else if (
      flag.status === AntiCheatFlagStatus.VOIDED ||
      flag.status === AntiCheatFlagStatus.SUSPENDED
    ) {
      decided = flag;
      await this.ensureVoided(flag);
    } else {
      throw new ConflictException({
        code: FLAG_NOT_RECLAIMABLE,
        message: 'Only an open, voided or suspended flag can be reclaimed.',
      });
    }
    return this.settleVoid(flag, decided, reason);
  }

  // ------------------------------------------------------------ helpers

  /**
   * BF73: both Captains of a Drift Duel can be flagged, and voiding one
   * corrects the other, so the two decisions never run at the same time.
   */
  private async oneAtATime<T>(
    flag: AntiCheatFlagRow,
    run: () => Promise<T>,
  ): Promise<T> {
    const key = `lock:anti-cheat:match:${String(flag.matchId)}`;
    const token = randomUUID();
    if (!(await this.redis.tryLock(key, token, MATCH_LOCK_MS))) {
      throw new ConflictException({
        code: SETTLEMENT_PENDING,
        message:
          'Another decision on this match is running. Try again in a moment.',
      });
    }
    try {
      return await run();
    } finally {
      await this.redis.unlock(key, token);
    }
  }

  /** What follows a void: take the match back, correct the other Captain. */
  private async settleVoid(
    flag: AntiCheatFlagRow,
    decided: AntiCheatFlagRow,
    reason: string,
  ): Promise<{ data: AntiCheatDecisionResult }> {
    const { reclaim, notified } = await this.takeBack(decided);
    const correction = await this.correctOther(decided);
    return this.finish(flag, decided, reason, reclaim, correction, notified);
  }

  /**
   * BF73 (Rank Algorithm #29): the other Captain of a Drift Duel who was
   * already paid becomes the winner against a score of 0. Null when nothing
   * had to be corrected.
   */
  private async correctOther(
    flag: AntiCheatFlagRow,
  ): Promise<AntiCheatCorrection | null> {
    const correction = await this.correction.correct({
      matchId: String(flag.matchId),
      voidedSlot: flag.slot,
    });
    if (!correction) {
      // Their own result was voided or held since: nothing is left to finish.
      const prior = flag.correction;
      if (prior?.pending.length) {
        flag.correction = prior.outcomeBefore
          ? { ...prior, pending: [] }
          : null;
        await this.flags.setCorrection(flag._id, flag.correction);
      }
      return null;
    }
    await this.flags.setCorrection(flag._id, correction);
    flag.correction = correction;
    return correction;
  }

  /** Decides an open flag and marks the participant's result voided. */
  private async voidOpen(
    flag: AntiCheatFlagRow,
    staffId: string,
    reason: string,
    to: { status: AntiCheatFlagStatus; outcome: AntiCheatOutcome },
  ): Promise<AntiCheatFlagRow> {
    const { match, ticketId, settlement } = await this.settledParticipant(flag);
    const decided = await this.decide(flag, staffId, reason, to);
    if (settlement.state !== 'voided') {
      try {
        await this.matches.setSettlementFields(match._id, ticketId, {
          state: 'voided',
        });
      } catch (error) {
        await this.flags.restore(flag);
        throw error;
      }
    }
    return decided;
  }

  /** Marks a decided flag's result voided (no-op when it already is). */
  private async ensureVoided(flag: AntiCheatFlagRow): Promise<void> {
    const { match, ticketId, settlement } = await this.settledParticipant(flag);
    if (settlement.state === 'voided') return;
    await this.matches.setSettlementFields(match._id, ticketId, {
      state: 'voided',
    });
  }

  private async decide(
    flag: AntiCheatFlagRow,
    staffId: string,
    reason: string,
    to: { status: AntiCheatFlagStatus; outcome: AntiCheatOutcome },
  ): Promise<AntiCheatFlagRow> {
    const decided = await this.flags.decide(
      flag._id,
      AntiCheatFlagStatus.OPEN,
      {
        ...to,
        decidedBy: new Types.ObjectId(staffId),
        decidedAt: this.clock.now(),
        decisionReason: reason.trim(),
      },
    );
    if (!decided) throw this.alreadyDecided();
    return decided;
  }

  /**
   * Takes back everything the match paid (BF69, Anti-Cheat #12): RC, LXP, RXP
   * and EXP, each never below 0; level, rank and boards follow. Each part
   * happens once, so a retry never takes twice and finishes what failed. Null
   * when the match was never paid. Rewards of a level-up or rank-up stay.
   * The Captain gets NT-040 unless they are suspended, for this flag or for
   * another one (Notifications Triggers: they see the Suspension Screen).
   */
  private async takeBack(
    flag: AntiCheatFlagRow,
  ): Promise<{ reclaim: AntiCheatReclaim | null; notified: boolean }> {
    const userId = String(flag.userId);
    const suspended =
      flag.status === AntiCheatFlagStatus.SUSPENDED ||
      (await this.suspensions.active(userId)) !== null;
    const reclaim = await this.reversal.reverse({
      matchId: String(flag.matchId),
      userId,
      slot: flag.slot,
      flagId: String(flag._id),
      prior: flag.reclaim ?? null,
      suspended,
    });
    if (!reclaim) return { reclaim: null, notified: false };
    await this.flags.setReclaim(flag._id, reclaim);
    flag.reclaim = reclaim;
    // SX-75: a paid match of a Captain who is not suspended gets NT-040.
    return { reclaim, notified: !suspended };
  }

  private async finish(
    before: AntiCheatFlagRow,
    after: AntiCheatFlagRow,
    reason: string,
    taken: AntiCheatReclaim | null,
    corrected: AntiCheatCorrection | null,
    /** SX-75: NT-040 "Match not counted" went to the Captain's Inbox. */
    notified = false,
  ): Promise<{ data: AntiCheatDecisionResult }> {
    this.counts$.clear();
    const reclaim = taken ? this.reclaimView(taken) : null;
    const correction = corrected
      ? this.correctionView(
          corrected,
          await this.playerRefs([String(corrected.userId)]),
        )
      : null;
    const change = {
      before: { status: before.status, outcome: before.outcome ?? null },
      after: {
        status: after.status,
        outcome: after.outcome ?? null,
        suspension_id: after.suspensionId ? String(after.suspensionId) : null,
        reclaim,
        ...(correction ? { correction } : {}),
        // §117: Captain's history shows the match ID (and reclaim amount).
        match_id: String(before.matchId),
      },
      reason: reason.trim(),
    };
    await this.audit.record({
      target: `anti_cheat_flag:${String(before._id)}`,
      ...change,
    });
    // Row 43 (Ashish FINAL): the decision is also filed under the Captain,
    // so ADM-39 "Captain's history" finds it (its own row, same change).
    const playerId = await this.users.getPlayerIdByUserId(
      String(before.userId),
    );
    if (playerId) {
      await this.audit.record({
        target: playerAuditTarget(playerId),
        ...change,
        after: {
          ...change.after,
          flag_id: String(before._id),
          // SX-75: the Captain's history says the Captain was told (NT-040).
          ...(notified ? { inbox_notice: 'NT-040' } : {}),
        },
      });
    }
    // BF73: the corrected Captain's history shows it too, so support can see
    // why their result and balance changed.
    if (correction?.player.player_id) {
      await this.audit.record({
        target: playerAuditTarget(correction.player.player_id),
        before: { result: correction.result_before },
        after: {
          result: correction.result_after,
          correction,
          match_id: String(before.matchId),
        },
        reason: reason.trim(),
      });
    }
    if (reclaim?.pending?.length || correction?.pending.length) {
      throw new ServiceUnavailableException({
        code: REVERSAL_INCOMPLETE,
        message:
          "The decision is saved, but not everything this match paid was taken back, or the other Captain's result was not fully corrected yet. Use Reclaim on this flag to finish it.",
      });
    }
    const cfg = await this.config.get('anti_cheat_layers');
    const [flag] = await this.views([after], cfg);
    return { data: { flag, reclaim, correction } };
  }

  private async settledParticipant(flag: AntiCheatFlagRow) {
    const match = await this.matches.findById(String(flag.matchId));
    const p = this.participantOf(match, flag);
    const settlement = p?.settlement ?? null;
    if (!match || !p || !settlement || settlement.state === 'settling') {
      throw new ConflictException({
        code: SETTLEMENT_PENDING,
        message: 'This match is still settling. Try again in a moment.',
      });
    }
    return { match, ticketId: p.ticketId, settlement };
  }

  private participantOf(match: MatchRow | null, flag: AntiCheatFlagRow) {
    return (
      match?.participants.find(
        (x) => x.slot === flag.slot && String(x.userId) === String(flag.userId),
      ) ?? null
    );
  }

  private async views(
    rows: AntiCheatFlagRow[],
    cfg: AntiCheatLayersConfig,
  ): Promise<AntiCheatFlagView[]> {
    const players = await this.playerRefs(
      rows.flatMap((r) => [
        String(r.userId),
        ...(r.correction ? [String(r.correction.userId)] : []),
      ]),
    );
    const staffIds = [
      ...new Set(
        rows.flatMap((r) => (r.decidedBy ? [String(r.decidedBy)] : [])),
      ),
    ];
    const staff =
      staffIds.length > 0
        ? await this.users.findStaffNames(staffIds)
        : new Map<string, string>();
    return rows.map((r) => {
      const layer = classifyFlag(r, cfg);
      const by = r.decidedBy ? String(r.decidedBy) : null;
      return {
        flag_id: String(r._id),
        match_id: String(r.matchId),
        mode: r.mode,
        slot: r.slot,
        player: players.get(String(r.userId)) ?? {
          player_id: null,
          username: null,
        },
        ...layer,
        layer_name: layer.layer ? AC_LAYER_NAMES[layer.layer] : null,
        level: r.level,
        reasons: r.reasons ?? [],
        status: r.status,
        auto_closed_reason: r.autoClosedReason ?? null,
        outcome: r.outcome ?? null,
        decided_by: by
          ? { player_id: null, username: staff.get(by) ?? null }
          : null,
        decided_at: r.decidedAt ? r.decidedAt.toISOString() : null,
        decision_reason: r.decisionReason ?? null,
        suspension_id: r.suspensionId ? String(r.suspensionId) : null,
        reclaim: r.reclaim ? this.reclaimView(r.reclaim) : null,
        correction: r.correction
          ? this.correctionView(r.correction, players)
          : null,
        created_at: r.createdAt ? r.createdAt.toISOString() : null,
      };
    });
  }

  private placeView(p?: AntiCheatLadderPlace | null): LadderPlaceView | null {
    return p ? { ...rankRefOf(p.rank, p.subTier), rank_xp: p.rankXp } : null;
  }

  private correctionView(
    c: AntiCheatCorrection,
    players: Map<string, PlayerRef>,
  ): AntiCheatCorrectionView {
    return {
      player: players.get(String(c.userId)) ?? {
        player_id: null,
        username: null,
      },
      result_before: c.outcomeBefore,
      result_after: 'win',
      rc_added: c.rcAdded,
      lxp_added: c.lxpAdded,
      exp_added: c.expAdded,
      rxp_added: c.rxpAdded,
      level_before: c.levelBefore ?? null,
      level_after: c.levelAfter ?? null,
      season_id: c.seasonId ?? null,
      rank_before: this.placeView(c.rankBefore),
      rank_after: this.placeView(c.rankAfter),
      message_sent: c.messageSent,
      at: new Date(c.at).toISOString(),
      pending: c.pending,
    };
  }

  private reclaimView(r: AntiCheatReclaim): AntiCheatReclaimView {
    return {
      rc_owed: r.rcOwed,
      rc_taken: r.rcTaken,
      rc_short: Math.max(0, r.rcOwed - r.rcTaken),
      at: new Date(r.at).toISOString(),
      ...(r.lxpOwed === undefined
        ? {}
        : {
            lxp_owed: r.lxpOwed,
            lxp_taken: r.lxpTaken ?? 0,
            rxp_owed: r.rxpOwed ?? 0,
            rxp_taken: r.rxpTaken ?? 0,
            rxp_returned: r.rxpReturned ?? 0,
            exp_owed: r.expOwed ?? 0,
            exp_taken: r.expTaken ?? 0,
            level_before: r.levelBefore ?? null,
            level_after: r.levelAfter ?? null,
            season_id: r.seasonId ?? null,
            rank_before: this.placeView(r.rankBefore),
            rank_after: this.placeView(r.rankAfter),
            pending: r.pending ?? [],
          }),
    };
  }

  private async playerRefs(userIds: string[]): Promise<Map<string, PlayerRef>> {
    const unique = [...new Set(userIds)];
    const map = new Map<string, PlayerRef>();
    if (unique.length === 0) return map;
    const cards = await this.users.getProfilesByMongoUserId(unique);
    for (const [id, card] of cards) {
      map.set(id, { player_id: card.id, username: card.first_name ?? null });
    }
    return map;
  }

  private async requireFlag(flagId: string): Promise<AntiCheatFlagRow> {
    const row = Types.ObjectId.isValid(flagId)
      ? await this.flags.findById(new Types.ObjectId(flagId))
      : null;
    if (!row) {
      throw new NotFoundException({
        code: FLAG_NOT_FOUND,
        message: 'No flag found.',
      });
    }
    return row;
  }

  private async requireOpen(flagId: string): Promise<AntiCheatFlagRow> {
    const row = await this.requireFlag(flagId);
    if (row.status !== AntiCheatFlagStatus.OPEN) throw this.alreadyDecided();
    return row;
  }

  private alreadyDecided(): ConflictException {
    return new ConflictException({
      code: FLAG_ALREADY_DECIDED,
      message: 'This flag was already decided.',
    });
  }
}
