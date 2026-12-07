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
  /** The player already earned this item; not granted again (M04, MF4). */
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
  /**
   * Day 7 exclusives only: `daily_exclusive:<userId>:<itemId>`, unique, so
   * an exclusive is granted to a player at most once (DR R12). Not set when
   * the item was already owned.
   */
  @Prop({ type: String })
  grantKey?: string;
}

export enum DailyClaimRentalStatus {
  /** Recorded; the rental system (M17) grants it (DAILY_RENTAL_GRANTER). */
  PENDING_RENTAL_SYSTEM = 'pending_rental_system',
  GRANTED = 'granted',
}

/** Day 5: a free rental of the week's Thursday drop car (DR R15, MF4). */
@Schema({ _id: false })
export class DailyClaimRental {
  /** Catalog id of the drop car (CAR-###). */
  @Prop({ type: String, required: true })
  carId: string;

  @Prop({ type: Number, required: true })
  minutes: number;

  /** Use before the Monday reset (Asia/Riyadh); the timer starts on first drive. */
  @Prop({ type: Date, required: true })
  useBy: Date;

  /** `daily_rental:<userId>:<isoWeek>`: one rental per player per week. */
  @Prop({ type: String, required: true })
  grantKey: string;

  @Prop({
    type: String,
    enum: DailyClaimRentalStatus,
    default: DailyClaimRentalStatus.PENDING_RENTAL_SYSTEM,
  })
  status: DailyClaimRentalStatus;

  @Prop({ type: String, default: null })
  rentalId: string | null;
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

  /** ISO week `YYYY-Www` of `weekKey` (the `daily_reward_weeks` entry key). */
  @Prop({ type: String, default: null })
  isoWeek: string | null;

  /** Launch week 1..n of a Day 3/5/7 claim in a Launch week; else null (MF4). */
  @Prop({ type: Number, default: null })
  launchWeek: number | null;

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

  @Prop({ type: DailyClaimRental, default: null })
  rental: DailyClaimRental | null;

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
/** M17 backfill: Day 5 rentals waiting for the rental system. */
DailyClaimSchema.index(
  { 'rental.status': 1 },
  { name: 'rental.status_1', sparse: true },
);
/** A Day 7 exclusive is granted once per player (DR R12, MF4). */
DailyClaimSchema.index(
  { 'item.grantKey': 1 },
  {
    unique: true,
    name: 'item.grantKey_1_unique',
    partialFilterExpression: { 'item.grantKey': { $type: 'string' } },
  },
);
