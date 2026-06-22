import { ItemRarity, ItemType } from '@/modules/assetData/schemas/item.schema';
import { LocalizedText } from '@/modules/localization/schema/localizedText.schema';
import {
  RewardCurrType,
  RewardType,
} from '@/modules/gameData/schemas/gameData.schema';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export enum RewardReason {
  DAILY_REWARD = 'daily_reward',
  LEVEL_UP = 'level_up',
  RANK_UP = 'rank_up',
  ACHIEVEMENT = 'achievement',
  DEFAULT_ASSESTS = 'default_assets',
}

@Schema({
  collection: 'reward-transaction',
  timestamps: true,
})
export class RewardTrnx {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    require: true,
  })
  user_id: Types.ObjectId;

  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'DailyReward',
    required: false,
  })
  cycle_id?: Types.ObjectId;

  @Prop({
    type: Date,
    required: true,
  })
  reward_date: Date;

  @Prop({ type: LocalizedText, required: true })
  reward_name: LocalizedText;

  @Prop({ type: Number, enum: RewardType, required: true })
  reward_type: RewardType;

  @Prop({ type: String, enum: RewardReason, required: true })
  reward_reason: string;

  @Prop({ type: String, enum: ItemType, required: false })
  item_type?: ItemType;

  @Prop({ type: String, enum: RewardCurrType, required: false })
  currency_type?: RewardCurrType;

  @Prop({ type: Number, required: true })
  image_no: number;

  @Prop({ type: LocalizedText, default: null })
  reward_description: LocalizedText;

  @Prop({ type: String, enum: ItemRarity, required: false })
  item_rarity?: string;

  @Prop({ type: Number, required: true })
  quantity: number;

  @Prop({ type: Boolean, default: false })
  isConsumable: boolean;

  @Prop({ type: Boolean, default: false })
  isTradable: boolean;

  @Prop({ type: Date, default: null })
  expiresAt: Date;

  createAt: Date;
  updatedAt: Date;
}

export type RewardTrnxDocument = HydratedDocument<RewardTrnx>;
export const RewardTrnxSchema = SchemaFactory.createForClass(RewardTrnx);
