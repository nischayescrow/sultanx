import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import {
  LedgerAsset,
  WalletSource,
  WalletTrxnDirection,
} from '../types/wallet.type';

/**
 * The unified, append-only ledger (Handoff D4): every RC/RG balance change
 * and every LXP/RXP/BPXP grant. Balances on `users` are projections of it.
 */
@Schema({
  collection: 'wallet_transactions',
  timestamps: { createdAt: true, updatedAt: false },
})
export class WalletTransaction {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  })
  userId: Types.ObjectId;

  /** Asset (RC, RG, LXP, RXP, BPXP); the field keeps its original name. */
  @Prop({ type: String, enum: LedgerAsset, required: true, index: true })
  currency: LedgerAsset;

  @Prop({ type: String, enum: WalletTrxnDirection, required: true })
  direction: WalletTrxnDirection;

  @Prop({ type: Number, required: true, min: 1 })
  amount: number;

  /**
   * Projected balance before/after; null for RXP/BPXP (no projection on
   * users). RG may be below zero after a pack refund (M18b), so the refund
   * row and the next credit can carry a negative balance.
   */
  @Prop({ type: Number, required: false, default: null })
  balanceBefore: number | null;

  @Prop({ type: Number, required: false, default: null })
  balanceAfter: number | null;

  @Prop({ type: String, enum: WalletSource, required: true, index: true })
  source: WalletSource;

  @Prop({ type: String, required: false, default: undefined })
  referenceType?: string;

  @Prop({ type: String, required: false, default: undefined, index: true })
  referenceId?: string;

  @Prop({ type: String, required: false, default: undefined })
  idempotencyKey?: string;

  @Prop({ type: SchemaTypes.Mixed, required: false, default: undefined })
  meta?: Record<string, unknown>;

  /** Asia/Riyadh day of the grant (daily caps, first-match-of-day). */
  @Prop({ type: String, required: false, default: undefined })
  dayKey?: string;

  @Prop({ type: String, required: false, default: undefined })
  seasonId?: string;

  /** Daily cap counter this grant counted toward, e.g. `club_rc`. */
  @Prop({ type: String, required: false, default: undefined })
  capKey?: string;

  /** Amount before the Prosperity Index (RC) or boost (LXP). */
  @Prop({ type: Number, required: false, min: 0, default: undefined })
  base?: number;

  /** Index × fine-tune applied to an RC grant (H-#4). */
  @Prop({ type: Number, required: false, default: undefined })
  prosperityIndex?: number;

  /** BPXP: the Battle Pass the XP belongs to. */
  @Prop({ type: String, required: false, default: undefined })
  passId?: string;

  createdAt: Date;
}

export type WalletTransactionDocument = HydratedDocument<WalletTransaction>;

export const WalletTransactionSchema =
  SchemaFactory.createForClass(WalletTransaction);

WalletTransactionSchema.index({ userId: 1, createdAt: -1 });
/** GET /wallet/ledger?asset&cursor (newest first by _id). */
WalletTransactionSchema.index(
  { userId: 1, currency: 1, _id: -1 },
  { name: 'userId_1_currency_1__id_-1' },
);
WalletTransactionSchema.index(
  { idempotencyKey: 1 },
  { unique: true, sparse: true },
);
