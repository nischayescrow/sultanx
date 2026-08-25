import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import { RankSubTier } from '@/modules/player-rank-state/schemas/player-rank-state.schema';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export enum RankProgressReason {
  PROMOTE = 'PROMOTE',
  DEMOTE = 'DEMOTE',
  SHIELD_ABSORB = 'SHIELD_ABSORB',
  DECAY = 'DECAY',
}

@Schema({
  collection: 'rank-progress',
})
export class RankProgress {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ type: Number, enum: PlayerRankNo, default: PlayerRankNo.SALIK })
  prevRank: PlayerRankNo;

  @Prop({ type: Number, enum: PlayerRankNo, default: PlayerRankNo.SALIK })
  currentRank: PlayerRankNo;

  @Prop({ type: Number, enum: RankSubTier, required: false })
  prevSubTier?: RankSubTier;

  @Prop({ type: Number, enum: RankSubTier, required: false })
  currentSubTier?: RankSubTier;

  @Prop({ type: Number, required: false, index: true })
  seasonId?: number;

  @Prop({
    type: String,
    enum: RankProgressReason,
    required: false,
  })
  reason?: RankProgressReason;

  @Prop({ type: Number, required: false })
  rankXpDelta?: number;

  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'MatchHistory',
    required: false,
  })
  matchId?: Types.ObjectId;

  @Prop({ type: Date, required: true })
  changedAt: Date;

  /** Present for rank-up rewards; optional for demote / shield / decay audits. */
  @Prop({ type: SchemaTypes.ObjectId, ref: 'RewardTrnx', required: false })
  gameDataTrnxId?: Types.ObjectId;
}

export type RankProgressDocument = HydratedDocument<RankProgress>;
export const RankProgressSchema = SchemaFactory.createForClass(RankProgress);
