import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';
import { AdminAudit, AdminAuditDocument } from '../schemas/admin-audit.schema';
import type { AdminAuditEntry } from '../types/admin-audit.types';
import { MongoEntity } from '@/types/common.type';
import {
  auditModuleOf,
  CAPTAIN_HISTORY_NOTICE_PREFIX,
  type AuditModule,
} from '../audit-module';

/** Insert and read only: the audit log is never updated or deleted. */
@Injectable()
export class AdminAuditRepository {
  constructor(
    @InjectModel(AdminAudit.name)
    private readonly auditModel: Model<AdminAuditDocument>,
  ) {}

  async insert(entry: AdminAuditEntry, session?: ClientSession): Promise<void> {
    const actorId =
      entry.actorId && Types.ObjectId.isValid(entry.actorId)
        ? new Types.ObjectId(entry.actorId)
        : null;
    // ADM-39 module = admin menu area (Maulik §103 #2), set at write time.
    const module = auditModuleOf(entry.target, entry.route);
    await this.auditModel.create([{ ...entry, actorId, module }], { session });
  }

  /**
   * §106: rows for exactly one target in the given modules, newest first.
   * Rows written before `module` existed (no field) come back too; the
   * service maps and filters them.
   */
  async findForTargetInModules(
    target: string,
    modules: readonly AuditModule[],
    page: { limit: number; before?: Date },
    /** §114 #2: only rows from these routes (Captain's history types). */
    route?: RegExp,
  ): Promise<MongoEntity<AdminAudit>[]> {
    const query: Record<string, unknown> = {
      target,
      $or: [{ module: { $in: [...modules] } }, { module: null }],
    };
    if (route) query.route = route;
    if (page.before) query.at = { $lt: page.before };
    return this.auditModel
      .find(query)
      .sort({ at: -1 })
      .limit(page.limit)
      .lean();
  }

  /**
   * Rows 20–21: ADM-17b Inbox notice rows whose recipients include this
   * user (`after.userIds`, Mongo user ids as strings), newest first.
   */
  async findInboxNoticesFor(
    userId: string,
    page: { limit: number; before?: Date },
  ): Promise<MongoEntity<AdminAudit>[]> {
    const query: Record<string, unknown> = {
      target: { $regex: `^${CAPTAIN_HISTORY_NOTICE_PREFIX}` },
      'after.userIds': userId,
    };
    if (page.before) query.at = { $lt: page.before };
    return this.auditModel
      .find(query)
      .sort({ at: -1 })
      .limit(page.limit)
      .lean();
  }

  /** Newest first, optionally for one target (e.g. `config:lobby.modes`). */
  async findRecent(
    filter: { target?: string; actorId?: string },
    limit: number,
  ): Promise<MongoEntity<AdminAudit>[]> {
    const query: Record<string, unknown> = {};
    if (filter.target) query.target = filter.target;
    if (filter.actorId && Types.ObjectId.isValid(filter.actorId)) {
      query.actorId = new Types.ObjectId(filter.actorId);
    }
    return this.auditModel.find(query).sort({ at: -1 }).limit(limit).lean();
  }
}
