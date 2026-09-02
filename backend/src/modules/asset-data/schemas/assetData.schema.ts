import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { LocalizedText } from '../../localization/schema/localizedText.schema';

export enum AssetType {
  CHARACTER = 'character',
  NAME_CARD = 'name_card',
  NAME_FRAME = 'name_frame',
  PHOTO = 'photo',
  PHOTO_FRAME = 'photo_frame',
  PLAYER_TITLE = 'player_title',
  AURA = 'aura',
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
  EMOTE = 'emote',
  POST_MATCH_STAMP = 'post_match_stamp',
  COMPANION = 'companion',
  COMBO = 'combo',
  CURRENCY = 'currency',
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

  /** Default car_skin assetId for car_model assets. */
  @Prop({ type: Number, default: undefined })
  defaultSkinAssetId?: number;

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

  @Prop({ type: String, required: false, default: undefined })
  displayNumber?: string;

  @Prop({ type: Number, required: false, default: undefined, min: 1 })
  globalSupply?: number;
}

@Schema({ collection: 'assetData', timestamps: true })
export class AssetData {
  @Prop({ type: LocalizedText, required: true })
  assetName: LocalizedText;

  @Prop({ type: String, enum: AssetType, required: true, index: true })
  assetType: AssetType;

  @Prop({ type: Number, enum: CurrencyType, default: undefined })
  currencyType?: CurrencyType;

  @Prop({ type: Number, required: true, index: true })
  assetId: number;

  @Prop({ type: LocalizedText, default: null })
  description: LocalizedText | null;

  @Prop({ type: String, enum: AssetRarity, default: undefined })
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

AssetDataSchema.index({ assetType: 1, assetId: 1 }, { unique: true });
