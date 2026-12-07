import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import {
  WalletCurrency,
  WalletSource,
  WalletTrxnDirection,
} from '../types/wallet.type';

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

  @Prop({ type: String, enum: WalletCurrency, required: true, index: true })
  currency: WalletCurrency;

  @Prop({ type: String, enum: WalletTrxnDirection, required: true })
  direction: WalletTrxnDirection;

  @Prop({ type: Number, required: true, min: 1 })
  amount: number;

  @Prop({ type: Number, required: true, min: 0 })
  balanceBefore: number;

  @Prop({ type: Number, required: true, min: 0 })
  balanceAfter: number;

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

  createdAt: Date;
}

export type WalletTransactionDocument = HydratedDocument<WalletTransaction>;

export const WalletTransactionSchema =
  SchemaFactory.createForClass(WalletTransaction);

WalletTransactionSchema.index({ userId: 1, createdAt: -1 });
WalletTransactionSchema.index(
  { idempotencyKey: 1 },
  { unique: true, sparse: true },
);
