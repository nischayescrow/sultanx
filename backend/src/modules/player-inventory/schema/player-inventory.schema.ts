import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

@Schema({
  _id: false,
  timestamps: false,
  // `isNew` is reserved on Mongoose Document; we intentionally store a
  // "newly acquired" flag under the same key for the garage client contract.
  suppressReservedKeysWarning: true,
})
export class PlayerAsset {
  @Prop({ type: Number, required: true })
  assetId: number;

  @Prop({ type: Boolean, required: false, default: false })
  isNew: boolean;
}

@Schema({ _id: false, timestamps: false })
export class EquippedBadges {
  @Prop({ type: PlayerAsset, required: false, default: null })
  '1': PlayerAsset;

  @Prop({ type: PlayerAsset, required: false, default: null })
  '2': PlayerAsset;

  @Prop({ type: PlayerAsset, required: false, default: null })
  '3': PlayerAsset;
}

@Schema({ _id: false, timestamps: false })
export class EquippedPlayerEmotes {
  @Prop({ type: PlayerAsset, required: false, default: null })
  '1': PlayerAsset;

  @Prop({ type: PlayerAsset, required: false, default: null })
  '2': PlayerAsset;

  @Prop({ type: PlayerAsset, required: false, default: null })
  '3': PlayerAsset;

  @Prop({ type: PlayerAsset, required: false, default: null })
  '4': PlayerAsset;

  @Prop({ type: PlayerAsset, required: false, default: null })
  '5': PlayerAsset;
}

export const EMPTY_BADGE_SLOTS = { 1: null, 2: null, 3: null };
export const EMPTY_EMOTE_SLOTS = {
  1: null,
  2: null,
  3: null,
  4: null,
  5: null,
};

@Schema({
  collection: 'player-inventory',
  timestamps: true,
})
export class PlayerInventory {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    required: true,
    unique: true,
    index: true,
  })
  userId: Types.ObjectId;

  //Player identity
  @Prop({ type: PlayerAsset, required: false, default: null, nullable: true })
  eqpCharacter: PlayerAsset;

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownCharacters: PlayerAsset[];

  @Prop({ type: PlayerAsset, required: false, default: null, nullable: true })
  eqpAvatar: PlayerAsset;

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownAvatars: PlayerAsset[];

  @Prop({ type: PlayerAsset, required: false, default: null, nullable: true })
  eqpAvatarFrame: PlayerAsset;

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownAvatarFrames: PlayerAsset[];

  @Prop({ type: PlayerAsset, required: false, default: null, nullable: true })
  eqpNameCard: PlayerAsset;

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownNameCards: PlayerAsset[];

  @Prop({ type: PlayerAsset, required: false, default: null, nullable: true })
  eqpNameFrame: PlayerAsset;

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownNameFrames: PlayerAsset[];

  //Achievement title
  @Prop({ type: PlayerAsset, required: false, default: null, nullable: true })
  eqpTitle: PlayerAsset;

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownTitles: PlayerAsset[];

  //Garage title
  @Prop({ type: PlayerAsset, required: false, default: null, nullable: true })
  eqpPlayerTitle: PlayerAsset;

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownPlayerTitles: PlayerAsset[];

  @Prop({
    type: EquippedBadges,
    required: false,
    default: () => ({ ...EMPTY_BADGE_SLOTS }),
  })
  eqpBadges: EquippedBadges;

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownBadges: PlayerAsset[];

  @Prop({
    type: EquippedPlayerEmotes,
    required: false,
    default: () => ({ ...EMPTY_EMOTE_SLOTS }),
  })
  eqpPlayerEmotes: EquippedPlayerEmotes;

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownPlayerEmotes: PlayerAsset[];

  @Prop({ type: PlayerAsset, required: false, default: null, nullable: true })
  eqpVictorySpray: PlayerAsset;

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownVictorySprays: PlayerAsset[];

  @Prop({ type: PlayerAsset, required: false, default: null, nullable: true })
  eqpCompanion: PlayerAsset;

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownCompanions: PlayerAsset[];

  //Car
  @Prop({ type: PlayerAsset, required: false, default: null, nullable: true })
  eqpCar: PlayerAsset;

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownCars: PlayerAsset[];

  //Car accessories: owned here, equipped per car in car-config
  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownCarSkins: PlayerAsset[];

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownRims: PlayerAsset[];

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownDecals: PlayerAsset[];

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownExhaustFx: PlayerAsset[];

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownUnderglows: PlayerAsset[];

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownPlateDecos: PlayerAsset[];

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownPlateNumbers: PlayerAsset[];

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownDriftTails: PlayerAsset[];

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownEngineSounds: PlayerAsset[];

  @Prop({ type: [PlayerAsset], required: false, default: [] })
  ownHornSounds: PlayerAsset[];

  createdAt: Date;
  updatedAt: Date;
}

export type PlayerInventoryDocument = HydratedDocument<PlayerInventory>;

export const PlayerInventorySchema =
  SchemaFactory.createForClass(PlayerInventory);
