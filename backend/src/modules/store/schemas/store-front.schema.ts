import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

/**
 * M17 · Store front collections. New collections only (no migration): each
 * is created on first write with its indexes.
 */

export enum StoreOrderStatus {
  /** Debit + grant committed (one transaction). */
  COMPLETE = 'complete',
  /** No-transaction path only: order written, debit / grant not finished. */
  PENDING = 'pending',
  /** No-transaction path only: the grant failed and the debit was given back. */
  REFUNDED = 'refunded',
}

@Schema({ _id: false })
export class StoreOrderDeal {
  @Prop({ type: String, required: true }) id: string;
  @Prop({ type: String, required: true }) instrument: string;
  @Prop({ type: Number, required: true }) pct: number;
}

@Schema({ _id: false })
export class StoreOrderGrantItem {
  @Prop({ type: String, required: true }) itemCode: string;
  @Prop({ type: String, required: true }) assetType: string;
  @Prop({ type: Number, required: true }) assetId: number;
  /** The car's kit item (Car Instance & Kit #5). */
  @Prop({ type: Boolean, default: false }) kit: boolean;
}

/**
 * One spend through the M17 purchase pipeline (store items, Battle Pass
 * Premium / Premium Plus / catch-up, later Event Sets). The unique
 * (userId, key) row is the idempotency anchor: a retry with the same key
 * returns this order and charges nothing.
 */
@Schema({ collection: 'store_orders', timestamps: true })
export class StoreOrder {
  @Prop({ type: SchemaTypes.ObjectId, required: true, index: true })
  userId: Types.ObjectId;

  /** Client idempotency key. */
  @Prop({ type: String, required: true })
  key: string;

  /** `item:CAR-005`, `bp:BP1:premium_plus` … */
  @Prop({ type: String, required: true })
  sku: string;

  /** `item` (store item) or the caller of `spend` (`battle_pass`, `event_set`). */
  @Prop({ type: String, required: true })
  kind: string;

  @Prop({ type: String, default: null })
  itemCode: string | null;

  @Prop({ type: String, enum: ['RC', 'RG'], required: true })
  currency: 'RC' | 'RG';

  @Prop({ type: Number, required: true, min: 0 })
  listPrice: number;

  /** Charged (server price; the client never sends it). */
  @Prop({ type: Number, required: true, min: 1 })
  price: number;

  @Prop({ type: StoreOrderDeal, default: null })
  deal: StoreOrderDeal | null;

  @Prop({ type: String, enum: StoreOrderStatus, required: true })
  status: StoreOrderStatus;

  @Prop({ type: String, default: null })
  ledgerTxId: string | null;

  @Prop({ type: Number, default: null })
  balanceAfter: number | null;

  @Prop({ type: [StoreOrderGrantItem], default: [] })
  granted: StoreOrderGrantItem[];

  @Prop({ type: SchemaTypes.Mixed, default: {} })
  meta: Record<string, unknown>;

  createdAt?: Date;
  updatedAt?: Date;
}
export type StoreOrderDocument = HydratedDocument<StoreOrder>;
export const StoreOrderSchema = SchemaFactory.createForClass(StoreOrder);
StoreOrderSchema.index({ userId: 1, key: 1 }, { unique: true });
StoreOrderSchema.index({ itemCode: 1, createdAt: -1 });

/**
 * A shared slot assignment for one period (Surfacing #1, #10: the guarantee
 * counts the shared assignment): `pedestals` per drop week, `strip` per
 * 3-day block, `souk` / `spotlight` / `deal` per Riyadh day, `redrop` once
 * per applied Re-Drop. First read writes it; the unique index keeps it one.
 */
@Schema({ collection: 'store_slots', timestamps: true })
export class StoreSlot {
  @Prop({ type: String, required: true }) slot: string;
  @Prop({ type: String, required: true }) period: string;
  @Prop({ type: [String], default: [] }) shared: string[];
  @Prop({ type: [String], default: [] }) backfill: string[];
  @Prop({ type: SchemaTypes.Mixed, default: {} }) meta: Record<string, unknown>;
  @Prop({ type: Date, required: true }) startsAt: Date;
  createdAt?: Date;
}
export type StoreSlotDocument = HydratedDocument<StoreSlot>;
export const StoreSlotSchema = SchemaFactory.createForClass(StoreSlot);
StoreSlotSchema.index({ slot: 1, period: 1 }, { unique: true });
StoreSlotSchema.index({ slot: 1, startsAt: -1 });

/** Per-item store counters (performance score, interest, coverage, deal cooldown). */
@Schema({ collection: 'store_item_stats', timestamps: true })
export class StoreItemStat {
  @Prop({ type: String, required: true, unique: true }) itemCode: string;
  @Prop({ type: Date, default: null }) lastSharedAt: Date | null;
  @Prop({ type: Number, default: 0 }) views: number;
  @Prop({ type: Number, default: 0 }) purchases: number;
  @Prop({ type: Number, default: 0 }) wishlists: number;
  @Prop({ type: Number, default: 0 }) testDrives: number;
  @Prop({ type: Number, default: 0 }) itemViews: number;
  @Prop({ type: Date, default: null }) lastDealEnd: Date | null;
  @Prop({ type: String, default: null }) lastDealId: string | null;
}
export type StoreItemStatDocument = HydratedDocument<StoreItemStat>;
export const StoreItemStatSchema = SchemaFactory.createForClass(StoreItemStat);

/** Shared views / purchases per 21-day cycle (rest trigger, Surfacing #18–19). */
@Schema({ collection: 'store_item_cycles' })
export class StoreItemCycle {
  @Prop({ type: String, required: true }) itemCode: string;
  @Prop({ type: Number, required: true }) cycle: number;
  @Prop({ type: Number, default: 0 }) views: number;
  @Prop({ type: Number, default: 0 }) purchases: number;
}
export type StoreItemCycleDocument = HydratedDocument<StoreItemCycle>;
export const StoreItemCycleSchema =
  SchemaFactory.createForClass(StoreItemCycle);
StoreItemCycleSchema.index({ itemCode: 1, cycle: 1 }, { unique: true });
StoreItemCycleSchema.index({ cycle: 1 });

@Schema({ _id: false })
export class StoreMark {
  @Prop({ type: String, required: true }) code: string;
  @Prop({ type: Date, required: true }) at: Date;
}

/** Per-Captain store state: wishlist and recent item views (For You, #15). */
@Schema({ collection: 'store_players', timestamps: true })
export class StorePlayer {
  @Prop({ type: SchemaTypes.ObjectId, required: true, unique: true })
  userId: Types.ObjectId;
  @Prop({ type: [StoreMark], default: [] }) wishlist: StoreMark[];
  /** Newest first, capped. */
  @Prop({ type: [StoreMark], default: [] }) views: StoreMark[];
  /**
   * BF18 · Car Trial #10: cars whose STO-08 honest-math nudge was shown
   * (once per car, before paying for the 3rd rental).
   */
  @Prop({ type: [StoreMark], default: [] }) rentNudged: StoreMark[];
}
export type StorePlayerDocument = HydratedDocument<StorePlayer>;
export const StorePlayerSchema = SchemaFactory.createForClass(StorePlayer);

export enum StoreArchiveStatus {
  RESTING = 'resting',
  RETURNED = 'returned',
}

/** An item resting in the Archive (Store Design #11; Surfacing #19–26). */
@Schema({ collection: 'store_archive', timestamps: true })
export class StoreArchive {
  @Prop({ type: String, required: true, unique: true }) itemCode: string;
  @Prop({ type: String, enum: StoreArchiveStatus, required: true })
  status: StoreArchiveStatus;
  @Prop({ type: Date, required: true }) restedAt: Date;
  @Prop({ type: Date, default: null }) returnedAt: Date | null;
  @Prop({ type: String, default: null }) redropId: string | null;
  /** Vote round: votes reset to zero when the item returns (#26). */
  @Prop({ type: Number, default: 0 }) cycle: number;
  @Prop({ type: String, default: null }) actorId: string | null;
}
export type StoreArchiveDocument = HydratedDocument<StoreArchive>;
export const StoreArchiveSchema = SchemaFactory.createForClass(StoreArchive);

/** A free Re-Drop vote: one per item per player per round (Store Design #12). */
@Schema({ collection: 'store_votes', timestamps: true })
export class StoreVote {
  @Prop({ type: SchemaTypes.ObjectId, required: true }) userId: Types.ObjectId;
  @Prop({ type: String, required: true }) itemCode: string;
  @Prop({ type: Number, required: true }) cycle: number;
}
export type StoreVoteDocument = HydratedDocument<StoreVote>;
export const StoreVoteSchema = SchemaFactory.createForClass(StoreVote);
StoreVoteSchema.index({ userId: 1, itemCode: 1, cycle: 1 }, { unique: true });
StoreVoteSchema.index({ itemCode: 1, cycle: 1 });

/** EX-037 arm of a 7-day rental's NT-015 (A T-24h / B T-6h / C both). */
export type RentalNoticeMode = 't24h' | 't6h' | 'both';

export enum StoreRentalStatus {
  /** Granted, not driven yet (Day 5: must start before `useBy`). */
  GRANTED = 'granted',
  ACTIVE = 'active',
  /** The car was bought (Car Trial #9). */
  CONVERTED = 'converted',
  /** G07: over — the term ran out, or a new rental of the car replaced it. */
  ENDED = 'ended',
}

/** One owned-list row a timed car instance added (removed again when it ends). */
@Schema({ _id: false })
export class TimedRow {
  @Prop({ type: String, required: true }) field: string;
  @Prop({ type: Number, required: true }) assetId: number;
}

/**
 * A car rental. M17: the Daily Reward Day 5 drop-car rental (Car Trial #12).
 * G07: paid 1 / 3 / 7-day rentals (STO-07, Car Trial #4–#11). While a rental
 * runs, the car is a timed instance in the owned lists (`rows`, source
 * `rental`), so every mode drives it (Car Trial #7).
 */
@Schema({ collection: 'store_rentals', timestamps: true })
export class StoreRental {
  @Prop({ type: SchemaTypes.ObjectId, required: true, index: true })
  userId: Types.ObjectId;
  @Prop({ type: String, required: true }) carCode: string;
  @Prop({ type: String, enum: ['daily', 'paid'], required: true })
  kind: 'daily' | 'paid';
  @Prop({ type: Number, required: true }) minutes: number;
  /** Start before this (the Monday reset for Day 5). */
  @Prop({ type: Date, required: true }) useBy: Date;
  @Prop({ type: Date, default: null }) startedAt: Date | null;
  @Prop({ type: Date, default: null }) endsAt: Date | null;
  @Prop({ type: String, enum: StoreRentalStatus, required: true })
  status: StoreRentalStatus;
  @Prop({ type: String, required: true, unique: true }) key: string;
  @Prop({ type: String, default: null }) claimId: string | null;
  @Prop({ type: Date, default: null }) convertedAt: Date | null;
  /** G07 paid: the term in days, the RG paid (list price, never discounted), the order. */
  @Prop({ type: Number, default: null }) days?: number | null;
  @Prop({ type: Number, default: null }) priceRg?: number | null;
  @Prop({ type: String, default: null }) orderId?: string | null;
  /** G07 paid: this Captain's n-th paid rental of the car (Car Trial #10). */
  @Prop({ type: Number, default: null }) n?: number | null;
  /**
   * G07: rented while resting in the Archive: a Re-Drop vote of that round
   * (Store Design #11; Surfacing #22, #24: votes = free votes + rentals).
   */
  @Prop({ type: Number, default: null }) voteCycle?: number | null;
  /** G07: the owned-list rows this rental added (removed at the end). */
  @Prop({ type: [TimedRow], default: [] }) rows?: TimedRow[];
  /** G07: the car config this rental created (deleted at the end, Car Trial #8). */
  @Prop({ type: Boolean, default: false }) madeConfig?: boolean;
  @Prop({ type: Date, default: null }) endedAt?: Date | null;
  @Prop({ type: String, default: null }) endReason?:
    'expired' | 'replaced' | null;
  /** NT-015 'Keep your build' sent. */
  @Prop({ type: Date, default: null }) notifiedAt?: Date | null;
  /** EX-037 arm "both": the second (T-6h) NT-015 of a 7-day rental sent. */
  @Prop({ type: Date, default: null }) notifiedLateAt?: Date | null;
  /**
   * NT-015 plan, set once when the rental enters the notice window (T-24h):
   * the EX-037 arm (7-day rentals in the test; else null), when the first
   * notice is due and, for arm "both", the second. The sweep reads only rows
   * that are due, so it makes no A/B lookup per sweep (Nischay review #1).
   */
  @Prop({ type: Date, default: null }) noticePlannedAt?: Date | null;
  @Prop({ type: String, enum: ['t24h', 't6h', 'both', null], default: null })
  noticeMode?: RentalNoticeMode | null;
  @Prop({ type: Date, default: null }) noticeDueAt?: Date | null;
  @Prop({ type: Date, default: null }) lateDueAt?: Date | null;
  /** INV-02 rental-ended notice seen by the Captain. */
  @Prop({ type: Date, default: null }) seenAt?: Date | null;
}
export type StoreRentalDocument = HydratedDocument<StoreRental>;
export const StoreRentalSchema = SchemaFactory.createForClass(StoreRental);
StoreRentalSchema.index({ status: 1, endsAt: 1 });

/**
 * G07 Test Drive (STO-06; Car Trial #1–#3 as changed by Ashish 2026-10-22):
 * one row per Captain and car. The budget counts driven seconds only and may
 * be split over several drives; `active` is the drive in progress, while the
 * car is a timed instance in the owned lists (`rows`, source `test_drive`).
 */
@Schema({ collection: 'store_test_drives', timestamps: true })
export class StoreTestDrive {
  @Prop({ type: SchemaTypes.ObjectId, required: true }) userId: Types.ObjectId;
  @Prop({ type: String, required: true }) carCode: string;
  /** Driven seconds so far (all drives). */
  @Prop({ type: Number, default: 0 }) usedS: number;
  @Prop({ type: Number, default: 0 }) drives: number;
  @Prop({ type: String, default: null }) sessionId: string | null;
  /** The drive that ended last (a late end call reads the state from it). */
  @Prop({ type: String, default: null }) lastSessionId: string | null;
  @Prop({ type: Date, default: null }) startedAt: Date | null;
  /** Last report of the drive in progress (heartbeat). */
  @Prop({ type: Date, default: null }) beatAt: Date | null;
  /** Driven seconds of the drive in progress. */
  @Prop({ type: Number, default: 0 }) sessionS: number;
  @Prop({ type: [TimedRow], default: [] }) rows: TimedRow[];
  @Prop({ type: Boolean, default: false }) madeConfig: boolean;
  /** The car the Captain drove before (given back at the end). */
  @Prop({ type: Number, default: null }) prevSkin: number | null;
  @Prop({ type: Number, default: null }) prevCar: number | null;
  /** NT-014 card last shown on the Store pedestal (14-day cap). */
  @Prop({ type: Date, default: null }) cardAt: Date | null;
  /** BF53 · NT-014 trigger: first time the car was seen on the Store pedestal (the card waits for the next session). */
  @Prop({ type: Date, default: null }) seenAt: Date | null;
}
export type StoreTestDriveDocument = HydratedDocument<StoreTestDrive>;
export const StoreTestDriveSchema =
  SchemaFactory.createForClass(StoreTestDrive);
StoreTestDriveSchema.index({ userId: 1, carCode: 1 }, { unique: true });
StoreTestDriveSchema.index({ sessionId: 1 }, { sparse: true });
