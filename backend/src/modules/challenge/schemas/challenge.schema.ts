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
  LONGEST_DRIFT_TIME = 'longestDriftTime',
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

  @Prop({ type: Number, required: true, min: 0, default: 0 })
  firstXp: number;

  @Prop({ type: Number, required: true, min: 0, default: 0 })
  secondXp: number;

  @Prop({ type: Number, required: true, min: 0, default: 0 })
  thirdXp: number;

  /** Challenge race duration in seconds. */
  @Prop({ type: Number, required: true, min: 1 })
  duration: number;

  /** Interval between challenge popups in seconds. */
  @Prop({ type: Number, required: true, min: 1 })
  intervalTime: number;

  /** Extensible bag for future Unity/admin fields without schema churn. */
  @Prop({ type: SchemaTypes.Mixed, required: true, default: {} })
  metaData: Record<string, any>;

  createdAt?: Date;
  updatedAt?: Date;
}

export type ChallengeDocument = HydratedDocument<Challenge>;

export const ChallengeSchema = SchemaFactory.createForClass(Challenge);

ChallengeSchema.index({ gameMode: 1, status: 1 });
