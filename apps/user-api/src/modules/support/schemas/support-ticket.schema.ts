import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import {
  TicketAuthor,
  TicketCategory,
  TicketSla,
  TicketSource,
  TicketStatus,
} from '../types/support.types';

/** One line of the SET-16d thread ("You" / "Sultan X Support"). */
@Schema({ _id: false })
export class TicketMessage {
  @Prop({ type: String, enum: TicketAuthor, required: true })
  from: TicketAuthor;

  @Prop({ type: String, required: true, maxlength: 2000 })
  text: string;

  /** Staff account that replied; null on player lines. */
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', default: null })
  staffId: Types.ObjectId | null;

  @Prop({ type: Date, required: true })
  at: Date;
}
const TicketMessageSchema = SchemaFactory.createForClass(TicketMessage);

/**
 * A support ticket (Customer Support rules 5–7, 12; SET-16c/17/18, ADM-20/21).
 * In-house only (rule 16). Appeals are tickets with `source: appeal` and the
 * suspension they contest.
 */
@Schema({ collection: 'support_tickets', timestamps: true })
export class SupportTicket {
  /** `SX-10483`, or `SX-BAN-30917` for an appeal. */
  @Prop({ type: String, required: true })
  ticketNo: string;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ type: String, enum: TicketCategory, required: true })
  category: TicketCategory;

  @Prop({ type: String, enum: TicketSource, required: true })
  source: TicketSource;

  @Prop({ type: String, enum: TicketStatus, default: TicketStatus.OPEN })
  status: TicketStatus;

  @Prop({ type: String, enum: TicketSla, required: true })
  sla: TicketSla;

  @Prop({ type: Number, required: true })
  slaHours: number;

  @Prop({ type: Date, required: true })
  dueAt: Date;

  /** First line of the description; SET-16d / ADM-21a title. */
  @Prop({ type: String, required: true, maxlength: 80 })
  title: string;

  @Prop({ type: String, required: true, maxlength: 1000 })
  description: string;

  @Prop({
    type: {
      device: { type: String, maxlength: 80 },
      os: { type: String, maxlength: 80 },
      appVersion: { type: String, maxlength: 32 },
    },
    _id: false,
    required: true,
  })
  device: { device: string; os: string; appVersion: string };

  @Prop({
    type: {
      matchId: { type: String, default: null },
      orderId: { type: String, default: null },
      item: { type: String, default: null },
    },
    _id: false,
    default: () => ({ matchId: null, orderId: null, item: null }),
  })
  context: {
    matchId: string | null;
    orderId: string | null;
    item: string | null;
  };

  @Prop({ type: SchemaTypes.ObjectId, ref: 'Suspension', default: null })
  suspensionId: Types.ObjectId | null;

  @Prop({ type: [TicketMessageSchema], default: [] })
  messages: TicketMessage[];

  @Prop({ type: String, default: null })
  decision: string | null;

  createdAt?: Date;
  updatedAt?: Date;
}

export type SupportTicketDocument = HydratedDocument<SupportTicket>;
export const SupportTicketSchema = SchemaFactory.createForClass(SupportTicket);

SupportTicketSchema.index(
  { ticketNo: 1 },
  { unique: true, name: 'ticket_no_unique' },
);
/** SET-16d: a Captain's tickets, newest first. */
SupportTicketSchema.index(
  { userId: 1, createdAt: -1 },
  { name: 'user_newest' },
);
/** ADM-21a queue and KPIs. */
SupportTicketSchema.index(
  { status: 1, category: 1, dueAt: 1 },
  { name: 'queue_status_category_due' },
);
/** Rule 15: one appeal per suspension. */
SupportTicketSchema.index(
  { suspensionId: 1 },
  {
    unique: true,
    partialFilterExpression: { source: TicketSource.APPEAL },
    name: 'one_appeal_per_suspension',
  },
);
