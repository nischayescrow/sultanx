import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { AssetType } from '@/modules/assetData/schemas/assetData.schema';

export enum DailyClaimStatus {
  /** Row written, grants still running (a retry finishes them). */
  PENDING = 'pending',
  COMPLETE = 'complete',
}

export enum DailyClaimItemStatus {
  PENDING = 'pending',
  GRANTED = 'granted',
  /** No legacy catalog row for the item yet; granted by the P6.1 backfill. */
  PENDING_CATALOG = 'pending_catalog',
  /** Earned on an earlier loop of the rotation; not granted again (M04). */
  ALREADY_OWNED = 'already_owned',
}

@Schema({ _id: false })
export class DailyClaimRc {
  /** Base RC from the calendar, before the Prosperity Index. */
  @Prop({ type: Number, required: true, min: 0 })
  base: number;

  @Prop({ type: Number, default: null })
  granted: number | null;

  @Prop({ type: Number, default: null })
  prosperityIndex: number | null;

  @Prop({ type: String, default: null })
  transactionId: string | null;
}

@Schema({ _id: false })
export class DailyClaimBoost {
  @Prop({ type: Number, required: true })
  multiplier: number;

  @Prop({ type: Number, required: true })
  durationS: number;

  @Prop({ type: String, default: null })
  boostId: string | null;

  @Prop({ type: Date, default: null })
  startsAt: Date | null;

  @Prop({ type: Date, default: null })
  endsAt: Date | null;
}

@Schema({ _id: false })
export class DailyClaimItem {
  /** Permanent catalog id, e.g. TRL-020. */
  @Prop({ type: String, required: true })
  itemId: string;

  @Prop({ type: String, required: true })
  nameEn: string;

  @Prop({ type: String, default: null })
  nameAr: string | null;

  /** Day 7: only for that week's claimers, never sold (DR R5). */
  @Prop({ type: Boolean, required: true })
  exclusive: boolean;

  @Prop({ type: String, enum: AssetType, default: null })
  assetType: AssetType | null;

  @Prop({ type: Number, default: null })
  assetId: number | null;

  @Prop({
    type: String,
    enum: DailyClaimItemStatus,
    default: DailyClaimItemStatus.PENDING,
  })
  status: DailyClaimItemStatus;
}

/**
 * One Daily Reward claim per player per Asia/Riyadh day (DR R1, T27). The
 * planned rewards are stored with the row, so a retried claim finishes the
 * same grants even if the calendar config changed in between.
 */
@Schema({
  collection: 'daily_reward_claims',
  timestamps: { createdAt: true, updatedAt: true },
})
export class DailyClaim {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  /** Asia/Riyadh day `YYYY-MM-DD`. */
  @Prop({ type: String, required: true })
  dayKey: string;

  /** Monday of the Asia/Riyadh week, `YYYY-MM-DD`. */
  @Prop({ type: String, required: true })
  weekKey: string;

  /** Calendar day, Monday = 1 … Sunday = 7. */
  @Prop({ type: Number, required: true, min: 1, max: 7 })
  day: number;

  /** Rotation week (1..n) for Days 3/5/7; null on fixed days or before the anchor. */
  @Prop({ type: Number, default: null })
  rotationWeek: number | null;

  @Prop({ type: String, enum: DailyClaimStatus, required: true })
  status: DailyClaimStatus;

  /** The player's first-ever claim (FTU-06 / NT-032 pre-prompt). */
  @Prop({ type: Boolean, required: true })
  firstClaim: boolean;

  @Prop({ type: Date, required: true })
  claimedAt: Date;

  @Prop({ type: DailyClaimRc, default: null })
  rc: DailyClaimRc | null;

  @Prop({ type: DailyClaimBoost, default: null })
  lxpBoost: DailyClaimBoost | null;

  @Prop({ type: DailyClaimItem, default: null })
  item: DailyClaimItem | null;

  createdAt: Date;
  updatedAt: Date;
}

export type DailyClaimDocument = HydratedDocument<DailyClaim>;
export const DailyClaimSchema = SchemaFactory.createForClass(DailyClaim);

DailyClaimSchema.index(
  { userId: 1, dayKey: 1 },
  { unique: true, name: 'userId_1_dayKey_1_unique' },
);
/** P6.1 backfill: claims whose cosmetic is still waiting for the catalog. */
DailyClaimSchema.index(
  { 'item.status': 1 },
  { name: 'item.status_1', sparse: true },
);
