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
}
