import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

@Schema({
  collection: 'store',
  timestamps: true,
})
export class Store {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'GameData',
    required: true,
    index: true,
  })
  gameDataId: Types.ObjectId;

  @Prop({ type: Number, required: false, default: undefined, min: 0 })
  rcPrice?: number;

  @Prop({ type: Number, required: false, default: undefined, min: 0 })
  rgPrice?: number;

  @Prop({ type: Boolean, default: false })
  isFree: boolean;

  @Prop({ type: Boolean, default: false })
  isLimited: boolean;

  @Prop({ type: Number, required: false, default: undefined, min: 0 })
  discountPercent?: number;

  @Prop({ type: Number, default: 0, index: true })
  sortOrder: number;

  @Prop({ type: Boolean, default: false, index: true })
  isActive: boolean;

  createdAt: Date;
  updatedAt: Date;
}

export type StoreDocument = HydratedDocument<Store>;
export const StoreSchema = SchemaFactory.createForClass(Store);

StoreSchema.index({ isActive: 1, sortOrder: 1 });
