import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { catchError, concatMap, from, Observable, throwError } from 'rxjs';
import { ACCESS_KEY, type AccessRule } from '@/common/access/access.decorators';
import { levelForMethod } from '@/common/access/permissions';
import { requestContext } from '@/common/request-context/request-context';
import { AuditService } from '@/modules/audit/audit.service';
import { AuditDraft, AuditOutcome } from '@/modules/audit/types/audit.types';
import { roleName } from '@/modules/user/schemas/user.schema';

/** Header for a free-text reason on any admin write (Lobby_Config R10). */
export const AUDIT_REASON_HEADER = 'x-audit-reason';

const MAX_BODY_CHARS = 16_000;
const SECRET_KEY = /pass(word)?|secret|token|authorization|otp/i;

/**
 * Writes one permanent `admin_audit_log` row per admin write (any method but
 * GET/HEAD/OPTIONS, public routes excluded): who, route, outcome, reason and
 * the old → new values a service attached with `AuditService.record()`.
 * Without a service change, the row keeps the request body as `after`.
 * The row is written before the response is sent.
 */
@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly audit: AuditService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const req = context.switchToHttp().getRequest<Request>();
    const rule = this.reflector.getAllAndOverride<AccessRule | undefined>(
      ACCESS_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (rule?.kind === 'public' || levelForMethod(req.method) === 'read') {
      return next.handle();
    }

    const route = req.route
      ? `${req.baseUrl ?? ''}${String((req.route as { path?: string }).path)}`
      : req.originalUrl.split('?')[0];
    const params = asRecord(req.params);
    const draft = this.audit.newDraft({
      actorId: req.user ?? null,
      role: roleName(req.staffRole),
      route,
      method: req.method,
      params,
      query: asRecord(req.query),
      ip: req.ip ?? null,
      reason: reasonFrom(req),
    });

    const commit = (outcome: AuditOutcome, err?: unknown) => {
      if (!draft.hasChange) {
        draft.entry.target = targetFrom(route, params);
        draft.entry.after = bodySnapshot(req.body);
      }
      return this.audit
        .commitDraft(draft, outcome, err)
        .catch((writeErr: unknown) =>
          this.audit.reportWriteFailure(writeErr, draft),
        );
    };

    return withDraft(draft, () => next.handle()).pipe(
      concatMap((value: unknown) =>
        from(commit(AuditOutcome.OK).then((): unknown => value)),
      ),
      catchError((err: unknown) =>
        from(commit(AuditOutcome.ERROR, err)).pipe(
          concatMap(() => throwError(() => err)),
        ),
      ),
    );
  }
}

/** Exposes the draft to services for the rest of the call. */
function withDraft<T>(draft: AuditDraft, run: () => T): T {
  const store = requestContext.getStore();
  if (store) {
    store.audit = draft;
    return run();
  }
  return requestContext.run({ audit: draft }, run);
}

/** `admin/store/update/:id` + `{id}` → `admin/store:<id>`. */
function targetFrom(
  route: string,
  params: Record<string, unknown> | null,
): string {
  const area = route
    .replace(/^\/+/, '')
    .split('/')
    .filter((part) => part && !part.startsWith(':'))
    .slice(0, 2)
    .join('/');
  const id = params?.id ?? Object.values(params ?? {})[0];
  return typeof id === 'string' || typeof id === 'number'
    ? `${area}:${id}`
    : area;
}

function bodySnapshot(body: unknown): unknown {
  if (body == null || typeof body !== 'object') return null;
  const clean = redact(body) as Record<string, unknown> | unknown[];
  const text = JSON.stringify(clean);
  if (text.length <= MAX_BODY_CHARS) return clean;
  return {
    truncated: true,
    keys: Array.isArray(clean) ? `array(${clean.length})` : Object.keys(clean),
  };
}

function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (!value || typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  for (const [key, inner] of Object.entries(value)) {
    out[key] = SECRET_KEY.test(key) ? '[redacted]' : redact(inner);
  }
  return out;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  return Object.keys(record).length > 0 ? { ...record } : null;
}

function reasonFrom(req: Request): string | null {
  const header = req.headers[AUDIT_REASON_HEADER];
  const raw = Array.isArray(header) ? header[0] : header;
  if (raw?.trim()) {
    try {
      return decodeURIComponent(raw).trim().slice(0, 1000);
    } catch {
      return raw.trim().slice(0, 1000);
    }
  }
  const body = req.body as { reason?: unknown } | undefined;
  return typeof body?.reason === 'string' && body.reason.trim()
    ? body.reason.trim().slice(0, 1000)
    : null;
}
