import { Injectable, Logger } from '@nestjs/common';
import type { ClientSession } from 'mongoose';
import { requestContext } from '@/common/request-context/request-context';
import { AdminAuditRepository } from './repositories/admin-audit.repository';
import {
  auditModuleOf,
  CAPTAIN_HISTORY_MODULES,
  type AuditModule,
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
   * moderation module (`CAPTAIN_HISTORY_MODULES`). Nothing a caller passes
   * widens the target or the modules. No IP, params or query come back.
   */
  async captainHistory(
    playerId: string,
    page: { limit: number; before?: Date },
  ): Promise<CaptainHistoryRow[]> {
    const target = playerAuditTarget(playerId);
    const rows = await this.repo.findForTargetInModules(
      target,
      CAPTAIN_HISTORY_MODULES,
      page,
    );
    return rows
      .filter((r) => r.target === target)
      .map((r) => ({
        row: r,
        module: r.module ?? auditModuleOf(r.target, r.route),
      }))
      .filter(
        (x): x is typeof x & { module: AuditModule } =>
          x.module !== null && CAPTAIN_HISTORY_MODULES.includes(x.module),
      )
      .map(({ row: r, module }) => ({
        id: String(r._id),
        at: r.at.toISOString(),
        module,
        actor_id: r.actorId ? String(r.actorId) : null,
        role: r.role,
        route: r.route,
        method: r.method,
        outcome: r.outcome,
        reason: r.reason,
        before: r.before,
        after: r.after,
      }));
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

/** One row of a Captain's history (§106). */
export interface CaptainHistoryRow {
  id: string;
  at: string;
  module: string;
  actor_id: string | null;
  role: string;
  route: string | null;
  method: string | null;
  outcome: string;
  reason: string | null;
  before: unknown;
  after: unknown;
}
