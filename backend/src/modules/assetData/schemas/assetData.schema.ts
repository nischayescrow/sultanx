import { LocalizedText } from '@/modules/localization/schema/localizedText.schema';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export enum AssetType {
  // player identity
  'CHARACTER' = 'character',
  'NAME_CARD' = 'name_card',
  'NAME_FRAME' = 'name_frame',
  'PHOTO' = 'photo',
  'PHOTO_FRAME' = 'photo_frame',
  'PLAYER_TITLE' = 'player_title',
  'TITLE' = 'title',
  'AURA' = 'aura',
  'BADGE' = 'badge',

  //Car accesories
  'EXHAUST_FX' = 'exhaust_fx',
  'NEON_UNDERGLOW' = 'neon_underglow',
  'NUMBER_PLATE_DECORATION' = 'number_plate_decoration',
  'NUMBER_PLATE_NUMBER' = 'number_plate_number',
  'CAR_MODEL' = 'car_model',
  'CAR_SKIN' = 'car_skin',
  'DECAL' = 'decal',
  'RIM' = 'rim',
  'DRIFT_TRAIL' = 'drift_trail',
  'ENGINE_SOUND_PACK' = 'engine_sound_pack',
  'HORN_SOUND' = 'horn_sound',
  'TIRE_SMOKE' = 'tire_smoke',

  //other assets
  'EMOTE' = 'emote',
  'POST_MATCH_STAMP' = 'post_match_stamp',
  'COMPANION' = 'companion',
  'STICKER_PACK' = 'sticker_pack',

  //Combo
  'COMBO' = 'combo',

  //Currency
  'CURRENCY' = 'currency',

  //XP
  'XP' = 'xp',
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
  MYTHIC = 'mythic',
  ROYAL = 'royal',
}

@Schema({ _id: false })
export class AssetMetaData {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'Car',
    default: undefined,
  })
  carRefId?: Types.ObjectId;

  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'AssetData',
    default: undefined,
  })
  carAssetRefId?: Types.ObjectId;

  /** Numeric mirror of carAssetRefId's assetId, so equip checks need no join. */
  @Prop({ type: Number, default: undefined })
  parentAssetId?: number;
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

  @Prop({ type: Number, required: true, index: true })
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

AssetDataSchema.index({ assetType: 1, assetId: 1 }, { unique: true });
