import {
  BadRequestException,
  ConflictException,
  forwardRef,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { MongoEntity } from '@/types/common.type';
import { ClockService } from '../clock/clock.service';
import { AdminAuditService } from '../admin-audit/admin-audit.service';
import { auditPlayerDecision } from '../player-report/moderation-audit';
import { UserService } from '../user/user.service';
import { NotifTriggerService } from '../notif/notif-trigger.service';
import { InboxMessageType } from '../inbox/types/inbox.types';
import { PlayerReportService } from '../player-report/player-report.service';
import { VipStatusService } from '../player-inventory/vip-status.service';
import { SupportTicket } from './schemas/support-ticket.schema';
import { Suspension } from './schemas/suspension.schema';
import {
  isDuplicateKey,
  SupportRepository,
} from './repositories/support.repository';
import { SuspensionService } from './suspension.service';
import {
  AdminReplyDto,
  AdminTicketQueryDto,
  AppealDecisionDto,
  CreateTicketDto,
  MAX_SCREENSHOT_BYTES,
  TicketBodyDto,
} from './dto/support.dto';
import {
  AdminAppealDetail,
  AdminAppealRow,
  AdminTicketDetail,
  AdminTicketRow,
  AppealDecision,
  AttachmentKind,
  PlayerTicketView,
  StaffPlayerRef,
  SuspendedSupportStatus,
  SuspensionStatus,
  SuspensionView,
  TicketAuthor,
  TicketCategory,
  TicketSla,
  TicketSource,
  TicketStatus,
} from './types/support.types';

export const TICKET_NOT_FOUND = 'TICKET_NOT_FOUND';
export const TICKET_RESOLVED = 'TICKET_RESOLVED';
export const NOT_AN_APPEAL = 'NOT_AN_APPEAL';
/** Appeals close only through Uphold / Reverse (ADM-20), never a plain reply. */
export const APPEAL_USE_DECISION = 'APPEAL_USE_DECISION';
export const APPEAL_USED = 'APPEAL_USED';
/** Rule 18: one open SET-18c ticket at a time on the suspension screen. */
export const TICKET_OPEN = 'TICKET_OPEN';
export const BAD_ATTACHMENT = 'BAD_ATTACHMENT';

/** Rule 7 reply targets. */
export const SLA_HOURS: Record<TicketSla, number> = {
  [TicketSla.PAYMENT]: 24,
  [TicketSla.VIP]: 24,
  [TicketSla.STANDARD]: 48,
  [TicketSla.BAN_APPEAL]: 48,
};
const HOUR_MS = 60 * 60 * 1000;
const TITLE_CHARS = 60;
/** NT-029 `{reply_preview}` (Notifications copy: ≤ 60 characters). */
export const REPLY_PREVIEW_CHARS = 60;

/** First line, cut to `max` with an ellipsis. */
export function clip(text: string, max: number): string {
  const line = text.trim().split(/\r?\n/)[0].trim();
  return line.length <= max ? line : `${line.slice(0, max - 1).trimEnd()}…`;
}

/** Decodes a base64 screenshot and checks it is a JPEG or PNG. */
export function decodeScreenshot(
  b64: string,
  mime: string | undefined,
): { data: Buffer; mime: string } {
  const data = Buffer.from(b64, 'base64');
  const jpeg = data.length > 3 && data[0] === 0xff && data[1] === 0xd8;
  const png =
    data.length > 8 &&
    data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const ok =
    data.length > 0 &&
    data.length <= MAX_SCREENSHOT_BYTES &&
    ((mime === 'image/jpeg' && jpeg) || (mime === 'image/png' && png));
  if (!ok) {
    throw new BadRequestException({
      code: BAD_ATTACHMENT,
      message: 'The screenshot must be a JPEG or PNG under 140 KB.',
    });
  }
  return { data, mime: mime };
}

/**
 * Support tickets (Customer Support rules 5–7, 12–15; SET-16c/d, SET-17,
 * SET-18; ADM-20, ADM-21). In-house (rule 16). A staff reply lands in the
 * thread, the Inbox (SUPPORT_REPLY) and as the NT-029 push.
 */
@Injectable()
export class SupportService {
  private readonly logger = new Logger(SupportService.name);

  constructor(
    private readonly repo: SupportRepository,
    private readonly suspensions: SuspensionService,
    @Inject(forwardRef(() => UserService))
    private readonly users: UserService,
    @Inject(forwardRef(() => NotifTriggerService))
    private readonly notif: NotifTriggerService,
    @Inject(forwardRef(() => PlayerReportService))
    private readonly reports: PlayerReportService,
    private readonly clock: ClockService,
    @Inject(forwardRef(() => VipStatusService))
    private readonly vip: VipStatusService,
    // Row 43 (Ashish FINAL): appeal decisions are filed under the Captain.
    @Optional() private readonly audit?: AdminAuditService,
  ) {}

  /** `POST /support/tickets`: SET-16c Contact, SET-18 match, SET-18b purchase. */
  async create(
    userId: string,
    dto: CreateTicketDto,
  ): Promise<{ data: PlayerTicketView }> {
    // Payment first (both are 24 h); then Sultan's VIP Circle priority
    // support (Subscriptions, 24 h; membership active or in store grace, M19).
    // VipStatusService fails closed: unknown membership = standard.
    const sla =
      dto.category === TicketCategory.PURCHASES
        ? TicketSla.PAYMENT
        : (await this.vip.isActive(userId))
          ? TicketSla.VIP
          : TicketSla.STANDARD;
    const row = await this.open({
      userId,
      body: dto,
      category: dto.category,
      source: dto.source ?? TicketSource.HELP,
      sla,
      ticketNo: `SX-${await this.repo.nextNumber('ticket')}`,
      context: {
        matchId: dto.match_id ?? null,
        orderId: dto.order_id ?? null,
        item: dto.item?.trim() || null,
      },
      suspensionId: null,
    });
    return { data: this.playerView(row) };
  }

  /** SET-16d: the Captain's tickets, newest first. */
  async listOwn(
    userId: string,
    limit = 20,
  ): Promise<{ data: PlayerTicketView[] }> {
    const rows = await this.repo.listOwned(userId, limit);
    return { data: rows.map((r) => this.playerView(r)) };
  }

  /** SET-16d thread; also the `support/ticket/{id}` deep link. */
  async getOwn(
    userId: string,
    ticketNo: string,
  ): Promise<{ data: PlayerTicketView }> {
    const row = await this.repo.findOwned(userId, ticketNo);
    if (!row) throw this.notFound();
    return { data: this.playerView(row) };
  }

  /** APP-12 / SET-17 state for a suspended Captain (support token), with the rule 19 status lines. */
  async suspendedState(token: string | undefined): Promise<{
    data: {
      suspension: SuspensionView;
      support_status: SuspendedSupportStatus;
      tickets: PlayerTicketView[];
    };
  }> {
    const { userId, suspension } = await this.suspensions.fromToken(token);
    const [view, status, tickets] = await Promise.all([
      this.suspensions.view(suspension),
      this.suspensions.supportStatus(suspension),
      this.repo.listOwned(userId, 20),
    ]);
    return {
      data: {
        suspension: view,
        support_status: status,
        tickets: tickets.map((r) => this.playerView(r)),
      },
    };
  }

  /** SET-17 Appeal this decision: one per suspension (rules 12, 15). */
  async appeal(
    token: string | undefined,
    dto: TicketBodyDto,
  ): Promise<{
    data: { ticket: PlayerTicketView; suspension: SuspensionView };
  }> {
    const { userId, suspension } = await this.suspensions.fromToken(token);
    if (suspension.appealTicketId) throw this.appealUsed();
    let row: MongoEntity<SupportTicket>;
    try {
      row = await this.open({
        userId,
        body: dto,
        category: TicketCategory.BANS_REPORTS,
        source: TicketSource.APPEAL,
        sla: TicketSla.BAN_APPEAL,
        ticketNo: suspension.caseNo,
        context: { matchId: null, orderId: null, item: null },
        suspensionId: suspension._id,
      });
    } catch (error) {
      if (isDuplicateKey(error)) throw this.appealUsed();
      throw error;
    }
    await this.suspensions.claimAppeal(suspension._id, row._id);
    const fresh = (await this.suspensions.byId(suspension._id)) ?? suspension;
    return {
      data: {
        ticket: this.playerView(row),
        suspension: await this.suspensions.view(fresh),
      },
    };
  }

  /**
   * SET-18c Report a Problem from the suspension screen (rule 2). Not
   * one-time, but one open ticket at a time: a new one once the last is
   * resolved (rule 18).
   */
  async reportSuspended(
    token: string | undefined,
    dto: TicketBodyDto,
  ): Promise<{ data: PlayerTicketView }> {
    const { userId, suspension } = await this.suspensions.fromToken(token);
    const last = await this.repo.latestSuspendedReport(suspension._id);
    if (last && last.status !== TicketStatus.RESOLVED) {
      throw new ConflictException({
        code: TICKET_OPEN,
        message: 'You have an open ticket.',
      });
    }
    const row = await this.open({
      userId,
      body: dto,
      category: TicketCategory.BANS_REPORTS,
      source: TicketSource.REPORT_SUSPENDED,
      sla: TicketSla.STANDARD,
      ticketNo: `SX-${await this.repo.nextNumber('ticket')}`,
      context: { matchId: null, orderId: null, item: null },
      suspensionId: suspension._id,
    });
    return { data: this.playerView(row) };
  }

  /** ADM-21a queue (appeals too, SLA "Ban appeal"), oldest due first. */
  async adminList(q: AdminTicketQueryDto): Promise<{
    data: AdminTicketRow[];
    total: number;
    kpis: {
      open: number;
      over_sla: number;
      in_review: number;
      resolved: number;
    };
  }> {
    const page = q.page ?? 1;
    const limit = q.limit ?? 50;
    const now = this.clock.now();
    const [{ rows, total }, kpis] = await Promise.all([
      this.repo.list({
        status: q.status,
        category: q.category,
        appeals: null,
        skip: (page - 1) * limit,
        limit,
      }),
      this.repo.kpis(now),
    ]);
    const players = await this.playerRefs(rows.map((r) => String(r.userId)));
    return {
      data: rows.map((r) => this.adminRow(r, players, now)),
      total,
      kpis,
    };
  }

  /** ADM-21b ticket. */
  async adminGet(ticketNo: string): Promise<{ data: AdminTicketDetail }> {
    const row = await this.repo.findByNo(ticketNo);
    if (!row) throw this.notFound();
    return { data: await this.adminDetail(row) };
  }

  /** ADM-20 appeal rows, oldest due first. */
  async adminAppeals(
    q: AdminTicketQueryDto,
  ): Promise<{ data: AdminAppealRow[]; total: number }> {
    const page = q.page ?? 1;
    const limit = q.limit ?? 50;
    const { rows, total } = await this.repo.list({
      status: q.status,
      appeals: true,
      skip: (page - 1) * limit,
      limit,
    });
    const [players, suspensions] = await Promise.all([
      this.playerRefs(rows.map((r) => String(r.userId))),
      Promise.all(
        rows.map((r) =>
          r.suspensionId
            ? this.suspensions.byId(r.suspensionId)
            : Promise.resolve(null),
        ),
      ),
    ]);
    const data: AdminAppealRow[] = [];
    rows.forEach((r, i) => {
      const s = suspensions[i];
      if (!s) return;
      data.push(
        this.appealRow(
          r,
          s,
          players.get(String(r.userId)) ?? this.unknownRef(),
        ),
      );
    });
    return { data, total };
  }

  /** ADM-20 appeal: suspension, linked flags, appeal text. */
  async adminAppeal(ticketNo: string): Promise<{ data: AdminAppealDetail }> {
    const { ticket, suspension } = await this.appealOf(ticketNo);
    const players = await this.playerRefs([String(ticket.userId)]);
    const player = players.get(String(ticket.userId)) ?? this.unknownRef();
    return {
      data: {
        ...this.appealRow(ticket, suspension, player),
        suspension_view: await this.suspensions.view(suspension),
        linked_case: suspension.caseId
          ? await this.reports.caseSummary(String(suspension.caseId))
          : null,
        linked_flag_ids: (suspension.flagIds ?? []).map(String),
        appeal_text: ticket.description,
        messages: this.messages(ticket),
      },
    };
  }

  /** The stored screenshot or log of a ticket. */
  async adminAttachment(
    ticketNo: string,
    kind: AttachmentKind,
  ): Promise<{ mime: string; data: Buffer }> {
    const row = await this.repo.findByNo(ticketNo);
    const file = row ? await this.repo.attachment(row._id, kind) : null;
    if (!file) throw this.notFound();
    return file;
  }

  /** ADM-21b Send reply: thread + state, then Inbox and NT-029. */
  async reply(
    ticketNo: string,
    staffId: string,
    dto: AdminReplyDto,
  ): Promise<{ data: AdminTicketDetail }> {
    // A plain reply could resolve an appeal with no decision: the suspension
    // would stay and the one appeal would be spent.
    const ticket = await this.repo.findByNo(ticketNo);
    if (ticket?.source === TicketSource.APPEAL) {
      throw new BadRequestException({
        code: APPEAL_USE_DECISION,
        message: 'Answer an appeal with Uphold or Reverse.',
      });
    }
    const row = await this.addSupportLine(
      ticketNo,
      staffId,
      dto.text,
      dto.status,
    );
    return { data: await this.adminDetail(row) };
  }

  /** ADM-20 Uphold / Reverse (rule 14). Reverse reinstates the account. */
  async decideAppeal(
    ticketNo: string,
    staffId: string,
    dto: AppealDecisionDto,
  ): Promise<{ data: AdminAppealDetail }> {
    const { ticket, suspension } = await this.appealOf(ticketNo);
    if (ticket.status === TicketStatus.RESOLVED) throw this.resolved();
    const lifts =
      dto.decision === AppealDecision.REVERSE &&
      suspension.status === SuspensionStatus.ACTIVE;
    if (lifts) {
      await this.suspensions.lift(suspension, SuspensionStatus.REVERSED);
    }
    // Row 43: this call's audit row goes under `player:<Player ID>`.
    await auditPlayerDecision(
      this.audit,
      await this.users.getPlayerIdByUserId(String(suspension.userId)),
    );
    await this.addSupportLine(
      ticketNo,
      staffId,
      dto.text,
      TicketStatus.RESOLVED,
      dto.decision,
    );
    return this.adminAppeal(ticketNo);
  }

  private async open(args: {
    userId: string;
    body: TicketBodyDto;
    category: TicketCategory;
    source: TicketSource;
    sla: TicketSla;
    ticketNo: string;
    context: SupportTicket['context'];
    suspensionId: Types.ObjectId | null;
  }): Promise<MongoEntity<SupportTicket>> {
    const shot =
      args.body.screenshot !== undefined
        ? decodeScreenshot(args.body.screenshot, args.body.screenshot_mime)
        : null;
    const now = this.clock.now();
    const description = args.body.description.trim();
    const userId = new Types.ObjectId(args.userId);
    const row = await this.repo.createTicket({
      ticketNo: args.ticketNo,
      userId,
      category: args.category,
      source: args.source,
      sla: args.sla,
      slaHours: SLA_HOURS[args.sla],
      dueAt: new Date(now.getTime() + SLA_HOURS[args.sla] * HOUR_MS),
      title: clip(description, TITLE_CHARS),
      description,
      device: {
        device: args.body.device.device,
        os: args.body.device.os,
        appVersion: args.body.device.app_version,
      },
      context: args.context,
      suspensionId: args.suspensionId,
      messages: [
        {
          from: TicketAuthor.PLAYER,
          text: description,
          staffId: null,
          at: now,
        },
      ],
    });
    if (shot) {
      await this.repo.saveAttachment({
        ticketId: row._id,
        userId,
        kind: AttachmentKind.SCREENSHOT,
        ...shot,
      });
    }
    if (args.body.log?.trim()) {
      await this.repo.saveAttachment({
        ticketId: row._id,
        userId,
        kind: AttachmentKind.LOG,
        mime: 'text/plain; charset=utf-8',
        data: Buffer.from(args.body.log, 'utf8'),
      });
    }
    return row;
  }

  private async addSupportLine(
    ticketNo: string,
    staffId: string,
    text: string,
    status: TicketStatus,
    decision?: string,
  ): Promise<MongoEntity<SupportTicket>> {
    const body = text.trim();
    const row = await this.repo.addReply({
      ticketNo,
      message: {
        from: TicketAuthor.SUPPORT,
        text: body,
        staffId: new Types.ObjectId(staffId),
        at: this.clock.now(),
      },
      status,
      decision,
    });
    if (!row) {
      if (await this.repo.findByNo(ticketNo)) throw this.resolved();
      throw this.notFound();
    }
    await this.notifyReply(row, body);
    return row;
  }

  /** Rule 6: the reply reaches the Captain by notification and Inbox (NT-029). */
  private async notifyReply(
    row: MongoEntity<SupportTicket>,
    text: string,
  ): Promise<void> {
    const userId = String(row.userId);
    const ref = `ticket:${row.ticketNo}:${row.messages.length}`;
    try {
      await this.notif.writeInbox({
        userId,
        type: InboxMessageType.SUPPORT_REPLY,
        sourceRef: ref,
        vars: { ticket_no: row.ticketNo },
        text: { en: text, ar: null },
        deeplink: `sultanx://support/ticket/${row.ticketNo}`,
      });
      await this.notif.push({
        userId,
        nt: 'NT-029',
        variant: 'A',
        triggerRef: ref,
        vars: {
          ticket_no: row.ticketNo,
          reply_preview: clip(text, REPLY_PREVIEW_CHARS),
          id: row.ticketNo,
        },
      });
    } catch (error) {
      this.logger.error(`NT-029 ${row.ticketNo}: ${String(error)}`);
    }
  }

  private async appealOf(ticketNo: string): Promise<{
    ticket: MongoEntity<SupportTicket>;
    suspension: MongoEntity<Suspension>;
  }> {
    const ticket = await this.repo.findByNo(ticketNo);
    if (!ticket) throw this.notFound();
    const suspension =
      ticket.source === TicketSource.APPEAL && ticket.suspensionId
        ? await this.suspensions.byId(ticket.suspensionId)
        : null;
    if (!suspension) {
      throw new BadRequestException({
        code: NOT_AN_APPEAL,
        message: 'This ticket is not a ban appeal.',
      });
    }
    return { ticket, suspension };
  }

  private playerView(row: MongoEntity<SupportTicket>): PlayerTicketView {
    return {
      ticket_no: row.ticketNo,
      title: row.title,
      category: row.category,
      source: row.source,
      status: row.status,
      sla_hours: row.slaHours,
      created_at: (row.createdAt ?? this.clock.now()).toISOString(),
      updated_at: (
        row.updatedAt ??
        row.createdAt ??
        this.clock.now()
      ).toISOString(),
      messages: this.messages(row),
    };
  }

  private messages(row: MongoEntity<SupportTicket>) {
    return row.messages.map((m) => ({
      from: m.from,
      text: m.text,
      at: m.at.toISOString(),
    }));
  }

  private adminRow(
    row: MongoEntity<SupportTicket>,
    players: Map<string, StaffPlayerRef>,
    now: Date,
  ): AdminTicketRow {
    return {
      ticket_no: row.ticketNo,
      title: row.title,
      category: row.category,
      source: row.source,
      status: row.status,
      sla: row.sla,
      due_at: row.dueAt.toISOString(),
      over_sla:
        row.status !== TicketStatus.RESOLVED &&
        row.dueAt.getTime() < now.getTime(),
      player: players.get(String(row.userId)) ?? this.unknownRef(),
      created_at: (row.createdAt ?? now).toISOString(),
      updated_at: (row.updatedAt ?? row.createdAt ?? now).toISOString(),
    };
  }

  private async adminDetail(
    row: MongoEntity<SupportTicket>,
  ): Promise<AdminTicketDetail> {
    const staffIds = row.messages
      .map((m) => (m.staffId ? String(m.staffId) : null))
      .filter((id): id is string => id !== null);
    const [players, attachments, suspension] = await Promise.all([
      this.playerRefs([String(row.userId), ...staffIds]),
      this.repo.attachmentMeta(row._id),
      row.suspensionId ? this.suspensions.byId(row.suspensionId) : null,
    ]);
    return {
      ...this.adminRow(row, players, this.clock.now()),
      description: row.description,
      device: {
        device: row.device.device,
        os: row.device.os,
        app_version: row.device.appVersion,
      },
      context: {
        match_id: row.context?.matchId ?? null,
        order_id: row.context?.orderId ?? null,
        item: row.context?.item ?? null,
      },
      attachments,
      messages: row.messages.map((m) => ({
        from: m.from,
        text: m.text,
        at: m.at.toISOString(),
        staff: m.staffId
          ? (players.get(String(m.staffId)) ?? this.unknownRef())
          : null,
      })),
      suspension: suspension ? await this.suspensions.view(suspension) : null,
    };
  }

  private appealRow(
    ticket: MongoEntity<SupportTicket>,
    suspension: MongoEntity<Suspension>,
    player: StaffPlayerRef,
  ): AdminAppealRow {
    return {
      ticket_no: ticket.ticketNo,
      player,
      suspension: {
        ends_at: suspension.endsAt ? suspension.endsAt.toISOString() : null,
        duration_days: suspension.durationDays ?? null,
      },
      reason: suspension.reason,
      filed_at: (ticket.createdAt ?? this.clock.now()).toISOString(),
      status: ticket.status,
      decision: (ticket.decision as AppealDecision | null) ?? null,
    };
  }

  /**
   * Player ID and Username per Mongo id, suspended accounts included. Staff
   * (reply authors) have no player card: they get their first name and no
   * Player ID.
   */
  private async playerRefs(
    userIds: string[],
  ): Promise<Map<string, StaffPlayerRef>> {
    const unique = [...new Set(userIds)];
    const map = new Map<string, StaffPlayerRef>();
    if (unique.length === 0) return map;
    const cards = await this.users.getProfilesByMongoUserId(unique);
    for (const [id, card] of cards) {
      map.set(id, { player_id: card.id, username: card.first_name });
    }
    const rest = unique.filter((id) => !map.has(id));
    if (rest.length > 0) {
      const staff = await this.users.findStaffNames(rest);
      for (const [id, name] of staff) {
        map.set(id, { player_id: null, username: name || null });
      }
    }
    return map;
  }

  private unknownRef(): StaffPlayerRef {
    return { player_id: null, username: null };
  }

  private notFound(): NotFoundException {
    return new NotFoundException({
      code: TICKET_NOT_FOUND,
      message: 'Ticket not found.',
    });
  }

  private resolved(): BadRequestException {
    return new BadRequestException({
      code: TICKET_RESOLVED,
      message: 'This ticket is already resolved.',
    });
  }

  private appealUsed(): ConflictException {
    return new ConflictException({
      code: APPEAL_USED,
      message: 'This suspension has already been appealed.',
    });
  }
}
