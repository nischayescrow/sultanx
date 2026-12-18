import { Injectable, Logger } from '@nestjs/common';
import type { ClientSession } from 'mongoose';
import { requestContext } from '@/common/request-context/request-context';
import { AdminAuditRepository } from './repositories/admin-audit.repository';
import {
  auditModuleOf,
  CAPTAIN_HISTORY_MODULES,
  CAPTAIN_HISTORY_NOTICE_PREFIX,
  CAPTAIN_HISTORY_ROUTE,
  captainHistoryDecision,
  type AuditModule,
  type CaptainHistoryDecision,
} from './audit-module';
import { playerAuditTarget } from '@/modules/player-report/moderation-audit';
import {
  AdminAuditChange,
  AdminAuditDraft,
  AdminAuditEntry,
  AdminAuditOutcome,
  AdminAuditRole,
  AdminAuditSource,
} from './types/admin-audit.types';

/** Keeps audit rows bounded when a handler attaches a large document. */
const MAX_ERROR_LENGTH = 500;

/**
 * Permanent audit log for staff actions (Handoff D6, LC-R9–R11).
 *
 * - `AdminAuditInterceptor` writes exactly one row per `@AdminOnly` call.
 * - Services call `record()` to attach old → new values. Inside an admin call
 *   the first change goes on that call's row; further changes in the same
 *   call, and changes made outside any HTTP call (cron, worker), get their own row.
 */
@Injectable()
export class AdminAuditService {
  private readonly logger = new Logger(AdminAuditService.name);

  constructor(private readonly repo: AdminAuditRepository) {}

  /** Empty row for an admin HTTP call; the interceptor fills the outcome and writes it. */
  newDraft(
    input: Pick<
      AdminAuditEntry,
      'actorId' | 'role' | 'route' | 'method' | 'params' | 'query' | 'ip'
    > & { reason?: string | null },
    at: Date = new Date(),
  ): AdminAuditDraft {
    return {
      hasChange: false,
      entry: {
        actorId: input.actorId,
        role: input.role,
        source: AdminAuditSource.HTTP,
        route: input.route,
        method: input.method,
        target: null,
        before: null,
        after: null,
        reason: input.reason ?? null,
        outcome: AdminAuditOutcome.OK,
        error: null,
        params: input.params,
        query: input.query,
        ip: input.ip,
        at,
      },
    };
  }

  /** Writes the request's row once the handler has finished. */
  async commitDraft(
    draft: AdminAuditDraft,
    outcome: AdminAuditOutcome,
    error?: unknown,
  ): Promise<void> {
    const entry: AdminAuditEntry = {
      ...draft.entry,
      outcome,
      error: outcome === AdminAuditOutcome.ERROR ? describeError(error) : null,
    };
    await this.repo.insert(entry);
  }

  /**
   * Attaches old → new values. Pass `session` to write the row in the same
   * Mongo transaction as the change (only used when a new row is written).
   */
  async record(
    change: AdminAuditChange,
    opts: {
      session?: ClientSession;
      actorId?: string | null;
      role?: AdminAuditRole;
    } = {},
  ): Promise<void> {
    const draft = requestContext.getStore()?.adminAudit;

    if (draft && !draft.hasChange) {
      draft.hasChange = true;
      draft.entry.target = change.target;
      draft.entry.before = change.before ?? null;
      draft.entry.after = change.after ?? null;
      if (change.reason != null) draft.entry.reason = change.reason;
      return;
    }

    const entry: AdminAuditEntry = draft
      ? {
          ...draft.entry,
          target: change.target,
          before: change.before ?? null,
          after: change.after ?? null,
          reason: change.reason ?? draft.entry.reason,
          at: new Date(),
        }
      : {
          actorId: opts.actorId ?? null,
          role: opts.role ?? 'SYSTEM',
          source: AdminAuditSource.SERVICE,
          route: null,
          method: null,
          target: change.target,
          before: change.before ?? null,
          after: change.after ?? null,
          reason: change.reason ?? null,
          outcome: AdminAuditOutcome.OK,
          error: null,
          params: null,
          query: null,
          ip: null,
          at: new Date(),
        };

    await this.repo.insert(entry, opts.session);
  }

  /**
   * Maulik §106 (Ashish §66) Support's "Captain's history": only rows whose
   * target is this Captain (`player:<Player ID>`) and whose module is a
   * moderation module (`CAPTAIN_HISTORY_MODULES`) and (§114 #2, Customer
   * Support #22) whose route is one of the GDD decision types. Nothing a
   * caller passes widens the target, the modules or the types. No IP,
   * params or query come back.
   */
  async captainHistory(
    playerId: string,
    page: { limit: number; before?: Date },
    /** Rows 20–21: the Captain's user id, to add their Inbox notices. */
    userId?: string,
  ): Promise<CaptainHistoryRow[]> {
    const target = playerAuditTarget(playerId);
    const [rows, notices] = await Promise.all([
      this.repo.findForTargetInModules(
        target,
        CAPTAIN_HISTORY_MODULES,
        page,
        CAPTAIN_HISTORY_ROUTE,
      ),
      userId ? this.repo.findInboxNoticesFor(userId, page) : [],
    ]);
    const moderation = rows
      .filter((r) => r.target === target)
      .map((r) => ({
        row: r,
        module: r.module ?? auditModuleOf(r.target, r.route),
        decision: captainHistoryDecision(r.route),
      }))
      .filter(
        (
          x,
        ): x is typeof x & {
          module: AuditModule;
          decision: CaptainHistoryDecision;
        } =>
          x.module !== null &&
          CAPTAIN_HISTORY_MODULES.includes(x.module) &&
          x.decision !== null,
      )
      .map(({ row: r, module, decision }): CaptainHistoryRow => ({
        id: String(r._id),
        kind: 'moderation',
        decision,
        at: r.at.toISOString(),
        module,
        actor_id: r.actorId ? String(r.actorId) : null,
        role: r.role,
        route: r.route,
        method: r.method,
        outcome: r.outcome,
        reason: r.reason,
        title: null,
        ...antiCheatDetail(r.after),
        before: r.before,
        after: r.after,
      }));
    const inbox = notices
      .filter(
        (r) =>
          !!userId &&
          !!r.target?.startsWith(CAPTAIN_HISTORY_NOTICE_PREFIX) &&
          noticeRecipients(r.after).includes(userId),
      )
      .map((r): CaptainHistoryRow => ({
        id: String(r._id),
        kind: 'inbox_notice',
        decision: 'inbox_notice',
        at: r.at.toISOString(),
        module: 'players',
        actor_id: r.actorId ? String(r.actorId) : null,
        role: r.role,
        route: r.route,
        method: r.method,
        outcome: r.outcome,
        reason: r.reason,
        // Title only: never the text or the other recipients.
        title: noticeTitle(r.after),
        match_id: null,
        amount_rc: null,
        amount_lxp: null,
        amount_rxp: null,
        amount_exp: null,
        before: null,
        after: null,
      }));
    return [...moderation, ...inbox]
      .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
      .slice(0, page.limit);
  }

  /** Logs instead of throwing: the admin action already ran and cannot be undone here. */
  reportWriteFailure(err: unknown, draft: AdminAuditDraft): void {
    this.logger.error(
      `ADMIN_AUDIT_WRITE_FAILED route=${draft.entry.route} actor=${draft.entry.actorId}: ${describeError(err)}`,
    );
  }
}

function describeError(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err);
  return text.length > MAX_ERROR_LENGTH
    ? text.slice(0, MAX_ERROR_LENGTH)
    : text;
}

/** One row of a Captain's history (§106; rows 20–21 add Inbox notices). */
export interface CaptainHistoryRow {
  id: string;
  /**
   * A moderation decision, an ADM-17b Inbox notice sent to the Captain, or
   * (SX-73) a report case filed about the Captain.
   */
  kind: 'moderation' | 'inbox_notice' | 'report';
  /** §114 #2: the Customer Support #22 row type. */
  decision: CaptainHistoryDecision | 'inbox_notice' | 'reported';
  at: string;
  module: string;
  actor_id: string | null;
  role: string;
  route: string | null;
  method: string | null;
  outcome: string;
  reason: string | null;
  /** Inbox notice title (English); null for moderation rows. */
  title: string | null;
  /** §117: the match of an anti-cheat action (null on rows before §117). */
  match_id: string | null;
  /** §117: RC taken back by a reclaim (null when no reclaim ran). */
  amount_rc: number | null;
  /**
   * BF69: LXP, RXP and EXP taken back with a voided match. RXP below 0 was
   * given back (the match had cost it). Null when none were.
   */
  amount_lxp: number | null;
  amount_rxp: number | null;
  amount_exp: number | null;
  before: unknown;
  after: unknown;
}

/** §117, BF69: match ID + what was taken back, from an anti-cheat row's `after`. */
const antiCheatDetail = (
  after: unknown,
): Pick<
  CaptainHistoryRow,
  'match_id' | 'amount_rc' | 'amount_lxp' | 'amount_rxp' | 'amount_exp'
> => {
  const a = after as {
    match_id?: unknown;
    reclaim?: Record<string, unknown> | null;
  } | null;
  const amount = (key: string): number | null => {
    const v = a?.reclaim?.[key];
    return typeof v === 'number' ? v : null;
  };
  const rxp = amount('rxp_taken');
  return {
    match_id: typeof a?.match_id === 'string' ? a.match_id : null,
    amount_rc: amount('rc_taken'),
    amount_lxp: amount('lxp_taken'),
    amount_rxp: rxp === null ? null : rxp - (amount('rxp_returned') ?? 0),
    amount_exp: amount('exp_taken'),
  };
};

const noticeRecipients = (after: unknown): string[] => {
  const ids = (after as { userIds?: unknown } | null)?.userIds;
  return Array.isArray(ids) ? ids.map(String) : [];
};

const noticeTitle = (after: unknown): string | null => {
  const t = (after as { title?: { en?: unknown } } | null)?.title?.en;
  return typeof t === 'string' ? t : null;
};
