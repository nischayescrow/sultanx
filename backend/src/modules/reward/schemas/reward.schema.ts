import { LocalizedText } from '@/modules/localization/schema/localizedText.schema';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export enum RewardType {
  ITEM = 0,
  CURRENCY = 1,
}

export enum RewardCurrType {
  COIN = 'coin',
  TICKET = 'ticket',
  XP = 'xp',
}

@Schema({ _id: false })
export class RewardCurrency {
  @Prop({ type: LocalizedText, required: true })
  name: LocalizedText;

  @Prop({ type: String, enum: RewardCurrType, required: true })
  type: RewardCurrType;
}

@Schema({
  collection: 'reward',
  timestamps: true,
})
export class Reward {
  @Prop({ type: Number, enum: RewardType, required: true })
  reward_type: RewardType;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'Item', required: false })
  item_id?: Types.ObjectId;

  @Prop({ type: RewardCurrency, required: false })
  currency?: RewardCurrency;

  @Prop({ type: Number, required: true })
  image_no: number;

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

export type RewardDocument = HydratedDocument<Reward>;
export const RewardSchema = SchemaFactory.createForClass(Reward);
