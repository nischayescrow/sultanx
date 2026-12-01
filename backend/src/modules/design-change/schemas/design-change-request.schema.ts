import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

/**
 * BF34b NEW-6 (Ashish 2026-11-30 #5): a "Propose a design change" request
 * from ADM-45. It goes to Ashish (admin list + email) and never edits the
 * GDD or any config. Rows are never edited.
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
