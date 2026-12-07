import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

/**
 * DriftGame's `mission-progress` (one row per player and season). The admin
 * only reads it for player lookup and removes it with the account, so only the
 * keys are typed; `progress` keeps DriftGame's item shape as-is.
 */
@Schema({ collection: 'mission-progress', timestamps: true, strict: false })
export class MissionProgress {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  })
  userId: Types.ObjectId;

  @Prop({ type: Number, required: true, index: true })
  seasonId: number;

  @Prop({ type: [SchemaTypes.Mixed], default: [] })
  progress: Record<string, unknown>[];
}

export type MissionProgressDocument = HydratedDocument<MissionProgress>;

export const MissionProgressSchema =
  SchemaFactory.createForClass(MissionProgress);

MissionProgressSchema.index({ userId: 1, seasonId: 1 }, { unique: true });
