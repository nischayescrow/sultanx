import { LocalizedText } from '@/modules/localization/schema/localizedText.schema';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import {
  MissionDifficulty,
  MissionMatchType,
  MissionMode,
  MissionTaskType,
  MissionType,
} from '../types/mission.type';

@Schema({
  collection: 'missions',
  timestamps: true,
})
export class Mission {
  @Prop({ type: Number, required: true, index: true })
  missionId: number;

  @Prop({ type: Number, required: true, index: true })
  seasonId: number;

  @Prop({ type: String, enum: MissionType, required: true, index: true })
  type: MissionType;

  /** Week within season (1..totalWeeks). Used mainly for WEEKLY missions. */
  @Prop({ type: Number, default: null, min: 1 })
  week: number | null;

  /** Day within season (1..seasonDays). Used mainly for DAILY missions. */
  @Prop({ type: Number, default: null, min: 1 })
  day: number | null;

  @Prop({ type: String, enum: MissionTaskType, required: true })
  taskType: MissionTaskType;

  @Prop({ type: String, enum: MissionMode, required: true })
  mode: MissionMode;

  @Prop({ type: String, enum: MissionMatchType, required: true })
  matchType: MissionMatchType;

  @Prop({ type: Number, required: true, min: 0 })
  target: number;

  @Prop({ type: LocalizedText, required: true })
  missionText: LocalizedText;

  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'GameData',
    required: true,
    index: true,
  })
  rewardId: Types.ObjectId;

  @Prop({
    type: String,
    enum: MissionDifficulty,
    default: MissionDifficulty.EASY,
  })
  difficulty: MissionDifficulty;

  @Prop({ type: Boolean, default: true, index: true })
  isActive: boolean;

  createdAt?: Date;
  updatedAt?: Date;
}

export type MissionDocument = HydratedDocument<Mission>;
export const MissionSchema = SchemaFactory.createForClass(Mission);

MissionSchema.index({ seasonId: 1, missionId: 1 }, { unique: true });
MissionSchema.index({ seasonId: 1, type: 1, isActive: 1 });
MissionSchema.index({ seasonId: 1, week: 1, day: 1 });
