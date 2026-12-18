import {
  BadRequestException,
  ConflictException,
  forwardRef,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { AdminAuditService } from '@/modules/admin-audit/admin-audit.service';
import { auditPlayerDecision } from '../player-report/moderation-audit';
import { createHash, randomBytes } from 'node:crypto';
import { Types } from 'mongoose';
import { MongoEntity } from '@/types/common.type';
import { ClockService } from '../clock/clock.service';
import { RedisService } from '../redis/redis.service';
import { UserService } from '../user/user.service';
import {
  isStaffRole,
  UserAccStatus,
  UserLiveStatus,
} from '../user/schemas/user.schema';
import { AuthService } from '../auth/auth.service';
import { PlayerReportService } from '../player-report/player-report.service';
import { ReportReason } from '../player-report/schemas/player-report.schema';
import { DeleteAccReqService } from '../delete-acc-req/delete-acc-req.service';
import { DeleteAccReqStatus } from '../delete-acc-req/schema/delete-acc-req.schema';
import { Suspension } from './schemas/suspension.schema';
import { SupportTicket } from './schemas/support-ticket.schema';
import { SuspensionRepository } from './repositories/suspension.repository';
import {
  SupportRepository,
  isDuplicateKey,
} from './repositories/support.repository';
import { BanPlayerDto, SuspendCaseDto } from './dto/support.dto';
import {
  AppealDecision,
  NO_CASE_BAN_REASON,
  StaffPlayerRef,
  SupportLineState,
  SupportStatusLine,
  SuspendedSupportStatus,
  SuspensionStatus,
  SuspensionView,
  TicketAuthor,
  TicketStatus,
} from './types/support.types';

export const ACCOUNT_SUSPENDED = 'ACCOUNT_SUSPENDED';
export const ALREADY_SUSPENDED = 'ALREADY_SUSPENDED';
/** The reported account is already blocked (admin ban, deletion) or staff. */
export const ACCOUNT_NOT_ACTIVE = 'ACCOUNT_NOT_ACTIVE';
export const SUPPORT_TOKEN_INVALID = 'SUPPORT_TOKEN_INVALID';
/** NEW-11: a timed suspension ends on its date or by Reverse on appeal. */
export const SUSPENSION_TIMED = 'SUSPENSION_TIMED';
/** NEW-11: Unblock on an account that is not blocked. */
export const NOT_BLOCKED = 'NOT_BLOCKED';
/** Header the APP-12 routes read the support token from. */
export const SUPPORT_TOKEN_HEADER = 'x-support-token';
/** How long the APP-12 support token from a refused sign-in lasts. */
export const SUPPORT_TOKEN_TTL_S = 60 * 60;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The extra fields a refused sign-in carries for APP-12. */
export type SuspendedSignIn = {
  code: typeof ACCOUNT_SUSPENDED;
  suspension: SuspensionView;
  support_token: string;
  /** Rules 18–19: the APP-12 status lines and whether Report a problem is open. */
  support_status: SuspendedSupportStatus;
};

function tokenKey(token: string): string {
  return `support_token:${createHash('sha256').update(token).digest('hex')}`;
}

/**
 * Rule 19: one APP-12 status line. A decision wins (Upheld / Reversed), then
 * the latest Support reply (Reply + text), then the ticket state (Sent / In
 * review).
 */
export function statusLine(t: MongoEntity<SupportTicket>): SupportStatusLine {
  const reply =
    [...(t.messages ?? [])]
      .reverse()
      .find((m) => m.from === TicketAuthor.SUPPORT) ?? null;
  const state =
    t.decision === AppealDecision.UPHOLD
      ? SupportLineState.UPHELD
      : t.decision === AppealDecision.REVERSE
        ? SupportLineState.REVERSED
        : reply
          ? SupportLineState.REPLY
          : t.status === TicketStatus.IN_REVIEW
            ? SupportLineState.IN_REVIEW
            : SupportLineState.SENT;
  return {
    ticket_no: t.ticketNo,
    state,
    reply: reply?.text ?? null,
    at: (reply?.at ?? t.createdAt ?? new Date(0)).toISOString(),
  };
}

/**
 * Account suspensions (ADM-18b Suspend; Customer Support rules 11–15).
 * Suspending blocks the account, ends its session and closes the case. A
 * refused sign-in gets the APP-12 data plus a short-lived support token, the
 * only way a suspended Captain can appeal (SET-17) or report (SET-18c).
 * Temporary suspensions end on their own (sign-in and a sweep).
 */
@Injectable()
export class SuspensionService {
  private readonly logger = new Logger(SuspensionService.name);

  constructor(
    private readonly repo: SuspensionRepository,
    private readonly tickets: SupportRepository,
    @Inject(forwardRef(() => UserService))
    private readonly users: UserService,
    @Inject(forwardRef(() => AuthService))
    private readonly auth: AuthService,
    @Inject(forwardRef(() => PlayerReportService))
    private readonly reports: PlayerReportService,
    @Inject(forwardRef(() => DeleteAccReqService))
    private readonly deletes: DeleteAccReqService,
    private readonly redis: RedisService,
    private readonly clock: ClockService,
    @Optional() private readonly audit?: AdminAuditService,
  ) {}

  /** ADM-18b Suspend: closes the open case and suspends the reported account. */
  async suspendFromCase(
    caseId: string,
    staffId: string,
    dto: SuspendCaseDto,
  ): Promise<{ data: SuspensionView }> {
    const { reportedId, reason } = await this.reports.openCase(caseId);
    if (await this.repo.active(reportedId)) throw this.alreadySuspended();
    // Only an active player account: lifting the suspension later sets it
    // ACTIVE, which must never undo an admin ban or a deletion.
    const account = await this.users.findBlockState(reportedId);
    if (
      !account ||
      account.accStatus !== UserAccStatus.ACTIVE ||
      account.bannedAt ||
      isStaffRole(account.role)
    ) {
      throw new BadRequestException({
        code: ACCOUNT_NOT_ACTIVE,
        message: 'This account is already blocked.',
      });
    }

    const note = dto.note?.trim() || null;
    const now = this.clock.now();
    const days = dto.permanent ? null : (dto.duration_days ?? null);
    let row: MongoEntity<Suspension>;
    try {
      row = await this.repo.create({
        caseNo: `SX-BAN-${await this.tickets.nextNumber('appeal')}`,
        userId: reportedId,
        reason,
        caseId,
        startsAt: now,
        endsAt: days === null ? null : new Date(now.getTime() + days * DAY_MS),
        durationDays: days,
        createdBy: staffId,
        note,
      });
    } catch (error) {
      if (isDuplicateKey(error)) throw this.alreadySuspended();
      throw error;
    }

    // The suspension row first (its unique index settles two staff at once),
    // then the account, then the case; a failed step undoes the earlier ones
    // so no case is closed without a suspension and no suspension is left on
    // an active account.
    let blocked = false;
    try {
      await this.users.updateById(reportedId, {
        accStatus: UserAccStatus.BLOCKED,
        liveStatus: UserLiveStatus.OFFLINE,
      });
      blocked = true;
      await this.reports.closeAsSuspended(caseId, staffId, note);
    } catch (error) {
      await this.undoSuspend(row, blocked);
      throw error;
    }
    try {
      await this.auth.revokeSession(reportedId);
    } catch (error) {
      this.logger.warn(`suspend revokeSession ${reportedId}: ${String(error)}`);
    }
    // Row 33: the decision is filed under the Captain (ADM-39 "Other decisions").
    // SX-73: the account is blocked by now, so read the Player ID with the
    // lookup that includes blocked accounts (findLeanById finds active ones
    // only, which left the row without a target and out of the history).
    if (this.audit) {
      await auditPlayerDecision(
        this.audit,
        await this.users.getPlayerIdByUserId(reportedId),
      );
    }
    return { data: await this.view(row) };
  }

  /**
   * BF34a #12 ADM-19b Suspend (Anti-Cheat #13): suspends the flagged Captain
   * for `cheating`, storing the flag ids (flag ↔ appeal link). Same account
   * checks and rollback as `suspendFromCase`; there is no report case.
   */
  async suspendForFlags(
    userId: string,
    staffId: string,
    dto: { permanent?: boolean; duration_days?: number; note?: string },
    flagIds: Types.ObjectId[],
  ): Promise<MongoEntity<Suspension>> {
    if (await this.repo.active(userId)) throw this.alreadySuspended();
    const account = await this.users.findBlockState(userId);
    if (
      !account ||
      account.accStatus !== UserAccStatus.ACTIVE ||
      account.bannedAt ||
      isStaffRole(account.role)
    ) {
      throw new BadRequestException({
        code: ACCOUNT_NOT_ACTIVE,
        message: 'This account is already blocked.',
      });
    }
    const now = this.clock.now();
    const days = dto.permanent ? null : (dto.duration_days ?? null);
    let row: MongoEntity<Suspension>;
    try {
      row = await this.repo.create({
        caseNo: `SX-BAN-${await this.tickets.nextNumber('appeal')}`,
        userId,
        reason: ReportReason.CHEATING,
        caseId: null,
        startsAt: now,
        endsAt: days === null ? null : new Date(now.getTime() + days * DAY_MS),
        durationDays: days,
        createdBy: staffId,
        note: dto.note?.trim() || null,
        flagIds,
      });
    } catch (error) {
      if (isDuplicateKey(error)) throw this.alreadySuspended();
      throw error;
    }
    try {
      await this.users.updateById(userId, {
        accStatus: UserAccStatus.BLOCKED,
        liveStatus: UserLiveStatus.OFFLINE,
      });
    } catch (error) {
      await this.undoSuspend(row, false);
      throw error;
    }
    try {
      await this.auth.revokeSession(userId);
    } catch (error) {
      this.logger.warn(
        `flag suspend revokeSession ${userId}: ${String(error)}`,
      );
    }
    return row;
  }

  /**
   * Users → Block (Customer Support rule 17): a ban is a suspension case with
   * no end date and a reason category, so a banned Captain always gets APP-12
   * with Appeal and Report a problem. It also gives an older block without a
   * case its case. Refused while another suspension is active (one at a time)
   * or the account is being deleted.
   */
  async banPlayer(
    playerId: string,
    staffId: string,
    dto: BanPlayerDto,
  ): Promise<{ data: SuspensionView }> {
    const player = await this.playerOrThrow(playerId);
    const userId = String(player._id);
    if (await this.repo.active(userId)) throw this.alreadySuspended();
    const del = await this.deletes.findOpenByUserId(userId);
    if (del?.status === DeleteAccReqStatus.DELETING) {
      throw new BadRequestException({
        code: ACCOUNT_NOT_ACTIVE,
        message: 'This account is being deleted.',
      });
    }

    let row: MongoEntity<Suspension>;
    try {
      row = await this.repo.create({
        caseNo: `SX-BAN-${await this.tickets.nextNumber('appeal')}`,
        userId,
        reason: dto.reason,
        caseId: null,
        startsAt: this.clock.now(),
        endsAt: null,
        durationDays: null,
        createdBy: staffId,
        note: dto.note?.trim() || null,
      });
    } catch (error) {
      if (isDuplicateKey(error)) throw this.alreadySuspended();
      throw error;
    }

    // The case first (its unique index settles two staff at once), then the
    // account; a failed account write removes the case again.
    try {
      if (!(await this.users.blockForSuspension(userId))) {
        throw new NotFoundException({
          code: 'PLAYER_NOT_FOUND',
          message: 'No player found.',
        });
      }
    } catch (error) {
      await this.undoSuspend(row, false);
      throw error;
    }
    try {
      await this.auth.revokeSession(userId);
    } catch (error) {
      this.logger.warn(`ban revokeSession ${userId}: ${String(error)}`);
    }
    await auditPlayerDecision(this.audit, playerId);
    return { data: await this.view(row) };
  }

  /**
   * BF34a NEW-11 · ADM-17b Unblock (Nischay 2026-11-30 #2; reply #16): lifts a
   * ban, that is a suspension with no end date (rule 17) or a legacy admin
   * block (`bannedAt`, no case yet). The suspension closes as Reversed, the
   * legacy marker is cleared, and the account turns active through
   * `UserService.updateById` (profile cache write-through, leaderboard
   * eligibility). A timed suspension is refused: it ends on its date or by
   * Reverse on the Captain's appeal (rule 14). The staff id and the required
   * reason go to the audit row (`@AdminOnly`).
   */
  async unblockPlayer(playerId: string): Promise<{
    data: {
      player_id: string;
      account_status: 'active' | 'blocked';
      suspension: SuspensionView | null;
      legacy_ban_cleared: boolean;
    };
  }> {
    const player = await this.playerOrThrow(playerId);
    const userId = String(player._id);
    const [row, account] = await Promise.all([
      this.repo.active(userId),
      this.users.findBlockState(userId),
    ]);
    if (row?.endsAt) {
      throw new ConflictException({
        code: SUSPENSION_TIMED,
        message: `This suspension ends on ${row.endsAt.toISOString().slice(0, 16).replace('T', ' ')} UTC (${row.caseNo}). It ends early only by Reverse on the Captain's appeal.`,
      });
    }
    if (!row && account?.accStatus !== UserAccStatus.BLOCKED) {
      throw new ConflictException({
        code: NOT_BLOCKED,
        message: 'This Captain is not blocked.',
      });
    }
    const del = await this.deletes.findOpenByUserId(userId);
    if (del?.status === DeleteAccReqStatus.DELETING) {
      throw new BadRequestException({
        code: ACCOUNT_NOT_ACTIVE,
        message: 'This account is being deleted.',
      });
    }

    const legacy = await this.users.clearLegacyBan(userId);
    let active: boolean;
    if (row) {
      active = await this.lift(row, SuspensionStatus.REVERSED);
    } else {
      await this.users.updateById(userId, { accStatus: UserAccStatus.ACTIVE });
      active = true;
    }
    const after = row ? await this.repo.findById(row._id) : null;
    await auditPlayerDecision(this.audit, playerId);
    return {
      data: {
        player_id: playerId,
        account_status: active ? 'active' : 'blocked',
        suspension: after ? await this.view(after) : null,
        legacy_ban_cleared: legacy,
      },
    };
  }

  /**
   * Rules 18–19: the APP-12 status lines (the appeal, the latest SET-18c
   * ticket on this suspension) and whether a new ticket may be sent (none
   * open).
   */
  async supportStatus(
    row: MongoEntity<Suspension>,
  ): Promise<SuspendedSupportStatus> {
    const [appeal, ticket] = await Promise.all([
      row.appealTicketId ? this.tickets.findAppealOf(row._id) : null,
      this.tickets.latestSuspendedReport(row._id),
    ]);
    return {
      appeal: appeal ? statusLine(appeal) : null,
      ticket: ticket ? statusLine(ticket) : null,
      can_report: !ticket || ticket.status === TicketStatus.RESOLVED,
    };
  }

  /**
   * Sign-in on a non-active account: 'lifted' when a temporary suspension
   * just ran out (sign-in goes on), the APP-12 payload while suspended (a ban
   * with no case gets its case first, rule 17), or null when the account is
   * blocked for another reason (deletion, staff).
   */
  async signInRefusal(
    userId: string,
  ): Promise<'lifted' | SuspendedSignIn | null> {
    const row =
      (await this.repo.active(userId)) ?? (await this.caseForBan(userId));
    if (!row) return null;
    if (row.endsAt && row.endsAt.getTime() <= this.clock.now().getTime()) {
      return (await this.lift(row, SuspensionStatus.ENDED)) ? 'lifted' : null;
    }
    const [suspension, supportStatus, token] = await Promise.all([
      this.view(row),
      this.supportStatus(row),
      this.issueToken(userId),
    ]);
    return {
      code: ACCOUNT_SUSPENDED,
      suspension,
      support_token: token,
      support_status: supportStatus,
    };
  }

  /**
   * Customer Support rule 17 (2026-11-18): a blocked Captain with no active
   * case (an older admin block, or any path that skipped the reason) is
   * banned for good for "Terms of Service violation". Gives the ban its case
   * (category `other`, no end date, made by the server) so APP-12 has the one
   * Appeal, Report a problem and the status line, and clears the old ban
   * marker as Users → Block does, so a Reverse reinstates (rule 20). The
   * m13NoCaseBans migration does the same for the bans it finds. Null for
   * staff and an account being deleted (plain refusal), and when the account
   * write fails (the next sign-in tries again).
   */
  private async caseForBan(
    userId: string,
  ): Promise<MongoEntity<Suspension> | null> {
    const account = await this.users.findBlockState(userId);
    if (
      !account ||
      account.accStatus !== UserAccStatus.BLOCKED ||
      isStaffRole(account.role)
    ) {
      return null;
    }
    const del = await this.deletes.findOpenByUserId(userId);
    if (del?.status === DeleteAccReqStatus.DELETING) return null;

    let row: MongoEntity<Suspension>;
    try {
      row = await this.repo.create({
        caseNo: `SX-BAN-${await this.tickets.nextNumber('appeal')}`,
        userId,
        reason: NO_CASE_BAN_REASON,
        caseId: null,
        startsAt: account.bannedAt ?? this.clock.now(),
        endsAt: null,
        durationDays: null,
        createdBy: null,
        note: null,
      });
    } catch (error) {
      // Another sign-in (or the migration) gave it its case first.
      if (isDuplicateKey(error)) return this.repo.active(userId);
      throw error;
    }
    try {
      await this.users.blockForSuspension(userId);
    } catch (error) {
      this.logger.error(`no-case ban ${userId}: ${String(error)}`);
      await this.undoSuspend(row, false);
      return null;
    }
    return row;
  }

  /** The suspended account behind an APP-12 support token. */
  async fromToken(
    token: string | undefined,
  ): Promise<{ userId: string; suspension: MongoEntity<Suspension> }> {
    const raw = token ? await this.redis.get(tokenKey(token)) : null;
    const userId = raw ? (JSON.parse(raw) as string) : null;
    const row = userId ? await this.repo.active(userId) : null;
    if (!userId || !row) {
      throw new UnauthorizedException({
        code: SUPPORT_TOKEN_INVALID,
        message: 'Sign in again to contact support.',
      });
    }
    return { userId, suspension: row };
  }

  /**
   * Ends a suspension; true when the account is active again. The account
   * stays blocked when something else blocks it too: an admin ban
   * (`bannedAt`), a staff account, or a deletion under way. The account is
   * written before the suspension is closed, so a failed write leaves the
   * suspension active for the next sweep or sign-in to retry.
   */
  async lift(
    row: MongoEntity<Suspension>,
    status: SuspensionStatus.ENDED | SuspensionStatus.REVERSED,
  ): Promise<boolean> {
    const userId = String(row.userId);
    const current = await this.repo.findById(row._id);
    if (current?.status !== SuspensionStatus.ACTIVE) return false;
    const reactivate = !(await this.blockedOtherwise(userId));
    if (reactivate) {
      await this.users.updateById(userId, { accStatus: UserAccStatus.ACTIVE });
    }
    const closed = await this.repo.close(row._id, status, this.clock.now());
    return !!closed && reactivate;
  }

  /** Blocked for a reason other than this suspension (ban, staff, deletion). */
  private async blockedOtherwise(userId: string): Promise<boolean> {
    const account = await this.users.findBlockState(userId);
    if (!account) return true;
    if (account.bannedAt || isStaffRole(account.role)) return true;
    const del = await this.deletes.findOpenByUserId(userId);
    return del?.status === DeleteAccReqStatus.DELETING;
  }

  /** Rolls back a suspend that could not finish. */
  private async undoSuspend(
    row: MongoEntity<Suspension>,
    blocked: boolean,
  ): Promise<void> {
    try {
      await this.repo.deleteById(row._id);
      if (blocked) {
        await this.users.updateById(String(row.userId), {
          accStatus: UserAccStatus.ACTIVE,
        });
      }
    } catch (error) {
      this.logger.error(
        `suspend undo failed suspension=${String(row._id)}: ${String(error)}`,
      );
    }
  }

  /** Sweep: temporary suspensions past their end. */
  async liftDue(limit = 100): Promise<number> {
    const due = await this.repo.due(this.clock.now(), limit);
    let lifted = 0;
    for (const row of due) {
      try {
        if (await this.lift(row, SuspensionStatus.ENDED)) lifted += 1;
      } catch (error) {
        this.logger.error(`lift ${String(row._id)}: ${String(error)}`);
      }
    }
    return lifted;
  }

  /** Rule 15: links the one appeal; false when it was already used. */
  async claimAppeal(
    id: Types.ObjectId,
    ticketId: Types.ObjectId,
  ): Promise<boolean> {
    return this.repo.claimAppeal(id, ticketId);
  }

  async active(userId: string): Promise<MongoEntity<Suspension> | null> {
    return this.repo.active(userId);
  }

  async byId(id: Types.ObjectId): Promise<MongoEntity<Suspension> | null> {
    return this.repo.findById(id);
  }

  /** ADM-17b Moderation: a Captain's suspensions, newest first. */
  async historyOfPlayer(playerId: string): Promise<{
    data: { player: StaffPlayerRef; suspensions: SuspensionView[] };
  }> {
    const user = await this.playerOrThrow(playerId);
    const rows = await this.repo.history(String(user._id), 50);
    return {
      data: {
        player: {
          player_id: playerId,
          username: (user as { firstName?: string }).firstName ?? null,
        },
        suspensions: await Promise.all(rows.map((r) => this.view(r))),
      },
    };
  }

  async view(row: MongoEntity<Suspension>): Promise<SuspensionView> {
    const appeal = row.appealTicketId
      ? await this.tickets.findAppealOf(row._id)
      : null;
    return {
      suspension_id: String(row._id),
      reason: row.reason,
      case_no: row.caseNo,
      status: row.status,
      starts_at: row.startsAt.toISOString(),
      ends_at: row.endsAt ? row.endsAt.toISOString() : null,
      duration_days: row.durationDays ?? null,
      can_appeal: row.status === SuspensionStatus.ACTIVE && !row.appealTicketId,
      appeal: appeal
        ? { ticket_no: appeal.ticketNo, status: appeal.status }
        : null,
    };
  }

  /** A player (any status, staff never) by their 10-digit public id. */
  private async playerOrThrow(playerId: string) {
    const user = !/^\d{10}$/.test(playerId)
      ? null
      : await this.users.findPlayerByPlayerId(playerId, {
          _id: 1,
          firstName: 1,
        });
    if (!user?._id) {
      throw new NotFoundException({
        code: 'PLAYER_NOT_FOUND',
        message: 'No player found.',
      });
    }
    return user;
  }

  private async issueToken(userId: string): Promise<string> {
    const token = randomBytes(24).toString('base64url');
    await this.redis.set(tokenKey(token), userId, SUPPORT_TOKEN_TTL_S);
    return token;
  }

  private alreadySuspended(): ConflictException {
    return new ConflictException({
      code: ALREADY_SUSPENDED,
      message: 'This Captain is already suspended.',
    });
  }
}
