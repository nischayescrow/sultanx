import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import {
  ACHIEVEMENT_TASK_KEYS,
  AchievementTaskKey,
} from '@/modules/achievement/types/achievement.type';

@Schema({ _id: false })
export class AchievementTaskProgress {
  @Prop({ type: Number, default: 0, min: 0 })
  value: number;

  @Prop({ type: [Number], default: [] })
  unlockedTiers: number[];

  /** Keys are tier numbers as strings ("1"…"5"). */
  @Prop({ type: SchemaTypes.Mixed, default: {} })
  unlockedAt: Record<string, Date>;
}

export const AchievementTaskProgressSchema = SchemaFactory.createForClass(
  AchievementTaskProgress,
);

function emptyTaskProgress(): AchievementTaskProgress {
  return {
    value: 0,
    unlockedTiers: [],
    unlockedAt: {},
  };
}

export function createEmptyAchievementTasks(): Record<
  AchievementTaskKey,
  AchievementTaskProgress
> {
  return ACHIEVEMENT_TASK_KEYS.reduce(
    (acc, key) => {
      acc[key] = emptyTaskProgress();
      return acc;
    },
    {} as Record<AchievementTaskKey, AchievementTaskProgress>,
  );
}

@Schema({
  collection: 'achievement-progress',
  timestamps: true,
})
export class AchievementProgress {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    required: true,
    unique: true,
    index: true,
  })
  userId: Types.ObjectId;

  @Prop({
    type: SchemaTypes.Mixed,
    default: () => createEmptyAchievementTasks(),
  })
  tasks: Record<AchievementTaskKey, AchievementTaskProgress>;

  createdAt?: Date;
  updatedAt?: Date;
}

export type AchievementProgressDocument = HydratedDocument<AchievementProgress>;
export type AchmtProgressDoc = AchievementProgressDocument;

export const AchievementProgressSchema =
  SchemaFactory.createForClass(AchievementProgress);
