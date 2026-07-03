import { PlayerAsset } from '@/modules/player-inventory/schema/player-inventory.schema';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

@Schema({
  collection: 'car-configs',
  timestamps: true,
})
export class CarConfig {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  })
  userId: Types.ObjectId;

  @Prop({
    type: Number,
    required: true,
  })
  assetId: number;

  @Prop({ type: [Number], required: false, default: [] })
  eqpDecals: number[];

  @Prop({ type: Number, required: false, default: 0 })
  eqpRims: number;

  @Prop({ type: Number, required: false, default: 0 })
  eqpCarSkins: number;

  createdAt?: Date;
  updatedAt?: Date;
}

export type CarConfigDocument = HydratedDocument<CarConfig>;

export const CarConfigSchema = SchemaFactory.createForClass(CarConfig);

CarConfigSchema.index({ userId: 1, assetId: 1 }, { unique: true });
