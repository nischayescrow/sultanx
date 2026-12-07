import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

@Schema({ _id: false })
export class PinnedVersion {
  @Prop({ type: String, required: true })
  key: string;

  @Prop({ type: Number, required: true })
  version: number;
}

const PinnedVersionSchema = SchemaFactory.createForClass(PinnedVersion);

/**
 * Immutable set of config versions pinned by a match (`snapshot_id` in the
 * ticket claims). The id is derived from the versions, so equal sets share it.
 */
@Schema({
  collection: 'config_snapshots',
  timestamps: { createdAt: true, updatedAt: false },
})
export class ConfigSnapshot {
  @Prop({ type: String, required: true })
  _id: string;

  @Prop({ type: [PinnedVersionSchema], required: true })
  versions: PinnedVersion[];

  createdAt?: Date;
}

export type ConfigSnapshotDocument = HydratedDocument<ConfigSnapshot>;

export const ConfigSnapshotSchema =
  SchemaFactory.createForClass(ConfigSnapshot);
