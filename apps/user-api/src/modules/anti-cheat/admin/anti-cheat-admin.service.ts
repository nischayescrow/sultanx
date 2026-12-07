import {
  ConflictException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Types } from 'mongoose';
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
import { matchGrantKey } from '@/modules/match-settle/match-settle.service';
import { SuspensionService } from '@/modules/support/suspension.service';
import type { SuspensionView } from '@/modules/support/types/support.types';
import { UserService } from '@/modules/user/user.service';
import { WalletService } from '@/modules/wallet/wallet.service';
import {
  LedgerAsset,
  WalletCurrency,
  WalletSource,
} from '@/modules/wallet/types/wallet.type';
import { classifyFlag, layerOfRule } from '../anti-cheat-layers';
import type { FlagLayerView } from '../anti-cheat-layers';
import {
  AntiCheatFlagRepository,
  type AntiCheatFlagRow,
} from '../repositories/anti-cheat-flag.repository';
import {
  AntiCheatFlagStatus,
  AntiCheatOutcome,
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

const COUNTS_TTL_MS = 60_000;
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
    /** RC the match paid (its ledger row), 0 when it paid none. */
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
};

/**
 * BF34a #12 (Ashish admin audit #12, Anti-Cheat › Enforcement 11–16): the
 * ADM-19a queue and the ADM-19b decisions. Never changes how flags are made
 * or how drift is scored. Decisions are server-side and idempotent: a flag is
 * decided once (conditional update), RC goes back only through RECLAIM ledger
 * rows with a per-step idempotency key, never by editing a balance.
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
    @Inject(forwardRef(() => WalletService))
    private readonly wallet: WalletService,
    @Inject(forwardRef(() => SuspensionService))
    private readonly suspensions: SuspensionService,
    @Inject(forwardRef(() => UserService))
    private readonly users: UserService,
    private readonly config: RemoteConfigService,
    private readonly audit: AdminAuditService,
    private readonly clock: ClockService,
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
    const grant = await this.wallet.findTransactionByIdempotencyKey(
      matchGrantKey(String(flag.matchId), String(flag.userId), LedgerAsset.RC),
    );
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
          rc_granted: grant?.amount ?? 0,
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
    return this.finish(flag, decided, reason, null);
  }

  /** Void the match (No EXP, RXP or RC): the match RC goes back too. */
  async void(
    flagId: string,
    staffId: string,
    reason: string,
  ): Promise<{ data: AntiCheatDecisionResult }> {
    const flag = await this.requireOpen(flagId);
    const decided = await this.voidOpen(flag, staffId, reason, {
      status: AntiCheatFlagStatus.VOIDED,
      outcome: AntiCheatOutcome.VOID,
    });
    const reclaim = await this.reclaimRc(decided);
    return this.finish(flag, decided, reason, reclaim);
  }

  /** Suspend (Anti-Cheat #13): void + suspension for `cheating` + Ban Appeal. */
  async suspend(
    flagId: string,
    staffId: string,
    dto: AntiCheatSuspendDto,
  ): Promise<{ data: AntiCheatDecisionResult }> {
    const flag = await this.requireOpen(flagId);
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
    const reclaim = await this.reclaimRc(decided);
    return this.finish(flag, decided, dto.reason, reclaim);
  }

  /**
   * Reclaim (Anti-Cheat #14): voids an open flag's match and takes its RC
   * back. On a voided or suspended flag it retries the RC the Captain had
   * already spent last time.
   */
  async reclaim(
    flagId: string,
    staffId: string,
    reason: string,
  ): Promise<{ data: AntiCheatDecisionResult }> {
    const flag = await this.requireFlag(flagId);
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
    const reclaim = await this.reclaimRc(decided);
    return this.finish(flag, decided, reason, reclaim);
  }

  // ------------------------------------------------------------ helpers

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
   * Takes back the RC this match paid, capped at the balance (RC never goes
   * below 0). Each step has its own idempotency key (`ac:<flag>:RC:<taken>`),
   * so a retry never debits twice. EXP / RXP / LXP are not reversed.
   */
  private async reclaimRc(
    flag: AntiCheatFlagRow,
  ): Promise<AntiCheatReclaimView | null> {
    const userId = String(flag.userId);
    const grant = await this.wallet.findTransactionByIdempotencyKey(
      matchGrantKey(String(flag.matchId), userId, LedgerAsset.RC),
    );
    const owed = grant?.amount ?? 0;
    if (owed <= 0) return null;
    let taken = flag.reclaim?.rcTaken ?? 0;
    const due = owed - taken;
    if (due > 0) {
      const { data } = await this.wallet.getBalances(userId);
      const amount = Math.min(due, Math.max(0, data.totalRc));
      if (amount > 0) {
        const res = await this.wallet.applyDebit({
          userId,
          currency: WalletCurrency.RC,
          amount,
          source: WalletSource.RECLAIM,
          referenceType: 'anti_cheat_flag',
          referenceId: String(flag._id),
          idempotencyKey: `ac:${String(flag._id)}:RC:${taken}`,
          meta: { matchId: String(flag.matchId), owed },
        });
        taken += res.amount;
      }
    }
    const at = this.clock.now();
    const reclaim = { rcOwed: owed, rcTaken: taken, at };
    await this.flags.setReclaim(flag._id, reclaim);
    flag.reclaim = reclaim;
    return this.reclaimView(reclaim);
  }

  private async finish(
    before: AntiCheatFlagRow,
    after: AntiCheatFlagRow,
    reason: string,
    reclaim: AntiCheatReclaimView | null,
  ): Promise<{ data: AntiCheatDecisionResult }> {
    this.counts$.clear();
    const change = {
      before: { status: before.status, outcome: before.outcome ?? null },
      after: {
        status: after.status,
        outcome: after.outcome ?? null,
        suspension_id: after.suspensionId ? String(after.suspensionId) : null,
        reclaim,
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
        after: { ...change.after, flag_id: String(before._id) },
      });
    }
    const cfg = await this.config.get('anti_cheat_layers');
    const [flag] = await this.views([after], cfg);
    return { data: { flag, reclaim } };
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
    const players = await this.playerRefs(rows.map((r) => String(r.userId)));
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
        created_at: r.createdAt ? r.createdAt.toISOString() : null,
      };
    });
  }

  private reclaimView(r: {
    rcOwed: number;
    rcTaken: number;
    at: Date;
  }): AntiCheatReclaimView {
    return {
      rc_owed: r.rcOwed,
      rc_taken: r.rcTaken,
      rc_short: Math.max(0, r.rcOwed - r.rcTaken),
      at: new Date(r.at).toISOString(),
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
