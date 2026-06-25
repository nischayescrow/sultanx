import { PlayerRankName } from '@/modules/user/schemas/user.schema';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

@Schema({
  collection: 'rank-progress',
})
export class RankProgress {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  user_id: Types.ObjectId;

  @Prop({ type: Number, enum: PlayerRankName, default: PlayerRankName.SALIK })
  prev_rank: PlayerRankName;

  @Prop({ type: Number, enum: PlayerRankName, default: PlayerRankName.SALIK })
  current_rank: PlayerRankName;

  @Prop({ type: Date, required: true })
  changed_at: Date;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'RewardTrnx', required: true })
  reward_trnx_id: Types.ObjectId;
}

export type RankProgressDocument = HydratedDocument<RankProgress>;
export const RankProgressSchema = SchemaFactory.createForClass(RankProgress);
