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

  /**
   * Decal System #4–6, #11 (M16): position inside the zone as 0.0–1.0 of the
   * zone's bounds (0.5 / 0.5 = the zone's default centre) and the scale,
   * 0.5×–1.5× of the design's default size. Absent on pre-M16 placements
   * (= centre, 1×).
   */
  @Prop({ type: Number, required: false, min: 0, max: 1 })
  x?: number;

  @Prop({ type: Number, required: false, min: 0, max: 1 })
  y?: number;

  @Prop({ type: Number, required: false, min: 0.5, max: 1.5 })
  scale?: number;

  /**
   * Decal System #16 Flip (M16): the decal mirrored left ↔ right in place
   * (same zone, position and scale). Absent on older placements = not flipped.
   */
  @Prop({ type: Boolean, required: false, default: false })
  flipped?: boolean;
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

  /** The plate's asset id; null = no plate (the shared default 4235 shows). */
  @Prop({ type: Number, required: false, default: null })
  eqpPlateNumber: number | null;

  @Prop({ type: Number, required: false, default: 0 })
  eqpDriftTail: number;

  @Prop({ type: Number, required: false, default: 0 })
  eqpEngineSound: number;

  @Prop({ type: Number, required: false, default: 0 })
  eqpHornSound: number;

  /** Number Plate Decoration (PDC-###), 1 per car + apply-all (M16). */
  @Prop({ type: Number, required: false, default: 0 })
  eqpPlateDecoration: number;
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

  /** The plate's asset id; null = no plate (the shared default 4235 shows). */
  @Prop({ type: Number, required: false, default: null })
  eqpPlateNumber: number | null;

  @Prop({ type: Number, required: false, default: 0 })
  eqpDriftTail: number;

  @Prop({ type: Number, required: false, default: 0 })
  eqpEngineSound: number;

  @Prop({ type: Number, required: false, default: 0 })
  eqpHornSound: number;

  /** Number Plate Decoration (PDC-###), 1 per car + apply-all (M16). */
  @Prop({ type: Number, required: false, default: 0 })
  eqpPlateDecoration: number;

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
