import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';
import { MongoEntity } from '@/types/common.type';
import { escapeRegex } from '@/utils/helperFunctions';
import {
  auditModuleOf,
  type AuditModuleChip,
  moduleQuery,
} from '../audit-module';
import { Audit, AuditDocument } from '../schemas/audit.schema';
import type { AuditEntry, AuditOutcome } from '../types/audit.types';

export type AuditFilter = {
  actorIds?: string[];
  /** Exact target, or a prefix when it ends with `*` (e.g. `config:*`). */
  target?: string;
  route?: string;
  outcome?: AuditOutcome;
  /** BF34b #6: ADM-39 module chip. */
  module?: AuditModuleChip;
  from?: Date;
  to?: Date;
};

/** Insert and read only: the audit log is never updated or deleted. */
@Injectable()
export class AuditRepository {
  constructor(
    @InjectModel(Audit.name)
    private readonly auditModel: Model<AuditDocument>,
  ) {}

  async insert(entry: AuditEntry, session?: ClientSession): Promise<void> {
    const actorId =
      entry.actorId && Types.ObjectId.isValid(entry.actorId)
        ? new Types.ObjectId(entry.actorId)
        : null;
    const module = auditModuleOf(entry.target, entry.route);
    await this.auditModel.create([{ ...entry, actorId, module }], { session });
  }

  async search(
    filter: AuditFilter,
    limit: number,
    page: number,
  ): Promise<{ data: MongoEntity<Audit>[]; total: number }> {
    const query = this.query(filter);
    const [data, total] = await Promise.all([
      this.auditModel
        .find(query)
        .sort({ at: -1 })
        .skip(page * limit)
        .limit(limit)
        .lean(),
      this.auditModel.countDocuments(query),
    ]);
    return { data: data as MongoEntity<Audit>[], total };
  }

  async export(
    filter: AuditFilter,
    limit: number,
  ): Promise<MongoEntity<Audit>[]> {
    const rows = await this.auditModel
      .find(this.query(filter))
      .sort({ at: -1 })
      .limit(limit)
      .lean();
    return rows as MongoEntity<Audit>[];
  }

  private query(filter: AuditFilter): Record<string, unknown> {
    const query: Record<string, unknown> = {};
    if (filter.actorIds) {
      query.actorId = {
        $in: filter.actorIds
          .filter((id) => Types.ObjectId.isValid(id))
          .map((id) => new Types.ObjectId(id)),
      };
    }
    if (filter.target) {
      query.target = filter.target.endsWith('*')
        ? { $regex: `^${escapeRegex(filter.target.slice(0, -1))}` }
        : filter.target;
    }
    if (filter.route) {
      query.route = { $regex: escapeRegex(filter.route), $options: 'i' };
    }
    if (filter.outcome) query.outcome = filter.outcome;
    if (filter.module) query.$and = [moduleQuery(filter.module)];
    if (filter.from || filter.to) {
      query.at = {
        ...(filter.from ? { $gte: filter.from } : {}),
        ...(filter.to ? { $lte: filter.to } : {}),
      };
    }
    return query;
  }
}
