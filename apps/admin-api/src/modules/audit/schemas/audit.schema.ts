import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { AuditOutcome, AuditSource } from '../types/audit.types';

/**
 * DriftGame's permanent `admin_audit_log`, written by both apps.
 * Append-only: no TTL, no update or delete path; the hooks below reject both.
 */
@Schema({ collection: 'admin_audit_log', timestamps: false, versionKey: false })
export class Audit {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', default: null })
  actorId: Types.ObjectId | null;

  @Prop({ type: String, required: true })
  role: string;

  @Prop({ type: String, enum: AuditSource, required: true })
  source: AuditSource;

  @Prop({ type: String, default: null })
  route: string | null;

  @Prop({ type: String, default: null })
  method: string | null;

  @Prop({ type: String, default: null })
  target: string | null;

  @Prop({ type: SchemaTypes.Mixed, default: null })
  before: unknown;

  @Prop({ type: SchemaTypes.Mixed, default: null })
  after: unknown;

  @Prop({ type: String, default: null })
  reason: string | null;

  /** ADM-39 admin menu area (Maulik §103 #2); older rows: none or a BF34b chip name. */
  @Prop({ type: String, default: null })
  module?: string | null;

  @Prop({ type: String, enum: AuditOutcome, required: true })
  outcome: AuditOutcome;

  @Prop({ type: String, default: null })
  error: string | null;

  @Prop({ type: SchemaTypes.Mixed, default: null })
  params: Record<string, unknown> | null;

  @Prop({ type: SchemaTypes.Mixed, default: null })
  query: Record<string, unknown> | null;

  @Prop({ type: String, default: null })
  ip: string | null;

  @Prop({ type: Date, required: true })
  at: Date;
}

export type AuditDocument = HydratedDocument<Audit>;

export const AuditSchema = SchemaFactory.createForClass(Audit);

AuditSchema.index({ at: -1 });
AuditSchema.index({ actorId: 1, at: -1 });
AuditSchema.index({ target: 1, at: -1 });
// ADM-39 module chip runs on the server over all rows (Maulik §105 #10).
AuditSchema.index({ module: 1, at: -1 });

const APPEND_ONLY_ERROR = 'admin_audit_log is append-only';

AuditSchema.pre(
  [
    'updateOne',
    'updateMany',
    'findOneAndUpdate',
    'replaceOne',
    'findOneAndReplace',
    'deleteOne',
    'deleteMany',
    'findOneAndDelete',
  ],
  function () {
    throw new Error(APPEND_ONLY_ERROR);
  },
);

AuditSchema.pre('save', function () {
  if (!this.isNew) {
    throw new Error(APPEND_ONLY_ERROR);
  }
});
