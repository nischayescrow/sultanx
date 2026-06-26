import { PlayerRankName } from '@/modules/user/schemas/user.schema';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

@Schema({
  collection: 'rank-progress',
})
export class RankProgress {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ type: Number, enum: PlayerRankName, default: PlayerRankName.SALIK })
  prevRank: PlayerRankName;

  @Prop({ type: Number, enum: PlayerRankName, default: PlayerRankName.SALIK })
  currentRank: PlayerRankName;

  @Prop({ type: Date, required: true })
  changedAt: Date;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'RewardTrnx', required: true })
  gameDataTrnxId: Types.ObjectId;
}

export type RankProgressDocument = HydratedDocument<RankProgress>;
export const RankProgressSchema = SchemaFactory.createForClass(RankProgress);
