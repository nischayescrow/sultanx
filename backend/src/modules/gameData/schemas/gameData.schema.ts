import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export enum GameDataSource {
  DEFAULT_SYSTEM = 0,
  STORE_SYSTEM = 1,
  REWARD_SYSTEM = 2,
}

export enum CurrencyType {
  COIN = 0,
  TICKET = 1,
}

@Schema({
  collection: 'gameData',
  timestamps: true,
})
export class GameData {
  @Prop({ type: Number, enum: GameDataSource, required: true, index: true })
  source: GameDataSource;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'AssetData', required: true })
  assetRefId: Types.ObjectId;

  @Prop({
    type: Number,
    enum: CurrencyType,
    required: false,
    default: undefined,
  })
  currencyType?: CurrencyType;

  @Prop({ type: Number, required: true })
  quantity: number;

  @Prop({ type: Boolean, default: false })
  isConsumable: boolean;

  @Prop({ type: Boolean, default: false })
  isTradable: boolean;

  @Prop({ type: Date, default: null })
  expiresAt: Date;

  @Prop({ type: Boolean, default: false })
  isActive: boolean;

  createdAt: Date;
  updatedAt: Date;
}

export type GameDataDocument = HydratedDocument<GameData>;
export const GameDataSchema = SchemaFactory.createForClass(GameData);

// @Prop({ type: Number, required: false, default: undefined })
// price: number;

// @Prop({
//   type: Number,
//   enum: CurrencyType,
//   required: false,
//   default: undefined,
// })
// priceCurrency?: CurrencyType;
