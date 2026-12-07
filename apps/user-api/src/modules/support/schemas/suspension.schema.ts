import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import {
  SUSPENSION_REASONS,
  type SuspensionReason,
  SuspensionStatus,
} from '../types/support.types';

/**
 * An account suspension from the moderation queue (ADM-18b Suspend; Customer
 * Support rules 11–15). While active the account is BLOCKED and sign-in shows
 * APP-12. A temporary one ends at `endsAt`; null = permanent.
 */
@Schema({ collection: 'suspensions', timestamps: true })
export class Suspension {
  /** `SX-BAN-30917`: the SET-17 "Case", and the appeal's ticket number. */
  @Prop({ type: String, required: true })
  caseNo: string;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  /**
   * Reason category shown on APP-12 (rule 11): the report reason, or `other`
   * for a ban made without one (rule 17).
   */
  @Prop({ type: String, enum: [...SUSPENSION_REASONS], required: true })
  reason: SuspensionReason;

  /** The ADM-18 case this came from. */
  @Prop({ type: SchemaTypes.ObjectId, ref: 'ReportCase', default: null })
  caseId: Types.ObjectId | null;

  @Prop({ type: Date, required: true })
  startsAt: Date;

  @Prop({ type: Date, default: null })
  endsAt: Date | null;

  @Prop({ type: Number, default: null })
  durationDays: number | null;

  @Prop({
    type: String,
    enum: SuspensionStatus,
    default: SuspensionStatus.ACTIVE,
  })
  status: SuspensionStatus;

  /** The staff account; null when the server made it (a ban with no case, rule 17). */
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', default: null })
  createdBy: Types.ObjectId | null;

  @Prop({ type: String, default: null, maxlength: 1000 })
  note: string | null;

  /** Rule 15: set once, by the one appeal. */
  @Prop({ type: SchemaTypes.ObjectId, ref: 'SupportTicket', default: null })
  appealTicketId: Types.ObjectId | null;

  @Prop({ type: Date, default: null })
  liftedAt: Date | null;

  /** BF34a #12: the anti-cheat flags an ADM-19b Suspend came from. */
  @Prop({ type: [SchemaTypes.ObjectId], ref: 'AntiCheatFlag', default: [] })
  flagIds: Types.ObjectId[];

  createdAt?: Date;
  updatedAt?: Date;
}

export type SuspensionDocument = HydratedDocument<Suspension>;
export const SuspensionSchema = SchemaFactory.createForClass(Suspension);

SuspensionSchema.index({ caseNo: 1 }, { unique: true, name: 'case_no_unique' });
/** At most one active suspension per account. */
SuspensionSchema.index(
  { userId: 1 },
  {
    unique: true,
    partialFilterExpression: { status: SuspensionStatus.ACTIVE },
    name: 'one_active_per_user',
  },
);
SuspensionSchema.index({ userId: 1, startsAt: -1 }, { name: 'user_history' });
/** Expiry sweep. */
SuspensionSchema.index({ status: 1, endsAt: 1 }, { name: 'status_ends' });
