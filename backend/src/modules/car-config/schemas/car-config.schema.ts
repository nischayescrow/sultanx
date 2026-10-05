import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export enum DecalLocation {
  FRONT = 0,
  REAR = 1,
  LEFT = 2,
  RIGHT = 3,
  TOP = 4,
}

@Schema({ _id: false })
export class EquippedDecal {
  @Prop({ type: Number, required: true, min: 0 })
  decalAssetId: number;

  @Prop({ type: Number, enum: DecalLocation, required: true })
  location: DecalLocation;

  @Prop({ type: Number, required: true })
  radius: number;

  @Prop({ type: Number, required: true })
  angle: number;
}

@Schema({ _id: false })
export class CarThemeLoadout {
  @Prop({ type: [EquippedDecal], required: false, default: [] })
  eqpDecals: EquippedDecal[];

  @Prop({ type: Number, required: false, default: 0 })
  eqpRims: number;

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
  })
  userId: Types.ObjectId;

  @Prop({
    type: Number,
    required: true,
  })
  carAssetId: number;

  /** Car-skin/theme this independent loadout belongs to. */
  @Prop({ type: Number, required: true })
  skinAssetId: number;

  // 0 and [] mean an empty slot (never null on numeric equip fields)
  @Prop({ type: [EquippedDecal], required: false, default: [] })
  eqpDecals: EquippedDecal[];

  @Prop({ type: Number, required: false, default: 0 })
  eqpRims: number;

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

  /** Immutable reset target supplied by the theme/combo at grant time. */
  @Prop({ type: CarThemeLoadout, required: true, default: () => ({}) })
  defaultConfig: CarThemeLoadout;

  createdAt?: Date;
  updatedAt?: Date;
}

export type CarConfigDocument = HydratedDocument<CarConfig>;

export const CarConfigSchema = SchemaFactory.createForClass(CarConfig);

/** One theme loadout per user + car model + skin. */
CarConfigSchema.index(
  { userId: 1, carAssetId: 1, skinAssetId: 1 },
  { unique: true, name: 'userId_carAssetId_skinAssetId_unique' },
);
