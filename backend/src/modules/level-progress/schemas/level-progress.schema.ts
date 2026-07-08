import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

@Schema({
  collection: 'level-progress',
})
export class LevelProgress {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ type: Number, default: 0, max: 50 })
  prevLevel: number;

  @Prop({ type: Number, default: 0, max: 50 })
  currentLevel: number;

  @Prop({ type: Date, required: true })
  changedAt: Date;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'GameDataTrnx', required: true })
  gameDataTrnxId: Types.ObjectId;
}

export type LevelProgressDocument = HydratedDocument<LevelProgress>;
export const LevelProgressSchema = SchemaFactory.createForClass(LevelProgress);
