import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  NotificationAudit,
  NotificationAuditDocument,
} from '../schemas/notification-audit.schema';

@Injectable()
export class NotificationAuditRepository {
  constructor(
    @InjectModel(NotificationAudit.name)
    private readonly auditModel: Model<NotificationAuditDocument>,
  ) {}

  async create(entry: {
    actor: string;
    action: string;
    objectType: string;
    objectId: string;
    before: Record<string, unknown> | null;
    after: Record<string, unknown> | null;
  }): Promise<void> {
    await this.auditModel.create({
      actor: new Types.ObjectId(entry.actor),
      action: entry.action,
      objectType: entry.objectType,
      objectId: entry.objectId,
      before: entry.before,
      after: entry.after,
    });
  }

  async search(filter: {
    actorIds?: string[];
    action?: string;
    limit: number;
    page: number;
  }): Promise<{ data: AuditRecord[]; total: number }> {
    const query = this.query(filter);
    const [data, total] = await Promise.all([
      this.auditModel
        .find(query)
        .sort({ createdAt: -1, _id: -1 })
        .skip(filter.page * filter.limit)
        .limit(filter.limit)
        .lean<AuditRecord[]>(),
      this.auditModel.countDocuments(query),
    ]);
    return { data, total };
  }

  async export(filter: {
    actorIds?: string[];
    action?: string;
    limit: number;
  }): Promise<AuditRecord[]> {
    return this.auditModel
      .find(this.query(filter))
      .sort({ createdAt: -1, _id: -1 })
      .limit(filter.limit)
      .lean<AuditRecord[]>();
  }

  private query(filter: { actorIds?: string[]; action?: string }) {
    const query: Record<string, unknown> = {};
    if (filter.actorIds) {
      query.actor = {
        $in: filter.actorIds.map((id) => new Types.ObjectId(id)),
      };
    }
    if (filter.action) query.action = filter.action;
    return query;
  }
}

export type AuditRecord = NotificationAudit & {
  _id: Types.ObjectId;
  createdAt?: Date;
};
