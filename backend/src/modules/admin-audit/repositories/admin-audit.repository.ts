import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';
import { AdminAudit, AdminAuditDocument } from '../schemas/admin-audit.schema';
import type { AdminAuditEntry } from '../types/admin-audit.types';
import { MongoEntity } from '@/types/common.type';
import { auditModuleOf } from '../audit-module';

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
