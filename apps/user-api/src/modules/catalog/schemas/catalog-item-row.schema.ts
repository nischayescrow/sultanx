import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

/**
 * M26c · `catalog_items`: what live ops changed in the item catalog (ADM-15 /
 * 15b). One row per item id that was edited or added; the GDD seed
 * (`catalog.items.json`) is the rest (`catalog-overlay.ts`). Rows are never
 * deleted (IDs are permanent, never reused). New collection, created on the
 * first write (no migration).
 */
@Schema({ collection: 'catalog_items', timestamps: true })
export class CatalogItemRow {
  /** Permanent item id (PREFIX-###); never changes. */
  @Prop({ type: String, required: true, unique: true })
  code: string;

  /** Added in admin (not in the GDD seed): `fields` is the whole item. */
  @Prop({ type: Boolean, required: true, default: false })
  created: boolean;

  /** Seed item: only the changed fields. New item: every field. */
  @Prop({ type: SchemaTypes.Mixed, default: {} })
  fields: Record<string, unknown>;

  /** Draft · Scheduled · Live · Archived; null = the seed's (published). */
  @Prop({ type: String, default: null })
  lifecycle: string | null;

  /** A date release (ADM-15b); null = the drop calendar (ADM-11). */
  @Prop({ type: Date, default: null })
  releaseAt: Date | null;

  /** Optimistic lock: every write bumps it; an edit sends the rev it read. */
  @Prop({ type: Number, required: true, default: 0 })
  rev: number;

  @Prop({ type: Types.ObjectId, default: null })
  createdBy: Types.ObjectId | null;

  @Prop({ type: Types.ObjectId, default: null })
  updatedBy: Types.ObjectId | null;

  createdAt?: Date;
  updatedAt?: Date;
}

export type CatalogItemRowDocument = HydratedDocument<CatalogItemRow>;
export const CatalogItemRowSchema =
  SchemaFactory.createForClass(CatalogItemRow);

export enum CatalogPriceChangeStatus {
  /** Waiting for Bilkesh (LEAD) sign-off (ADM-15c). */
  WAITING = 'waiting',
  /** Signed off; applies when the live deal on the item ends. */
  APPROVED = 'approved',
  /** In the catalog. */
  APPLIED = 'applied',
  REJECTED = 'rejected',
  /** A newer request for the same item replaced it before sign-off. */
  SUPERSEDED = 'superseded',
}

@Schema({ _id: false })
export class CatalogPricePoint {
  @Prop({ type: Number, default: null }) priceRc: number | null;
  @Prop({ type: Number, default: null }) priceRg: number | null;
  @Prop({ type: String, default: null }) rarity: string | null;
}

/**
 * M26c · `catalog_price_changes`: a price (or rarity) change on a live item
 * waits for Bilkesh's sign-off (Lobby Config #11 / #31, ADM-15c): requested by
 * one admin, approved or rejected by another (LEAD, or ADMIN). Owners keep
 * their item: nothing here touches inventories or wallets.
 */
@Schema({ collection: 'catalog_price_changes', timestamps: true })
export class CatalogPriceChange {
  @Prop({ type: String, required: true, index: true })
  code: string;

  @Prop({ type: CatalogPricePoint, required: true })
  from: CatalogPricePoint;

  @Prop({ type: CatalogPricePoint, required: true })
  to: CatalogPricePoint;

  @Prop({ type: String, required: true })
  reason: string;

  @Prop({
    type: String,
    enum: CatalogPriceChangeStatus,
    required: true,
    index: true,
  })
  status: CatalogPriceChangeStatus;

  @Prop({ type: Types.ObjectId, default: null })
  requestedBy: Types.ObjectId | null;

  @Prop({ type: Number, default: null })
  requestedRole: number | null;

  @Prop({ type: Types.ObjectId, default: null })
  decidedBy: Types.ObjectId | null;

  @Prop({ type: Number, default: null })
  decidedRole: number | null;

  @Prop({ type: Date, default: null })
  decidedAt: Date | null;

  @Prop({ type: String, default: null })
  decisionReason: string | null;

  /** Approved while a deal ran on the item: applies at the deal's end. */
  @Prop({ type: Date, default: null })
  effectiveAt: Date | null;

  @Prop({ type: String, default: null })
  waitDealId: string | null;

  @Prop({ type: Date, default: null })
  appliedAt: Date | null;

  createdAt?: Date;
  updatedAt?: Date;
}

export type CatalogPriceChangeDocument = HydratedDocument<CatalogPriceChange>;
export const CatalogPriceChangeSchema =
  SchemaFactory.createForClass(CatalogPriceChange);
CatalogPriceChangeSchema.index({ status: 1, effectiveAt: 1 });
