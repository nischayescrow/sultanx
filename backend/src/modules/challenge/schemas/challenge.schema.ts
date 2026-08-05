import { LocalizedText } from '@/modules/localization/schema/localizedText.schema';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export enum ChallengeStatus {
  ACTIVE = 'active',
  INACTIVE = 'inactive',
}

/** Metric used to rank players in a FreeToPlay challenge race. */
export enum ChallengeMetric {
  HIGHEST_DRIFT_SCORE = 'highestDriftScore',
  LONGEST_DRIFT_TIME_SEC = 'longestDriftTimeSec',
}

@Schema({
  collection: 'challenges',
  timestamps: true,
})
export class Challenge {
  /** Stable machine id for Unity / analytics. Immutable after create. */
  @Prop({ type: String, required: true, unique: true, trim: true })
  code: string;

  @Prop({ type: LocalizedText, required: true })
  name: LocalizedText;

  @Prop({ type: LocalizedText, required: false, default: null })
  description?: LocalizedText | null;

  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'GameMode',
    required: true,
    index: true,
  })
  gameMode: Types.ObjectId;

  @Prop({
    type: String,
    enum: ChallengeStatus,
    required: true,
    default: ChallengeStatus.INACTIVE,
  })
  status: ChallengeStatus;

  @Prop({ type: String, enum: ChallengeMetric, required: true })
  metric: ChallengeMetric;

  /** Unity / client icon asset id for this challenge. */
  @Prop({ type: Number, required: true, min: 0 })
  iconId: number;

  @Prop({ type: Number, required: true, min: 0, default: 0 })
  winExp: number;

  @Prop({ type: Number, required: true, min: 0, default: 0 })
  lossExp: number;

  @Prop({ type: Number, required: true, min: 0, default: 0 })
  drawExp: number;

  /** Max XP awarded from this challenge instance/result. */
  @Prop({ type: Number, required: true, min: 0 })
  maxXpPerMatch: number;

  /** Extensible bag for future Unity/admin fields without schema churn. */
  @Prop({ type: SchemaTypes.Mixed, required: true, default: {} })
  metaData: Record<string, any>;

  createdAt?: Date;
  updatedAt?: Date;
}

export type ChallengeDocument = HydratedDocument<Challenge>;

export const ChallengeSchema = SchemaFactory.createForClass(Challenge);

ChallengeSchema.index({ gameMode: 1, status: 1 });
