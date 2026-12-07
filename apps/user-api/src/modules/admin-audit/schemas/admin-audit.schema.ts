import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { AUDIT_MODULES, type AuditModule } from '../audit-module';
import {
  AdminAuditOutcome,
  AdminAuditSource,
} from '../types/admin-audit.types';
import type { AdminAuditRole } from '../types/admin-audit.types';

/**
 * Permanent admin audit log (Handoff D6, LC-R9–R11). Append-only: no TTL index,
 * no update or delete path; the schema hooks below reject both.
 */
@Schema({ collection: 'admin_audit_log', timestamps: false, versionKey: false })
export class AdminAudit {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', default: null })
  actorId: Types.ObjectId | null;

  @Prop({ type: String, required: true })
  role: AdminAuditRole;

  @Prop({ type: String, enum: AdminAuditSource, required: true })
  source: AdminAuditSource;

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

  @Prop({ type: String, enum: AdminAuditOutcome, required: true })
  outcome: AdminAuditOutcome;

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

  /**
   * ADM-39 admin menu area (`auditModuleOf`, Maulik §103 #2). Older rows may
   * lack it or hold a BF34b chip name; readers map those by target / route.
   */
  @Prop({ type: String, enum: AUDIT_MODULES })
  module?: AuditModule | null;
}

export type AdminAuditDocument = HydratedDocument<AdminAudit>;

export const AdminAuditSchema = SchemaFactory.createForClass(AdminAudit);

AdminAuditSchema.index({ at: -1 });
AdminAuditSchema.index({ actorId: 1, at: -1 });
AdminAuditSchema.index({ target: 1, at: -1 });
AdminAuditSchema.index({ module: 1, at: -1 });

const APPEND_ONLY_ERROR = 'admin_audit_log is append-only';

AdminAuditSchema.pre(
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

AdminAuditSchema.pre('save', function () {
  if (!this.isNew) {
    throw new Error(APPEND_ONLY_ERROR);
  }
});
