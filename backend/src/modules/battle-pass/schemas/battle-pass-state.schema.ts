import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

/** How a Premium unlock or catch-up was paid: the M17 RG pipeline, or the dev-only grant (tests). */
/** `cap_free`: legacy only (BF30 before Ashish §60: 0-RG catch-up at the cap). New buys at the cap are refused (409 `catch_up_capped`). */
export type BattlePassPaidVia = 'm17' | 'dev_grant' | 'cap_free';

export type BattlePassPurchaseKind = 'premium' | 'premium_plus' | 'catch_up';

@Schema({ _id: false })
export class BattlePassPurchase {
  /** `premium`, `premium_plus` (Premium + tiers, Rules #5a) or `catch_up`. */
  @Prop({
    type: String,
    enum: ['premium', 'premium_plus', 'catch_up'],
    required: true,
  })
  kind: BattlePassPurchaseKind;

  /** Catch-up / Premium Plus: tiers bought (0 for Premium). */
  @Prop({ type: Number, default: 0 })
  tiers: number;

  /** RG price at the time (display / audit; the RG ledger row is M17's). */
  @Prop({ type: Number, required: true })
  rg: number;

  @Prop({
    type: String,
    enum: ['m17', 'dev_grant', 'cap_free'],
    required: true,
  })
  via: BattlePassPaidVia;

  /** Client idempotency key of the purchase. */
  @Prop({ type: String, required: true })
  key: string;

  /**
   * Premium / Premium Plus: the tier before the purchase and the tier reached
   * with it; the rewards in between are paid at once (`purchasePayout`).
   * Null on catch-up and on rows recorded before 2026-11-19.
   */
  @Prop({ type: Number, default: null })
  payFrom?: number | null;

  @Prop({ type: Number, default: null })
  payTo?: number | null;

  /** M17 order / ledger id when paid through M17. */
  @Prop({ type: String, default: null })
  orderId: string | null;

  @Prop({ type: Date, required: true })
  at: Date;
}

const BattlePassPurchaseSchema =
  SchemaFactory.createForClass(BattlePassPurchase);

/**
 * One row per Captain and pass (M23): BPXP (projection of the ledger's BPXP
 * rows with this `passId`), Premium, catch-up tiers and claimed tiers.
 */
@Schema({ collection: 'battle_pass_states', timestamps: true })
export class BattlePassState {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ type: String, required: true })
  passId: string;

  /** BPXP earned for this pass (missions only, Rules #4). */
  @Prop({ type: Number, default: 0, min: 0 })
  bpxp: number;

  /** Ledger idempotency keys already added to `bpxp` (exactly-once projection). */
  @Prop({ type: [String], default: [] })
  bpxpKeys: string[];

  @Prop({ type: Boolean, default: false })
  premium: boolean;

  @Prop({ type: Date, default: null })
  premiumAt: Date | null;

  /** Tiers bought with catch-up (Rules #8–#9). */
  @Prop({ type: Number, default: 0, min: 0 })
  tiersBought: number;

  @Prop({ type: [Number], default: [] })
  claimedFree: number[];

  @Prop({ type: [Number], default: [] })
  claimedPremium: number[];

  @Prop({ type: [BattlePassPurchaseSchema], default: [] })
  purchases: BattlePassPurchase[];

  /**
   * Set in the purchase transaction, cleared once every reward the purchase
   * pays is granted; the state read and the payout sweep finish it (§31).
   */
  @Prop({ type: Boolean, default: false })
  payoutPending: boolean;

  /**
   * Battle Pass #26: set once the grace week has ended and every reward this
   * row had reached but not claimed was granted (`autoGrantEnded`).
   */
  @Prop({ type: Date, default: null })
  graceSettledAt?: Date | null;

  createdAt?: Date;
  updatedAt?: Date;
}

export type BattlePassStateDocument = HydratedDocument<BattlePassState>;
export const BattlePassStateSchema =
  SchemaFactory.createForClass(BattlePassState);
BattlePassStateSchema.index({ userId: 1, passId: 1 }, { unique: true });
BattlePassStateSchema.index({ passId: 1 });
BattlePassStateSchema.index(
  { payoutPending: 1, updatedAt: 1 },
  { partialFilterExpression: { payoutPending: true } },
);
