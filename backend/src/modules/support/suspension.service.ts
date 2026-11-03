import {
  ConflictException,
  forwardRef,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { Types } from 'mongoose';
import { MongoEntity } from '@/types/common.type';
import { ClockService } from '../clock/clock.service';
import { RedisService } from '../redis/redis.service';
import { UserService } from '../user/user.service';
import { UserAccStatus, UserLiveStatus } from '../user/schemas/user.schema';
import { AuthService } from '../auth/auth.service';
import { PlayerReportService } from '../player-report/player-report.service';
import { DeleteAccReqService } from '../delete-acc-req/delete-acc-req.service';
import { DeleteAccReqStatus } from '../delete-acc-req/schema/delete-acc-req.schema';
import { Suspension } from './schemas/suspension.schema';
import { SuspensionRepository } from './repositories/suspension.repository';
import {
  SupportRepository,
  isDuplicateKey,
} from './repositories/support.repository';
import { SuspendCaseDto } from './dto/support.dto';
import {
  StaffPlayerRef,
  SuspensionStatus,
  SuspensionView,
} from './types/support.types';

export const ACCOUNT_SUSPENDED = 'ACCOUNT_SUSPENDED';
export const ALREADY_SUSPENDED = 'ALREADY_SUSPENDED';
export const SUPPORT_TOKEN_INVALID = 'SUPPORT_TOKEN_INVALID';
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
};

function tokenKey(token: string): string {
  return `support_token:${createHash('sha256').update(token).digest('hex')}`;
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
  ) {}

  /** ADM-18b Suspend: closes the open case and suspends the reported account. */
  async suspendFromCase(
    caseId: string,
    staffId: string,
    dto: SuspendCaseDto,
  ): Promise<{ data: SuspensionView }> {
    const { reportedId, reason } = await this.reports.openCase(caseId);
    if (await this.repo.active(reportedId)) throw this.alreadySuspended();

    const note = dto.note?.trim() || null;
    await this.reports.closeAsSuspended(caseId, staffId, note);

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

    await this.users.updateById(reportedId, {
      accStatus: UserAccStatus.BLOCKED,
      liveStatus: UserLiveStatus.OFFLINE,
    });
    try {
      await this.auth.revokeSession(reportedId);
    } catch (error) {
      this.logger.warn(`suspend revokeSession ${reportedId}: ${String(error)}`);
    }
    return { data: await this.view(row) };
  }

  /**
   * Sign-in on a non-active account: 'lifted' when a temporary suspension
   * just ran out (sign-in goes on), the APP-12 payload while suspended, or
   * null when the account is blocked for another reason (deletion).
   */
  async signInRefusal(
    userId: string,
  ): Promise<'lifted' | SuspendedSignIn | null> {
    const row = await this.repo.active(userId);
    if (!row) return null;
    if (row.endsAt && row.endsAt.getTime() <= this.clock.now().getTime()) {
      return (await this.lift(row, SuspensionStatus.ENDED)) ? 'lifted' : null;
    }
    return {
      code: ACCOUNT_SUSPENDED,
      suspension: await this.view(row),
      support_token: await this.issueToken(userId),
    };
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

  /** Ends a suspension; true when the account is active again. */
  async lift(
    row: MongoEntity<Suspension>,
    status: SuspensionStatus.ENDED | SuspensionStatus.REVERSED,
  ): Promise<boolean> {
    const closed = await this.repo.close(row._id, status, this.clock.now());
    if (!closed) return false;
    const userId = String(row.userId);
    // A purge already under way keeps the account blocked.
    const del = await this.deletes.findOpenByUserId(userId);
    if (del?.status === DeleteAccReqStatus.DELETING) return false;
    await this.users.updateById(userId, { accStatus: UserAccStatus.ACTIVE });
    return true;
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
    const user = !/^\d{10}$/.test(playerId)
      ? null
      : await this.users.findUserByPlayerId(playerId, {
          _id: 1,
          firstName: 1,
        });
    if (!user?._id) {
      throw new NotFoundException({
        code: 'PLAYER_NOT_FOUND',
        message: 'No player found.',
      });
    }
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
