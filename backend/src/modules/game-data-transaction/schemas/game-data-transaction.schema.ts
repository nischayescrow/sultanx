import {
  AssetRarity,
  AssetType,
} from '@/modules/assetData/schemas/assetData.schema';
import {
  CurrencyType,
  GameDataSource,
} from '@/modules/gameData/schemas/gameData.schema';
import { LocalizedText } from '@/modules/localization/schema/localizedText.schema';

import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

// export enum RewardReason {
//   DAILY_REWARD = 'daily_reward',
//   LEVEL_UP = 'level_up',
//   RANK_UP = 'rank_up',
//   ACHIEVEMENT = 'achievement',
//   DEFAULT_ASSESTS = 'default_assets',
// }

export enum GameDataTrxnType {
  DEBIT = 0,
  CREDIT = 1,
}

@Schema({
  collection: 'game-data-transactions',
  timestamps: true,
})
export class GameDataTrxn {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    require: true,
  })
  userId: Types.ObjectId;

  @Prop({ type: Number, enum: GameDataSource, required: true, index: true })
  source: GameDataSource;

  @Prop({ type: LocalizedText, required: true })
  assetName: LocalizedText;

  @Prop({ type: String, enum: AssetType, required: true })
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
  assetDescription: LocalizedText;

  @Prop({ type: String, enum: AssetRarity, required: false })
  rarity?: AssetRarity;

  @Prop({ type: Number, required: true })
  quantity: number;

  @Prop({ type: Number, enum: GameDataTrxnType, required: true })
  transactionType: GameDataTrxnType;

  @Prop({ type: Boolean, default: false })
  isConsumable: boolean;

  @Prop({ type: Boolean, default: false })
  isTradable: boolean;

  @Prop({ type: Date, default: null })
  expiresAt: Date;

  createAt: Date;
  updatedAt: Date;
}

export type GameDataTrxnDocument = HydratedDocument<GameDataTrxn>;
export const GameDataTrxnSchema = SchemaFactory.createForClass(GameDataTrxn);
