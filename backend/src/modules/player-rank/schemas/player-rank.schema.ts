import { LocalizedText } from '@/modules/localization/schema/localizedText.schema';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export enum PlayerRankStatus {
  NOTACTIVE = 0,
  ACTIVE = 1,
  DELETED = 2,
}

@Schema({
  collection: 'player-rank',
  timestamps: true,
})
export class PlayerRank {
  @Prop({ type: Number, required: true, unique: true })
  rank: number;

  @Prop({ type: Number, required: true })
  xpToRank: number;

  @Prop({ type: LocalizedText, required: true, trim: true })
  displayName: LocalizedText;

  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'GameData',
    required: true,
  })
  rewardId: Types.ObjectId;

  @Prop({
    type: Number,
    enum: PlayerRankStatus,
    default: PlayerRankStatus.NOTACTIVE,
  })
  status: number;

  createdAt?: Date;
  updatedAt?: Date;
}

export type PlayerRankDocument = HydratedDocument<PlayerRank>;
export const PlayerRankSchema = SchemaFactory.createForClass(PlayerRank);
