import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { ConfigEntryStatus } from '../types/config.types';

/**
 * One immutable version of a remote config key. A new payload is a new
 * version; only `status`, the activation fields and the LEAD approval
 * fields ever change.
 */
// minimize: false keeps an empty payload (`flags` = {}) instead of dropping it.
@Schema({ collection: 'config_entries', timestamps: true, minimize: false })
export class ConfigEntry {
  @Prop({ type: String, required: true })
  key: string;

  @Prop({ type: Number, required: true, min: 1 })
  version: number;

  @Prop({ type: String, enum: ConfigEntryStatus, required: true })
  status: ConfigEntryStatus;

  @Prop({ type: SchemaTypes.Mixed, required: true })
  payload: unknown;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', default: null })
  createdBy: Types.ObjectId | null;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', default: null })
  activatedBy: Types.ObjectId | null;

  /**
   * BF68 B2: the live version this draft was made from (0 = the registry
   * default). A draft can go live only while that version is still live;
   * null on a version stored before this field, which is not checked.
   */
  @Prop({ type: Number, default: null })
  baseVersion: number | null;

  @Prop({ type: Date, default: null })
  activatedAt: Date | null;

  @Prop({ type: Date, default: null })
  retiredAt: Date | null;

  @Prop({ type: String, default: null })
  reason: string | null;

  /** LEAD (or ADMIN) sign-off for changes that need it (T35, registry `approval`). */
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', default: null })
  approvedBy: Types.ObjectId | null;

  @Prop({ type: Date, default: null })
  approvedAt: Date | null;

  @Prop({ type: String, default: null })
  approvalReason: string | null;

  createdAt?: Date;
  updatedAt?: Date;
}

export type ConfigEntryDocument = HydratedDocument<ConfigEntry>;

export const ConfigEntrySchema = SchemaFactory.createForClass(ConfigEntry);

ConfigEntrySchema.index(
  { key: 1, version: 1 },
  { unique: true, name: 'key_1_version_1_unique' },
);
/** At most one active version per key, even if two activations race. */
ConfigEntrySchema.index(
  { key: 1 },
  {
    unique: true,
    name: 'key_1_active_unique',
    partialFilterExpression: { status: ConfigEntryStatus.ACTIVE },
  },
);
