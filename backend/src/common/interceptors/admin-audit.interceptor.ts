import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
  Optional,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { catchError, concatMap, from, Observable, throwError } from 'rxjs';
import { requestContext } from '@/common/request-context/request-context';
import { AdminAuditService } from '@/modules/admin-audit/admin-audit.service';
import {
  AdminAuditDraft,
  AdminAuditOutcome,
  AdminAuditRole,
} from '@/modules/admin-audit/types/admin-audit.types';
import { UserRole } from '@/modules/user/schemas/user.schema';

/**
 * Writes exactly one permanent `admin_audit_log` row per `@AdminOnly` call
 * (Handoff D6, LC-R9–R11): who, which route, the outcome, and any old → new
 * values a service attached through `AdminAuditService.record()`.
 * The row is written before the response is sent.
 */
@Injectable()
export class AdminAuditInterceptor implements NestInterceptor {
  private readonly logger = new Logger('AdminAudit');

  constructor(@Optional() private readonly audit?: AdminAuditService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const audit = this.audit;
    if (!audit) {
      // Only test harnesses that compile a lone controller get here; AppModule
      // registers AdminAuditModule globally.
      this.logger.error('ADMIN_AUDIT_UNAVAILABLE: AdminAuditModule missing');
      return next.handle();
    }

    const req = context.switchToHttp().getRequest<FastifyRequest>();
    const draft = audit.newDraft({
      actorId: req.user ?? null,
      role: roleName(req.staffRole),
      route: req.routeOptions?.url ?? req.url ?? null,
      method: req.method ?? null,
      params: asRecord(req.params),
      query: asRecord(req.query),
      ip: req.ip ?? null,
      reason: reasonFrom(req.body),
    });

    const commit = (outcome: AdminAuditOutcome, err?: unknown) =>
      audit
        .commitDraft(draft, outcome, err)
        .catch((writeErr: unknown) =>
          audit.reportWriteFailure(writeErr, draft),
        );

    return withDraft(draft, () => next.handle()).pipe(
      concatMap((value: unknown) =>
        from(commit(AdminAuditOutcome.OK).then((): unknown => value)),
      ),
      catchError((err: unknown) =>
        from(commit(AdminAuditOutcome.ERROR, err)).pipe(
          concatMap(() => throwError(() => err)),
        ),
      ),
    );
  }
}

/**
 * Exposes the draft to services for the rest of the call. Nest binds the
 * handler to the async context active when `next.handle()` is called.
 */
function withDraft<T>(draft: AdminAuditDraft, run: () => T): T {
  const store = requestContext.getStore();
  if (store) {
    store.adminAudit = draft;
    return run();
  }
  return requestContext.run({ adminAudit: draft }, run);
}

function roleName(role: UserRole | undefined): AdminAuditRole {
  switch (role) {
    case UserRole.LIVE_OPS:
      return 'LIVE_OPS';
    case UserRole.DESIGN:
      return 'DESIGN';
    case UserRole.MARKETING:
      return 'MARKETING';
    case UserRole.VIEWER:
      return 'VIEWER';
    case UserRole.LEAD:
      return 'LEAD';
    case UserRole.SUPPORT:
      return 'SUPPORT';
    case UserRole.QA:
      return 'QA';
    default:
      // AdminGuard only lets staff through; a missing role is the ADMIN-only path.
      return 'ADMIN';
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  return Object.keys(record).length > 0 ? { ...record } : null;
}

function reasonFrom(body: unknown): string | null {
  if (!body || typeof body !== 'object') return null;
  const reason = (body as { reason?: unknown }).reason;
  return typeof reason === 'string' && reason.trim() ? reason.trim() : null;
}
