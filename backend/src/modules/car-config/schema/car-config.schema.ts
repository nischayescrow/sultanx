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

  //0 and [] mean an empty slot
  @Prop({ type: [Number], required: false, default: [] })
  eqpDecals: number[];

  @Prop({ type: Number, required: false, default: 0 })
  eqpRims: number;

  @Prop({ type: Number, required: false, default: 0 })
  eqpCarSkins: number;

  @Prop({ type: Number, required: false, default: null })
  eqpExhaustFx: number;

  @Prop({ type: Number, required: false, default: null })
  eqpUnderglow: number;

  @Prop({ type: Number, required: false, default: null })
  eqpPlateDeco: number;

  @Prop({ type: Number, required: false, default: 0 })
  eqpPlateNumber: number;

  @Prop({ type: Number, required: false, default: null })
  eqpDriftTail: number;

  @Prop({ type: Number, required: false, default: null })
  eqpEngineSound: number;

  @Prop({ type: Number, required: false, default: null })
  eqpHornSound: number;

  createdAt?: Date;
  updatedAt?: Date;
}

export type CarConfigDocument = HydratedDocument<CarConfig>;

export const CarConfigSchema = SchemaFactory.createForClass(CarConfig);

CarConfigSchema.index({ userId: 1, assetId: 1 }, { unique: true });
