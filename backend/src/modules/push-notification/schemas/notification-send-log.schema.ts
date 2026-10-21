import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export const SEND_SKIP_REASONS = [
  'cap',
  'quiet-hours',
  'opt-out',
  'duplicate',
  'kill-switch',
  'ramadan',
  'holdout',
  'collision',
] as const;

export type SendSkipReason = (typeof SEND_SKIP_REASONS)[number];

@Schema({
  collection: 'notification-send-log',
  timestamps: { createdAt: true, updatedAt: false },
})
export class NotificationSendLog {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ type: String, required: true })
  playerId: string;

  @Prop({ type: String, default: null })
  ntId: string | null;

  @Prop({ type: String, default: null })
  category: string | null;

  @Prop({ type: String, default: 'Push' })
  channel: string;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'NotificationCampaign', required: true })
  campaignId: Types.ObjectId;

  @Prop({ type: String, enum: ['sent', 'failed', 'skipped'], required: true })
  outcome: 'sent' | 'failed' | 'skipped';

  @Prop({ type: String, default: null })
  skipReason: SendSkipReason | null;

  @Prop({ type: String, default: null })
  firebaseCode: string | null;

  @Prop({ type: Boolean, default: false })
  capExempt: boolean;

  @Prop({ type: Boolean, default: false })
  isTest: boolean;

  @Prop({ type: Date, required: true })
  at: Date;

  createdAt?: Date;
}

export type NotificationSendLogDocument = HydratedDocument<NotificationSendLog>;
export const NotificationSendLogSchema =
  SchemaFactory.createForClass(NotificationSendLog);

NotificationSendLogSchema.index({ userId: 1, at: -1 });
NotificationSendLogSchema.index({ userId: 1, ntId: 1, at: -1 });
NotificationSendLogSchema.index({ campaignId: 1, outcome: 1 });
NotificationSendLogSchema.index({ skipReason: 1, at: -1 });
/** Notifications › Data Model: send_log is kept 180 days, then aggregated. */
NotificationSendLogSchema.index(
  { at: 1 },
  { expireAfterSeconds: 180 * 24 * 60 * 60, name: 'at_ttl_180d' },
);
