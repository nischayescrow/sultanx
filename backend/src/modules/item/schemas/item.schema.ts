import { LocalizedText } from '@/modules/localization/schema/localizedText.schema';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export enum ItemType {
  // player identity
  'CHARACTER' = 'character',
  'NAME_CARD' = 'name_card',
  'NAME_FRAME' = 'name_frame',
  'PHOTO' = 'photo',
  'PHOTO_FRAME' = 'photo_frame',
  'PLAYER_TITLE' = 'player_title',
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
  'DRIFT_TRAIL' = 'drift_trail',
  'ENGINE_SOUND_PACK' = 'engine_sound_pack',
  'HORN_SOUND' = 'horn_sound',
  'TIRE_SMOKE' = 'tire_smoke',

  //other
  'EMOTE_2D' = 'emote_2d',
  'POST_MATCH_STAMP' = 'post_match_stamp',
  'COMPANION' = 'companion',
  'STICKER_PACK' = 'sticker_pack',

  //Combo
  'COMBO' = 'combo',
}

export enum ItemRarity {
  COMMON = 'common',
  RARE = 'rare',
  EPIC = 'epic',
  LEGENDARY = 'legendary',
  MYTHIC = 'mythic',
}

@Schema({
  collection: 'items',
  timestamps: true,
})
export class Item {
  @Prop({ type: LocalizedText, required: true })
  name: LocalizedText;

  @Prop({ type: String, enum: ItemType, required: true })
  type: ItemType;

  @Prop({ type: LocalizedText, default: null })
  description: LocalizedText;

  @Prop({ type: String, enum: ItemRarity, required: true })
  rarity: ItemRarity;

  @Prop({ type: Boolean, default: false })
  isActive: boolean;

  createdAt: Date;
  updatedAt: Date;
}

export type ItemDocument = HydratedDocument<Item>;
export const ItemSchema = SchemaFactory.createForClass(Item);
