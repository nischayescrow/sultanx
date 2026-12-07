import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import {
  NotifCategory,
  SendOutcome,
  SuppressReason,
} from '../types/notif.types';

export const SEND_LOG_RETENTION_DAYS = 180;

/**
 * One row per attempted push (Data Model `send_log`): sent, failed,
 * deferred and suppressed (with the reason). `sendKey` = user + NT +
 * trigger_ref is THE dedupe key: `claimKey` carries it on the one row that
 * may send, behind a unique sparse index, so retries and scheduler overlap
 * send once. Kept 180 days.
 */
@Schema({ collection: 'notif_send_log', timestamps: false, versionKey: false })
export class SendLog {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ type: String, required: true })
  nt: string;

  @Prop({ type: String, default: null })
  variant: string | null;

  @Prop({ type: String, enum: NotifCategory, required: true })
  category: NotifCategory;

  @Prop({ type: SchemaTypes.ObjectId, default: null })
  campaignId: Types.ObjectId | null;

  @Prop({ type: SchemaTypes.ObjectId, default: null })
  templateId: Types.ObjectId | null;

  @Prop({ type: String, required: true })
  triggerRef: string;

  @Prop({ type: String, required: true })
  sendKey: string;

  /** Set (= sendKey) only on the row allowed to send. */
  @Prop({ type: String, default: undefined })
  claimKey?: string;

  @Prop({ type: String, enum: SendOutcome, required: true })
  outcome: SendOutcome;

  @Prop({ type: String, enum: SuppressReason, default: null })
  suppressReason: SuppressReason | null;

  /** Transactional (outside caps). */
  @Prop({ type: Boolean, default: false })
  capExempt: boolean;

  @Prop({ type: Number, required: true })
  priorityBand: number;

  @Prop({ type: Boolean, default: false })
  isTest: boolean;

  /** Rendered copy (SET-07 shows the last message per category). */
  @Prop({ type: String, default: null })
  title: string | null;

  @Prop({ type: String, default: null })
  body: string | null;

  @Prop({ type: Number, default: 0 })
  tokens: number;

  @Prop({ type: Number, default: 0 })
  delivered: number;

  @Prop({ type: [String], default: [] })
  errorCodes: string[];

  @Prop({ type: Number, default: 0 })
  attempts: number;

  /** Captain's local minute of day when it went out (quiet-hour violation check). */
  @Prop({ type: Number, default: null })
  localMinute: number | null;

  /** Deferred sends: when they go. */
  @Prop({ type: Date, default: null })
  deferredUntil: Date | null;

  @Prop({ type: Date, required: true })
  at: Date;
}

export type SendLogDocument = HydratedDocument<SendLog>;

export const SendLogSchema = SchemaFactory.createForClass(SendLog);

SendLogSchema.index(
  { claimKey: 1 },
  { unique: true, sparse: true, name: 'claimKey_1_unique' },
);
SendLogSchema.index({ userId: 1, at: -1 }, { name: 'userId_1_at_-1' });
SendLogSchema.index(
  { userId: 1, category: 1, at: -1 },
  { name: 'userId_1_category_1_at_-1' },
);
SendLogSchema.index(
  { campaignId: 1, outcome: 1 },
  { name: 'campaignId_1_outcome_1' },
);
SendLogSchema.index(
  { suppressReason: 1, at: -1 },
  { name: 'suppressReason_1_at_-1' },
);
SendLogSchema.index(
  { at: 1 },
  {
    expireAfterSeconds: SEND_LOG_RETENTION_DAYS * 24 * 60 * 60,
    name: 'at_1_ttl_180d',
  },
);
