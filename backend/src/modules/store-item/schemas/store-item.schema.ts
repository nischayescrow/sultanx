import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export enum StoreItemType {
  ITEM = 0,
  CURRENCY = 1,
}

export enum StoreCurrType {
  COIN = 'coin',
  TICKET = 'ticket',
}

@Schema({ _id: false })
export class StoreCurrency {
  @Prop({ type: String, required: true })
  name: string;

  @Prop({ type: String, enum: StoreCurrType, required: true })
  type: StoreCurrType;
}

@Schema({
  collection: 'store-items',
  timestamps: true,
})
export class StoreItem {
  @Prop({ type: Number, enum: StoreItemType, required: true })
  asset_type: StoreItemType;

  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'Item',
    required: false,
    default: undefined,
  })
  item_id?: Types.ObjectId;

  @Prop({ type: StoreCurrency, required: false, default: undefined })
  currency?: StoreCurrency;

  @Prop({ type: Number, required: true })
  image_no: number;

  @Prop({ type: Number, required: true })
  quantity: number;

  @Prop({ type: Boolean, default: false })
  isConsumable: boolean;

  @Prop({ type: Boolean, default: false })
  isTradable: boolean;

  @Prop({ type: Date, default: null })
  expiresAt: Date;

  @Prop({ type: Boolean, default: false })
  isActive: boolean;

  createdAt: Date;
  updatedAt: Date;
}

export type StoreItemDocument = HydratedDocument<StoreItem>;
export const StoreItemSchema = SchemaFactory.createForClass(StoreItem);
