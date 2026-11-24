import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

/**
 * M22 ECO-02c payday dot (Tycoon #22, NT-033; Maulik §47): the latest weekly
 * statement the Captain opened (ECO-02a). The statement itself is built from
 * the ledger on read, so there is no statement record to mark; this small
 * collection holds the mark instead (never the user record, never the
 * client). Dot = last week earned ≥ 1 RC and `weekKey` ≠ this week.
 */
@Schema({ collection: 'weekly_income_seen', timestamps: true })
export class WeeklyIncomeSeen {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  /** Monday `YYYY-MM-DD` (Asia/Riyadh). */
  @Prop({ type: String, required: true })
  weekKey: string;

  /** When that statement was opened. */
  @Prop({ type: Date, required: true })
  openedAt: Date;

  createdAt?: Date;
  updatedAt?: Date;
}

export type WeeklyIncomeSeenDocument = HydratedDocument<WeeklyIncomeSeen>;

export const WeeklyIncomeSeenSchema =
  SchemaFactory.createForClass(WeeklyIncomeSeen);

WeeklyIncomeSeenSchema.index(
  { userId: 1 },
  { unique: true, name: 'userId_1_unique' },
);
/**
 * A mark only matters for its own week: rows expire after 14 days, which also
 * clears a deleted account's row without a purge step.
 */
WeeklyIncomeSeenSchema.index(
  { updatedAt: 1 },
  { name: 'updatedAt_1_ttl', expireAfterSeconds: 60 * 60 * 24 * 14 },
);
