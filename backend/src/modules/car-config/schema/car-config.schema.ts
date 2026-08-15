import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

/** Placement side for an equipped decal on a car. */
export enum DecalLocation {
  Front = 0,
  Rear = 1,
  Left = 2,
  Right = 3,
  Top = 4,
}

@Schema({ _id: false, timestamps: false })
export class EquippedDecal {
  @Prop({ type: Number, required: true })
  decalAssetId: number;

  @Prop({ type: Number, enum: DecalLocation, required: true })
  location: DecalLocation;

  @Prop({ type: Number, required: true })
  radius: number;

  @Prop({ type: Number, required: true })
  angle: number;
}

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

  @Prop({ type: [EquippedDecal], required: false, default: [] })
  eqpDecals: EquippedDecal[];

  @Prop({ type: Number, required: false, default: 0 })
  eqpRims: number;

  @Prop({ type: Number, required: false, default: 0 })
  eqpCarSkins: number;

  @Prop({ type: Number, required: false, default: 0 })
  eqpExhaustFx: number;

  @Prop({ type: Number, required: false, default: 0 })
  eqpUnderglow: number;

  @Prop({ type: Number, required: false, default: 0 })
  eqpPlateNumber: number;

  @Prop({ type: Number, required: false, default: 0 })
  eqpDriftTail: number;

  @Prop({ type: Number, required: false, default: 0 })
  eqpEngineSound: number;

  @Prop({ type: Number, required: false, default: 0 })
  eqpHornSound: number;

  createdAt?: Date;
  updatedAt?: Date;
}

export type CarConfigDocument = HydratedDocument<CarConfig>;

export const CarConfigSchema = SchemaFactory.createForClass(CarConfig);

CarConfigSchema.index({ userId: 1, assetId: 1 }, { unique: true });
