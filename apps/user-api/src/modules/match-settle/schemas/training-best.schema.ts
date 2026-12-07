import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

/** All-time best single Training drift (TR-06, server-stored). */
@Schema({ collection: 'training_bests', timestamps: true, versionKey: false })
export class TrainingBest {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  /** Drift points of the best single drift. */
  @Prop({ type: Number, required: true, default: 0 })
  bestSingleDrift: number;

  @Prop({ type: SchemaTypes.ObjectId, default: null })
  matchId: Types.ObjectId | null;

  createdAt?: Date;
  updatedAt?: Date;
}

export type TrainingBestDocument = HydratedDocument<TrainingBest>;
export const TrainingBestSchema = SchemaFactory.createForClass(TrainingBest);

TrainingBestSchema.index(
  { userId: 1 },
  { unique: true, name: 'userId_1_unique' },
);
