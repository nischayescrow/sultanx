import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

@Schema({
  collection: 'achievement-progress',
})
export class AchievementProgress {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'Achievement', required: true })
  achievementId: Types.ObjectId;

  @Prop({ type: Number, default: 0, min: 0 })
  progress: number;

  @Prop({ type: Date, default: null })
  completedAt: Date | null;
}

export type AchievementProgressDocument = HydratedDocument<AchievementProgress>;

export const AchievementProgressSchema =
  SchemaFactory.createForClass(AchievementProgress);

AchievementProgressSchema.index(
  { userId: 1, achievementId: 1 },
  { unique: true, name: 'userId_1_achievementId_1' },
);
AchievementProgressSchema.index(
  { achievementId: 1 },
  { name: 'achievementId_1' },
);
AchievementProgressSchema.index(
  { userId: 1, completedAt: 1 },
  { name: 'userId_1_completedAt_1' },
);
