import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { MissionProgressStatus } from '../../mission/types/mission.type';

/**
 * Ledger of mission completions / claims.
 * Created when a mission becomes COMPLETED; updated with reward audit on CLAIMED.
 */
@Schema({
  collection: 'mission-progress-transactions',
  timestamps: true,
})
export class MissionProgressTransaction {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  })
  userId: Types.ObjectId;

  @Prop({ type: Number, required: true, index: true })
  seasonId: number;

  /** Catalog missionId (numeric). */
  @Prop({ type: Number, required: true, index: true })
  missionId: number;

  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'MissionProgress',
    required: true,
    index: true,
  })
  missionProgressId: Types.ObjectId;

  /** Catalog mission reward (GameData). */
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'GameData',
    required: true,
  })
  rewardId: Types.ObjectId;

  /**
   * Ledger status for this mission attempt.
   * COMPLETED = eligible to claim; CLAIMED = reward granted.
   */
  @Prop({
    type: String,
    enum: [
      MissionProgressStatus.COMPLETED,
      MissionProgressStatus.CLAIMED,
      MissionProgressStatus.EXPIRED,
    ],
    default: MissionProgressStatus.COMPLETED,
    index: true,
  })
  status: MissionProgressStatus;

  @Prop({ type: Date, required: true })
  completedAt: Date;

  @Prop({ type: Date, default: null })
  claimedAt: Date | null;

  /** Reward GameDataTrxn created when the user claims. Null means not granted. */
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'GameDataTrxn',
    default: null,
  })
  gameDataTrnxId: Types.ObjectId | null;

  /** Player has seen the mission-complete popup. */
  @Prop({ type: Boolean, required: true, default: false })
  acked: boolean;

  createdAt?: Date;
  updatedAt?: Date;
}

export type MissionProgressTransactionDocument =
  HydratedDocument<MissionProgressTransaction>;

export const MissionProgressTransactionSchema = SchemaFactory.createForClass(
  MissionProgressTransaction,
);

MissionProgressTransactionSchema.index(
  { userId: 1, seasonId: 1, missionId: 1 },
  { unique: true },
);
MissionProgressTransactionSchema.index({ userId: 1, status: 1 });
MissionProgressTransactionSchema.index(
  { userId: 1, acked: 1 },
  { name: 'mission_progress_trxn_user_acked' },
);
