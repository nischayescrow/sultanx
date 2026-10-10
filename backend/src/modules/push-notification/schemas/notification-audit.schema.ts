import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

@Schema({
  collection: 'notification-audit',
  timestamps: { createdAt: true, updatedAt: false },
})
export class NotificationAudit {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  actor: Types.ObjectId;

  @Prop({ type: String, required: true })
  action: string;

  @Prop({ type: String, required: true })
  objectType: string;

  @Prop({ type: String, required: true })
  objectId: string;

  @Prop({ type: SchemaTypes.Mixed, default: null })
  before: Record<string, unknown> | null;

  @Prop({ type: SchemaTypes.Mixed, default: null })
  after: Record<string, unknown> | null;

  createdAt?: Date;
}

export type NotificationAuditDocument = HydratedDocument<NotificationAudit>;
export const NotificationAuditSchema =
  SchemaFactory.createForClass(NotificationAudit);

NotificationAuditSchema.index({ createdAt: -1 });
NotificationAuditSchema.index({ actor: 1, createdAt: -1 });
NotificationAuditSchema.index({ action: 1, createdAt: -1 });
