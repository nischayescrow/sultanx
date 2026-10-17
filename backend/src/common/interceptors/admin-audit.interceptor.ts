import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { Observable, tap } from 'rxjs';

/**
 * Audit log stub for admin routes: one structured log line per call (who, what, outcome).
 * TODO: persist to an append-only `admin_audit_log` collection once the admin API lands.
 */
@Injectable()
export class AdminAuditInterceptor implements NestInterceptor {
  private readonly logger = new Logger('AdminAudit');

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest<FastifyRequest>();
    const entry = {
      adminId: req.user,
      method: req.method,
      route: req.routeOptions?.url ?? req.url,
      query: req.query,
      ip: req.ip,
      at: new Date().toISOString(),
    };

    return next.handle().pipe(
      tap({
        next: () => this.logger.log(JSON.stringify({ ...entry, ok: true })),
        error: (err: unknown) =>
          this.logger.warn(
            JSON.stringify({
              ...entry,
              ok: false,
              error: err instanceof Error ? err.message : String(err),
            }),
          ),
      }),
    );
  }
}
