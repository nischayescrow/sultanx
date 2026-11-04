import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { AttachmentKind } from '../types/support.types';

/**
 * A ticket's optional screenshot (rule 5) or client log, kept apart from the
 * ticket so queue reads stay small. At most one of each kind per ticket.
 */
@Schema({ collection: 'support_attachments', timestamps: true })
export class SupportAttachment {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'SupportTicket', required: true })
  ticketId: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ type: String, enum: AttachmentKind, required: true })
  kind: AttachmentKind;

  @Prop({ type: String, required: true })
  mime: string;

  @Prop({ type: Buffer, required: true })
  data: Buffer;

  @Prop({ type: Number, required: true })
  bytes: number;

  createdAt?: Date;
  updatedAt?: Date;
}

export type SupportAttachmentDocument = HydratedDocument<SupportAttachment>;
export const SupportAttachmentSchema =
  SchemaFactory.createForClass(SupportAttachment);

SupportAttachmentSchema.index(
  { ticketId: 1, kind: 1 },
  { unique: true, name: 'ticket_kind_unique' },
);
SupportAttachmentSchema.index({ userId: 1 }, { name: 'user_1' });
