import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

/**
 * BF34b NEW-15 · Notifications › Segments "Request new segment (ticket to
 * analytics)". Stored and emailed to the analytics role; the segment
 * library itself never changes from the panel. Rows are never edited.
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

  createdAt?: Date;
}

export type SegmentRequestDocument = HydratedDocument<SegmentRequest>;
export const SegmentRequestSchema =
  SchemaFactory.createForClass(SegmentRequest);
SegmentRequestSchema.index(
  { requestNo: 1 },
  { unique: true, name: 'requestNo_unique' },
);
