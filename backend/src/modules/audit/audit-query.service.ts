import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { isObjectIdOrHexString } from 'mongoose';
import { UserService } from '@/modules/user/user.service';
import { MongoEntity } from '@/types/common.type';
import { isAuditModule, rowModule } from './audit-module';
import { AuditFilter, AuditRepository } from './repositories/audit.repository';
import { Audit } from './schemas/audit.schema';
import { AuditOutcome } from './types/audit.types';

export const AUDIT_EXPORT_LIMIT = 5000;

export type AuditSearchInput = {
  actor?: string;
  target?: string;
  route?: string;
  outcome?: string;
  /** BF34b #6: lobby_config | release | prosperity | live_ops | players | notifications | experiments. */
  module?: string;
  from?: string;
  to?: string;
};

/** Read side of the shared audit log, with staff names attached. */
@Injectable()
export class AuditQueryService {
  constructor(
    private readonly repo: AuditRepository,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
  ) {}

  async search(input: AuditSearchInput, limit = 10, page = 0) {
    const safe = this.page(limit, page);
    const filter = await this.filter(input);
    if (!filter) {
      return { data: [], total: 0, page: safe.page, limit: safe.limit };
    }
    const result = await this.repo.search(filter, safe.limit, safe.page);
    return {
      data: await this.toDocs(result.data),
      total: result.total,
      page: safe.page,
      limit: safe.limit,
    };
  }

  async export(input: AuditSearchInput) {
    const filter = await this.filter(input);
    if (!filter) return { data: [], total: 0, truncated: false };
    const rows = await this.repo.export(filter, AUDIT_EXPORT_LIMIT);
    return {
      data: await this.toDocs(rows),
      total: rows.length,
      truncated: rows.length >= AUDIT_EXPORT_LIMIT,
    };
  }

  /** Null when the actor text matches nobody, so the result is empty. */
  private async filter(input: AuditSearchInput): Promise<AuditFilter | null> {
    const filter: AuditFilter = {
      target: input.target?.trim() || undefined,
      route: input.route?.trim() || undefined,
      outcome: Object.values(AuditOutcome).includes(
        input.outcome as AuditOutcome,
      )
        ? (input.outcome as AuditOutcome)
        : undefined,
      module: isAuditModule(input.module) ? input.module : undefined,
      from: toDate(input.from),
      to: toDate(input.to),
    };
    const actor = input.actor?.trim();
    if (actor) {
      filter.actorIds = isObjectIdOrHexString(actor)
        ? [actor]
        : (await this.userService.search(actor, 50, 0)).data.map((u) => u.id);
      if (filter.actorIds.length === 0) return null;
    }
    return filter;
  }

  private async toDocs(rows: MongoEntity<Audit>[]) {
    // SX-81: staff changes (`staff:<id>[:role|:status|:password]`) name the staff member.
    const staffIds = rows
      .map((row) => /^staff:([0-9a-f]{24})(?::|$)/i.exec(row.target ?? '')?.[1])
      .filter((id): id is string => !!id);
    const ids = [
      ...new Set([
        ...rows.map((row) => row.actorId && String(row.actorId)),
        ...staffIds,
      ]),
    ].filter((id): id is string => !!id);
    const briefs = ids.length ? await this.userService.findBriefByIds(ids) : [];
    const names = new Map(
      briefs.map((b) => [
        b.id,
        [b.firstName, b.lastName].filter(Boolean).join(' ') || b.playerId,
      ]),
    );
    return rows.map((row) => {
      const actorId = row.actorId ? String(row.actorId) : null;
      return {
        id: String(row._id),
        actorId,
        actorName: actorId ? (names.get(actorId) ?? 'Unknown') : 'System',
        role: row.role,
        source: row.source,
        route: row.route,
        method: row.method,
        target: row.target,
        // SX-81: the staff member a `staff:` row is about (null for other targets).
        targetName: staffTargetName(row.target, names),
        before: row.before ?? null,
        after: row.after ?? null,
        reason: row.reason,
        // Maulik §103 #2: older rows are mapped on read (no backfill).
        module: rowModule(row),
        outcome: row.outcome,
        error: row.error,
        at: row.at,
      };
    });
  }

  private page(limit: number, page: number) {
    const safeLimit = Number(limit) > 0 ? Math.min(Number(limit), 100) : 10;
    const safePage = Number(page) >= 0 ? Number(page) : 0;
    return { limit: safeLimit, page: safePage };
  }
}

function toDate(value?: string): Date | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/** SX-81: "Name (role)" text of a `staff:<id>[:part]` target; null for other targets. */
function staffTargetName(
  target: string | null | undefined,
  names: Map<string, string>,
): string | null {
  const m = /^staff:([0-9a-f]{24})(?::(\w+))?$/i.exec(target ?? '');
  if (!m) return null;
  const name = names.get(m[1]) ?? 'Unknown staff';
  return m[2] ? `${name} · ${m[2]}` : name;
}
