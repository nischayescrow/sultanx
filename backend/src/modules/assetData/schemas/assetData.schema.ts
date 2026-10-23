import { LocalizedText } from '@/modules/localization/schema/localizedText.schema';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export enum AssetType {
  // player identity
  CHARACTER = 'character',
  NAME_CARD = 'name_card',
  NAME_FRAME = 'name_frame',
  PHOTO = 'photo',
  PHOTO_FRAME = 'photo_frame',
  PLAYER_TITLE = 'player_title',
  AURA = 'aura',

  //Car accesories
  EXHAUST_FX = 'exhaust_fx',
  NEON_UNDERGLOW = 'neon_underglow',
  NUMBER_PLATE_NUMBER = 'number_plate_number',
  CAR_MODEL = 'car_model',
  CAR_SKIN = 'car_skin',
  DECAL = 'decal',
  RIM = 'rim',
  DRIFT_TRAIL = 'drift_trail',
  ENGINE_SOUND = 'engine_sound',
  HORN_SOUND = 'horn_sound',

  //other assets
  EMOTE = 'emote',
  POST_MATCH_STAMP = 'post_match_stamp',
  COMPANION = 'companion',

  //Combo
  COMBO = 'combo',

  //Currency
  CURRENCY = 'currency',

  //XP
  XP = 'xp',
}

export enum CurrencyType {
  COIN = 0,
  TICKET = 1,
}

export enum AssetRarity {
  COMMON = 'common',
  RARE = 'rare',
  EPIC = 'epic',
  LEGENDARY = 'legendary',
  ROYAL = 'royal',
}

/** Number plate economy tier (see plate auction GDD). */
export enum PlateTier {
  ULTRA_RARE = 'ultra_rare',
  RARE = 'rare',
  MID = 'mid',
  MASS = 'mass',
  EARNED = 'earned',
}

export enum PlateDistribution {
  AUCTION = 'auction',
  DROP = 'drop',
  FIXED = 'fixed',
  GAMEPLAY = 'gameplay',
  AUCTION_OR_DROP = 'auction_or_drop',
}

export enum PlateOwnershipModel {
  SEASONAL_LEASE = 'seasonal_lease',
  PERMANENT = 'permanent',
}

@Schema({ _id: false })
export class AssetMetaData {
  /** Parent car_model assetId for car-bound cosmetics; equip checks need no join. */
  @Prop({ type: Number, default: undefined })
  parentAssetId?: number;

  /** Plate catalog — only for NUMBER_PLATE_NUMBER assets. */
  @Prop({ type: String, enum: PlateTier, required: false, default: undefined })
  plateTier?: PlateTier;

  @Prop({
    type: String,
    enum: PlateDistribution,
    required: false,
    default: undefined,
  })
  plateDistribution?: PlateDistribution;

  @Prop({
    type: String,
    enum: PlateOwnershipModel,
    required: false,
    default: undefined,
  })
  plateOwnershipModel?: PlateOwnershipModel;

  /** Display text shown on the plate (e.g. 0007, SULTAN). */
  @Prop({ type: String, required: false, default: undefined })
  displayNumber?: string;

  /** Global supply cap; `1` for 1-of-1 scarce plates. */
  @Prop({ type: Number, required: false, default: undefined, min: 1 })
  globalSupply?: number;

  /** Permanent GDD item id (`PREFIX-###`, e.g. NFR-S01). */
  @Prop({ type: String, required: false, default: undefined })
  itemCode?: string;

  /** Hidden item: never sold or listed in the store; only the server grants it. */
  @Prop({ type: Boolean, required: false, default: undefined })
  hidden?: boolean;
}

@Schema({
  collection: 'assetData',
  timestamps: true,
})
export class AssetData {
  @Prop({ type: LocalizedText, required: true })
  assetName: LocalizedText;

  @Prop({ type: String, enum: AssetType, required: true, index: true })
  assetType: AssetType;

  @Prop({
    type: Number,
    enum: CurrencyType,
    required: false,
    default: undefined,
  })
  currencyType?: CurrencyType;

  @Prop({ type: Number, required: true })
  assetId: number;

  @Prop({ type: LocalizedText, default: null })
  description: LocalizedText;

  @Prop({
    type: String,
    enum: AssetRarity,
    required: false,
    default: undefined,
  })
  rarity?: AssetRarity;

  @Prop({ type: AssetMetaData, default: undefined, required: false })
  metaData?: AssetMetaData;

  @Prop({ type: Boolean, default: false })
  isActive: boolean;

  createdAt: Date;
  updatedAt: Date;
}

export type AssetDataDocument = HydratedDocument<AssetData>;
export const AssetDataSchema = SchemaFactory.createForClass(AssetData);

/** One catalog row per asset type + numeric asset id. */
AssetDataSchema.index(
  { assetType: 1, assetId: 1 },
  { unique: true, name: 'assetType_assetId_unique' },
);
