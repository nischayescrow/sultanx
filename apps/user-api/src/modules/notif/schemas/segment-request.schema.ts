import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

/**
 * ADM-27 board: Requested / In build / Live (Maulik §108 #7) / Rejected
 * (Maulik §109, Ashish §68: ADMIN only, reason required).
 */
export const SEGMENT_REQUEST_STATUSES = [
  'requested',
  'in_build',
  'live',
  'rejected',
] as const;
export type SegmentRequestStatus = (typeof SEGMENT_REQUEST_STATUSES)[number];

/**
 * BF34b NEW-15 · Notifications › Segments "Request new segment (ticket to
 * analytics)". Stored and emailed to the analytics role; the segment
 * library itself never changes from the panel. Only the status (and the
 * library segment id it waits for) changes after filing (Maulik §108 #7).
 */
@Schema({
  collection: 'notif_segment_requests',
  timestamps: { createdAt: true, updatedAt: false },
  versionKey: false,
})
export class SegmentRequest {
  /** 1, 2, 3 … shown as SRQ-0001. */
  @Prop({ type: Number, required: true })
  requestNo: number;

  @Prop({ type: String, required: true, maxlength: 80 })
  name: string;

  @Prop({ type: String, required: true, maxlength: 500 })
  logic: string;

  /** Which sends / NT ids would use it. */
  @Prop({ type: String, default: null, maxlength: 200 })
  use: string | null;

  @Prop({ type: String, required: true, maxlength: 500 })
  reason: string;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', default: null })
  requesterId: Types.ObjectId | null;

  @Prop({ type: String, required: true })
  requesterRole: string;

  /** Email outcome (`MailSendResult`). */
  @Prop({ type: String, default: null })
  mailResult: string | null;

  /** Rows filed before §108 #7 have none: read as `requested`. */
  @Prop({ type: String, enum: SEGMENT_REQUEST_STATUSES, default: 'requested' })
  status?: SegmentRequestStatus;

  /**
   * The library segment id (e.g. `SG-17`) set when the request goes In
   * build; the request turns Live when that id shows in the segment library.
   */
  @Prop({ type: String, default: null })
  segmentId?: string | null;

  @Prop({ type: Date, default: null })
  statusAt?: Date | null;

  /** Maulik §109: why ADMIN rejected it (required for Rejected). */
  @Prop({ type: String, default: null, maxlength: 500 })
  rejectReason?: string | null;

  createdAt?: Date;
}

export type SegmentRequestDocument = HydratedDocument<SegmentRequest>;
export const SegmentRequestSchema =
  SchemaFactory.createForClass(SegmentRequest);
SegmentRequestSchema.index(
  { requestNo: 1 },
  { unique: true, name: 'requestNo_unique' },
);
