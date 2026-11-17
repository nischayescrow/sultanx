import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

/** Crew Chat keeps the last 30 days (Chat System R8, Crew System R9). */
export const CREW_CHAT_RETENTION_DAYS = 30;

export enum CrewChatKind {
  TEXT = 'text',
  /** Old rows only: no new sticker messages (Chat System #3, #14). */
  STICKER = 'sticker',
}

/** One Crew Chat message as members see it (already filtered). */
@Schema({
  collection: 'crew-chat-messages',
  timestamps: { createdAt: true, updatedAt: false },
  versionKey: false,
})
export class CrewChatMessage {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Crew', required: true })
  crewId: Types.ObjectId;

  /** Sender; null once an anonymised account is deleted. */
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', default: null })
  userId: Types.ObjectId | null;

  @Prop({ type: String, enum: CrewChatKind, required: true })
  kind: CrewChatKind;

  /** Filtered text (R9); null for a sticker. */
  @Prop({ type: String, default: null })
  text: string | null;

  /** Old rows only: the sticker id they were sent with; null for text. */
  @Prop({ type: String, default: null })
  sticker: string | null;

  /** The filter masked at least one word. */
  @Prop({ type: Boolean, default: false })
  masked: boolean;

  createdAt?: Date;
}

export type CrewChatMessageDocument = HydratedDocument<CrewChatMessage>;
export const CrewChatMessageSchema =
  SchemaFactory.createForClass(CrewChatMessage);

CrewChatMessageSchema.index({ crewId: 1, createdAt: -1 });
CrewChatMessageSchema.index({ userId: 1 });
CrewChatMessageSchema.index(
  { createdAt: 1 },
  {
    expireAfterSeconds: CREW_CHAT_RETENTION_DAYS * 24 * 60 * 60,
    name: 'crew_chat_ttl_30d',
  },
);
