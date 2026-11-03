import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

/**
 * Chat System R18: text is kept server-side 7–14 days so a report can be
 * reviewed with the original message. Members only ever see the filtered
 * copy; the original is stored here only when the filter changed it.
 */
export const CREW_CHAT_REVIEW_DAYS = 14;

@Schema({
  collection: 'crew-chat-originals',
  timestamps: { createdAt: true, updatedAt: false },
  versionKey: false,
})
export class CrewChatOriginal {
  @Prop({ type: SchemaTypes.ObjectId, required: true, unique: true })
  messageId: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'Crew', required: true })
  crewId: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', default: null, index: true })
  userId: Types.ObjectId | null;

  @Prop({ type: String, required: true })
  text: string;

  createdAt?: Date;
}

export type CrewChatOriginalDocument = HydratedDocument<CrewChatOriginal>;
export const CrewChatOriginalSchema =
  SchemaFactory.createForClass(CrewChatOriginal);

CrewChatOriginalSchema.index(
  { createdAt: 1 },
  {
    expireAfterSeconds: CREW_CHAT_REVIEW_DAYS * 24 * 60 * 60,
    name: 'crew_chat_original_ttl_14d',
  },
);
