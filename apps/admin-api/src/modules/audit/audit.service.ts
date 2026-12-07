import { Injectable, Logger } from '@nestjs/common';
import type { ClientSession } from 'mongoose';
import { requestContext } from '@/common/request-context/request-context';
import { AuditRepository } from './repositories/audit.repository';
import {
  AuditChange,
  AuditDraft,
  AuditEntry,
  AuditOutcome,
  AuditSource,
} from './types/audit.types';

const MAX_ERROR_LENGTH = 500;

/**
 * Writes the permanent admin audit log, shared with DriftGame.
 *
 * - `AuditInterceptor` writes one row per admin write call.
 * - Services call `record()` to attach old → new values. Inside an admin call
 *   the first change goes on that call's row; further changes, and changes
 *   made outside any HTTP call, get their own row.
 *
 * Ported from DriftGame `AdminAuditService` so both apps write the same rows.
 */
@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly repo: AuditRepository) {}

  newDraft(
    input: Pick<
      AuditEntry,
      'actorId' | 'role' | 'route' | 'method' | 'params' | 'query' | 'ip'
    > & { reason?: string | null },
    at: Date = new Date(),
  ): AuditDraft {
    return {
      hasChange: false,
      entry: {
        actorId: input.actorId,
        role: input.role,
        source: AuditSource.HTTP,
        route: input.route,
        method: input.method,
        target: null,
        before: null,
        after: null,
        reason: input.reason ?? null,
        outcome: AuditOutcome.OK,
        error: null,
        params: input.params,
        query: input.query,
        ip: input.ip,
        at,
      },
    };
  }

  async commitDraft(
    draft: AuditDraft,
    outcome: AuditOutcome,
    error?: unknown,
  ): Promise<void> {
    await this.repo.insert({
      ...draft.entry,
      outcome,
      error: outcome === AuditOutcome.ERROR ? describeError(error) : null,
    });
  }

  /**
   * Attaches old → new values. Pass `session` to write the row in the same
   * Mongo transaction as the change (only used when a new row is written).
   */
  async record(
    change: AuditChange,
    opts: {
      session?: ClientSession;
      actorId?: string | null;
      role?: string;
    } = {},
  ): Promise<void> {
    const draft = requestContext.getStore()?.audit;

    if (draft && !draft.hasChange) {
      draft.hasChange = true;
      draft.entry.target = change.target;
      draft.entry.before = change.before ?? null;
      draft.entry.after = change.after ?? null;
      if (change.reason != null) draft.entry.reason = change.reason;
      return;
    }

    const entry: AuditEntry = draft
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
          source: AuditSource.SERVICE,
          route: null,
          method: null,
          target: change.target,
          before: change.before ?? null,
          after: change.after ?? null,
          reason: change.reason ?? null,
          outcome: AuditOutcome.OK,
          error: null,
          params: null,
          query: null,
          ip: null,
          at: new Date(),
        };

    await this.repo.insert(entry, opts.session);
  }

  /** Logs instead of throwing: the admin action already ran. */
  reportWriteFailure(err: unknown, draft: AuditDraft): void {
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
