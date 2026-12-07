import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

@Schema({
  collection: 'gameOpenLog',
  timestamps: true,
})
export class GameOpenLog {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  /** UTC calendar day `YYYY-MM-DD` — one row per user per day. */
  @Prop({ type: String, required: true, trim: true })
  openDay: string;

  @Prop({ type: Date, required: true })
  lastOpenedAt: Date;

  createdAt?: Date;
  updatedAt?: Date;
}

export type GameOpenLogDocument = HydratedDocument<GameOpenLog>;

export const GameOpenLogSchema = SchemaFactory.createForClass(GameOpenLog);

/** Daily range lookups + account purge by user. */
GameOpenLogSchema.index(
  { userId: 1, lastOpenedAt: 1 },
  { name: 'userId_lastOpenedAt' },
);

/** One open-log row per user per UTC day (race-safe upsert). */
GameOpenLogSchema.index(
  { userId: 1, openDay: 1 },
  {
    unique: true,
    name: 'userId_openDay_unique',
    partialFilterExpression: { openDay: { $type: 'string' } },
  },
);

/** Builds UTC `YYYY-MM-DD` from a Date. */
export function toUtcOpenDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}
