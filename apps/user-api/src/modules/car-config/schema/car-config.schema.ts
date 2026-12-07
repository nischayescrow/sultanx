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

/**
 * Per-car slots (BF9): `null` = empty (the stock look), any number is an
 * asset id, and asset id 0 is a real item (TRL-001 Sand Scratch, UGL-001
 * White Glow …). Rows written before BF9 stored 0 for empty and carry no
 * `slotEmptyNull` mark: the API reads such a 0 as empty, and the migration
 * `20261121090000-bf9SlotNullEmpty` turns those into null (`readSlot`).
 */
@Schema({ _id: false })
export class CarThemeLoadout {
  @Prop({ type: [EquippedDecal], required: false, default: [] })
  eqpDecals: EquippedDecal[];

  @Prop({ type: Number, required: false, default: null })
  eqpRims: number | null;

  @Prop({ type: Number, required: false, default: null })
  eqpExhaustFx: number | null;

  @Prop({ type: Number, required: false, default: null })
  eqpUnderglow: number | null;

  /** The plate's asset id; null = no plate (the shared default 4235 shows). */
  @Prop({ type: Number, required: false, default: null })
  eqpPlateNumber: number | null;

  @Prop({ type: Number, required: false, default: null })
  eqpDriftTail: number | null;

  @Prop({ type: Number, required: false, default: null })
  eqpEngineSound: number | null;

  @Prop({ type: Number, required: false, default: null })
  eqpHornSound: number | null;

  /** Number Plate Decoration (PDC-###), 1 per car + apply-all (M16). */
  @Prop({ type: Number, required: false, default: null })
  eqpPlateDecoration: number | null;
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

  // null and [] mean an empty slot (BF9: asset id 0 is a real item)
  @Prop({ type: [EquippedDecal], required: false, default: [] })
  eqpDecals: EquippedDecal[];

  @Prop({ type: Number, required: false, default: null })
  eqpRims: number | null;

  @Prop({ type: Number, required: false, default: null })
  eqpExhaustFx: number | null;

  @Prop({ type: Number, required: false, default: null })
  eqpUnderglow: number | null;

  /** The plate's asset id; null = no plate (the shared default 4235 shows). */
  @Prop({ type: Number, required: false, default: null })
  eqpPlateNumber: number | null;

  @Prop({ type: Number, required: false, default: null })
  eqpDriftTail: number | null;

  @Prop({ type: Number, required: false, default: null })
  eqpEngineSound: number | null;

  @Prop({ type: Number, required: false, default: null })
  eqpHornSound: number | null;

  /** Number Plate Decoration (PDC-###), 1 per car + apply-all (M16). */
  @Prop({ type: Number, required: false, default: null })
  eqpPlateDecoration: number | null;

  /** Immutable reset target supplied by the theme/combo at grant time. */
  @Prop({ type: CarThemeLoadout, required: true, default: () => ({}) })
  defaultConfig: CarThemeLoadout;

  /**
   * BF9: this row (and its `defaultConfig`) stores an empty per-car slot as
   * null, so a 0 is asset 0. Absent on rows written before BF9, where a 0 is
   * an empty slot; the BF9 API reads those so and marks a row when it writes
   * it, and `20261121090000-bf9SlotNullEmpty` converts the rest.
   */
  @Prop({ type: Boolean, required: false })
  slotEmptyNull?: boolean;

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
