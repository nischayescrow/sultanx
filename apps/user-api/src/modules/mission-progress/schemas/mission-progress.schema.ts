import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import {
  MissionProgressStatus,
  MissionType,
} from '../../mission/types/mission.type';

@Schema({ _id: false })
export class MissionProgressItem {
  /** Catalog missionId (numeric). */
  @Prop({ type: Number, required: true })
  missionId: number;

  @Prop({ type: String, enum: MissionType, required: true })
  type: MissionType;

  /** Progress toward mission target. */
  @Prop({ type: Number, default: 0, min: 0 })
  count: number;

  /** Extra state (e.g. win streak for SR6). */
  @Prop({ type: Number, default: 0, min: 0 })
  stateCount: number;

  /** Lifecycle: LOCKED → ACTIVE → COMPLETED → CLAIMED → EXPIRED */
  @Prop({
    type: String,
    enum: MissionProgressStatus,
    default: MissionProgressStatus.ACTIVE,
  })
  status: MissionProgressStatus;

  /** When the mission reward was claimed. */
  @Prop({ type: Date, default: null })
  claimedAt: Date | null;

  /** Audit link to the reward GameDataTrxn created on claim. */
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'GameDataTrxn',
    default: null,
  })
  gameDataTrnxId: Types.ObjectId | null;
}

export const MissionProgressItemSchema =
  SchemaFactory.createForClass(MissionProgressItem);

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

  /** Numeric season id (matches Season.seasonId). */
  @Prop({ type: Number, required: true, index: true })
  seasonId: number;

  @Prop({ type: [MissionProgressItemSchema], default: [] })
  progress: MissionProgressItem[];

  createdAt?: Date;
  updatedAt?: Date;
}

export type MissionProgressDocument = HydratedDocument<MissionProgress>;
export const MissionProgressSchema =
  SchemaFactory.createForClass(MissionProgress);

MissionProgressSchema.index({ userId: 1, seasonId: 1 }, { unique: true });
