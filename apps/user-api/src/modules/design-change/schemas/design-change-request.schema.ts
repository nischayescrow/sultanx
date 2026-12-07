import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

/**
 * Ashish 2026-12-01 row 12: Submitted → In review → Accepted (GDD updated) /
 * Rejected (reason required) / Parked. Rows written before have no status
 * and read as `submitted`.
 */
export const DESIGN_CHANGE_STATUSES = [
  'submitted',
  'in_review',
  'accepted',
  'rejected',
  'parked',
] as const;
export type DesignChangeStatus = (typeof DESIGN_CHANGE_STATUSES)[number];

/**
 * BF34b NEW-6 (Ashish 2026-11-30 #5): a "Propose a design change" request
 * from ADM-45. It goes to Ashish (admin list + email) and never edits the
 * GDD or any config. Only the status fields change after it is filed.
 */
@Schema({
  collection: 'design_change_requests',
  timestamps: { createdAt: true, updatedAt: false },
  versionKey: false,
})
export class DesignChangeRequest {
  /** 1, 2, 3 … shown as DCR-0001. */
  @Prop({ type: Number, required: true })
  requestNo: number;

  @Prop({ type: String, required: true, maxlength: 120 })
  gddDoc: string;

  @Prop({ type: String, required: true, maxlength: 200 })
  gddRule: string;

  @Prop({ type: String, required: true, maxlength: 2000 })
  change: string;

  @Prop({ type: String, required: true, maxlength: 1000 })
  reason: string;

  /** The admin page it came from, e.g. ADM-45. */
  @Prop({ type: String, default: null, maxlength: 20 })
  sourcePage: string | null;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', default: null })
  proposerId: Types.ObjectId | null;

  @Prop({ type: String, required: true })
  proposerRole: string;

  /** Email outcome (`MailSendResult`). */
  @Prop({ type: String, default: null })
  mailResult: string | null;

  @Prop({ type: String, enum: DESIGN_CHANGE_STATUSES, default: 'submitted' })
  status?: DesignChangeStatus;

  /** Reason given with the last status change (required for Rejected). */
  @Prop({ type: String, default: null, maxlength: 1000 })
  statusReason?: string | null;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', default: null })
  statusBy?: Types.ObjectId | null;

  @Prop({ type: Date, default: null })
  statusAt?: Date | null;

  createdAt?: Date;
}

export type DesignChangeRequestDocument = HydratedDocument<DesignChangeRequest>;
export const DesignChangeRequestSchema =
  SchemaFactory.createForClass(DesignChangeRequest);
DesignChangeRequestSchema.index(
  { requestNo: 1 },
  { unique: true, name: 'requestNo_unique' },
);
DesignChangeRequestSchema.index({ createdAt: -1 }, { name: 'createdAt_desc' });
