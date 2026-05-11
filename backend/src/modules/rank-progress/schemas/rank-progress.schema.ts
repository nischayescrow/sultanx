import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export enum PlayerRank {
  SALIK = 0,
  SAQR = 1,
  FURSAN = 2,
  AMEER = 3,
  MALIK = 4,
  SULTAN_X = 5,
}

@Schema({
  collection: 'rank-progress',
})
export class RankProgress {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  user_id: Types.ObjectId;

  @Prop({ type: Number, enum: PlayerRank, default: PlayerRank.SALIK })
  prev_rank: number;

  @Prop({ type: Number, enum: PlayerRank, default: PlayerRank.SALIK })
  current_rank: number;

  @Prop({ type: Date, required: true })
  changed_at: Date;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'RewardTrnx', required: true })
  reward_trnx_id: Types.ObjectId;
}

export type RankProgressDocument = HydratedDocument<RankProgress>;
export const RankProgressSchema = SchemaFactory.createForClass(RankProgress);
