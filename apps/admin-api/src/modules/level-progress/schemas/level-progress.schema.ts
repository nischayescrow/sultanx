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

  /** Set when the level-up reward ledger row is written. Null means not granted. */
  @Prop({ type: SchemaTypes.ObjectId, ref: 'GameDataTrnx', default: null })
  gameDataTrnxId: Types.ObjectId | null;

  /** Player has seen the level-up popup. */
  @Prop({ type: Boolean, required: true, default: false })
  acked: boolean;
}

export type LevelProgressDocument = HydratedDocument<LevelProgress>;
export const LevelProgressSchema = SchemaFactory.createForClass(LevelProgress);

LevelProgressSchema.index(
  { userId: 1, acked: 1 },
  { name: 'level_progress_user_acked' },
);
