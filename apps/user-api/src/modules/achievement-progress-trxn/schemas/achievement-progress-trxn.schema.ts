import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { AchievementTaskKey } from '@/modules/achievement/types/achievement.type';

/**
 * One row per newly unlocked achievement tier.
 * gameDataTrnxId null means the reward has not been granted yet.
 */
@Schema({
  collection: 'achievement-progress-trxn',
  timestamps: true,
})
export class AchievementProgressTrxn {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  })
  userId: Types.ObjectId;

  @Prop({ type: String, enum: AchievementTaskKey, required: true })
  taskKey: AchievementTaskKey;

  @Prop({ type: Number, required: true, min: 1 })
  tier: number;

  @Prop({ type: Number, required: true, min: 1 })
  requiredAmount: number;

  /** Task counter at the moment this tier unlocked. */
  @Prop({ type: Number, required: true, min: 0 })
  progressValue: number;

  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'GameData',
    required: true,
  })
  rewardId: Types.ObjectId;

  /** Null means the reward grant has not been written. */
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'GameDataTrxn',
    default: null,
  })
  gameDataTrnxId: Types.ObjectId | null;

  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'MatchHistory',
    default: null,
  })
  matchId: Types.ObjectId | null;

  @Prop({ type: Date, required: true })
  unlockedAt: Date;

  /** Player has seen the achievement-unlock popup. */
  @Prop({ type: Boolean, required: true, default: false })
  acked: boolean;

  createdAt?: Date;
  updatedAt?: Date;
}

export type AchievementProgressTrxnDocument =
  HydratedDocument<AchievementProgressTrxn>;

export const AchievementProgressTrxnSchema = SchemaFactory.createForClass(
  AchievementProgressTrxn,
);

AchievementProgressTrxnSchema.index(
  { userId: 1, taskKey: 1, tier: 1 },
  { unique: true, name: 'achievement_progress_trxn_user_task_tier_unique' },
);

AchievementProgressTrxnSchema.index(
  { userId: 1, acked: 1 },
  { name: 'achievement_progress_trxn_user_acked' },
);
