import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

/**
 * Per-user, per-Riyadh-day usage of a capped grant (e.g. Drift Club 30 RC,
 * Training 150 LXP). Counts base units. Updated only by compare-and-set.
 */
@Schema({ collection: 'daily_counters', timestamps: true })
export class DailyCounter {
  @Prop({ type: String, required: true })
  key: string;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ type: String, required: true })
  dayKey: string;

  @Prop({ type: Number, required: true, min: 0, default: 0 })
  count: number;

  createdAt?: Date;
  updatedAt?: Date;
}

export type DailyCounterDocument = HydratedDocument<DailyCounter>;

export const DailyCounterSchema = SchemaFactory.createForClass(DailyCounter);

DailyCounterSchema.index(
  { key: 1, userId: 1, dayKey: 1 },
  { unique: true, name: 'key_1_userId_1_dayKey_1_unique' },
);
/** Counters only matter for their own day; the ledger keeps the history. */
DailyCounterSchema.index(
  { createdAt: 1 },
  { name: 'createdAt_1_ttl', expireAfterSeconds: 60 * 60 * 24 * 40 },
);
