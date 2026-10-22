// Copied from DriftGame backend/src/modules/inbox/schemas/inbox-message.schema.ts by `npm run config:sync`. Do not edit here.
/* eslint-disable */
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import {
  InboxCategory,
  InboxMessageType,
  InboxRetention,
  type InboxText,
  type InboxVar,
} from '../types/inbox.types';

/**
 * In-game Inbox (Notifications R16–R20, Architecture "In-game Inbox"): the
 * persistent record players can check. The Inbox write is the mandatory leg
 * of a transactional send; push is best-effort.
 */
@Schema({ collection: 'inbox_messages', timestamps: false, versionKey: false })
export class InboxMessage {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ type: String, enum: InboxMessageType, required: true })
  type: InboxMessageType;

  /** `${type}:${source_ref}`; unique per user (idempotent writer). */
  @Prop({ type: String, required: true })
  dedupeKey: string;

  @Prop({ type: String, default: null })
  template: string | null;

  @Prop({ type: String, enum: InboxCategory, required: true })
  category: InboxCategory;

  @Prop({ type: String, default: null })
  nt: string | null;

  @Prop({ type: SchemaTypes.Mixed, default: {} })
  vars: Record<string, InboxVar>;

  @Prop({ type: SchemaTypes.Mixed, default: null })
  text: InboxText | null;

  @Prop({ type: String, default: null })
  deeplink: string | null;

  @Prop({ type: String, enum: InboxRetention, required: true })
  retention: InboxRetention;

  @Prop({ type: Date, default: null })
  readAt: Date | null;

  @Prop({ type: Date, required: true })
  createdAt: Date;

  /** createdAt + 90 days for the 90-day class; null = kept for the account's life. */
  @Prop({ type: Date, default: null })
  expiresAt: Date | null;
}

export type InboxMessageDocument = HydratedDocument<InboxMessage>;

export const InboxMessageSchema = SchemaFactory.createForClass(InboxMessage);

InboxMessageSchema.index(
  { userId: 1, dedupeKey: 1 },
  { unique: true, name: 'userId_1_dedupeKey_1_unique' },
);
/** Newest first, cursor on _id. */
InboxMessageSchema.index({ userId: 1, _id: -1 }, { name: 'userId_1__id_-1' });
InboxMessageSchema.index(
  { userId: 1, readAt: 1 },
  { name: 'userId_1_readAt_1' },
);
/** Deletes 90-day messages at expiresAt; null (life) is never removed. */
InboxMessageSchema.index(
  { expiresAt: 1 },
  { name: 'expiresAt_1_ttl', expireAfterSeconds: 0 },
);
