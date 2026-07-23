import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { MissionProgressStatus } from '../../mission/types/mission.type';

@Schema({
  collection: 'mission-progress',
  timestamps: true,
})
export class MissionProgress {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  })
  userId: Types.ObjectId;

  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'Mission',
    required: true,
    index: true,
  })
  missionId: Types.ObjectId;

  @Prop({ type: Number, default: 0, min: 0 })
  progress: number;

  @Prop({ type: Number, default: 0, min: 0 })
  currentStreak: number;

  @Prop({
    type: String,
    enum: MissionProgressStatus,
    default: MissionProgressStatus.ACTIVE,
    index: true,
  })
  status: MissionProgressStatus;

  @Prop({ type: Date, default: null })
  completedAt: Date | null;

  @Prop({ type: Date, default: null })
  claimedAt: Date | null;

  createdAt?: Date;
  updatedAt?: Date;
}

export type MissionProgressDocument = HydratedDocument<MissionProgress>;
export const MissionProgressSchema =
  SchemaFactory.createForClass(MissionProgress);

MissionProgressSchema.index({ userId: 1, missionId: 1 }, { unique: true });
MissionProgressSchema.index({ userId: 1, status: 1 });
