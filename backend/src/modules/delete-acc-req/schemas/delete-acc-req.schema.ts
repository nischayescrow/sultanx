import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export enum DeleteAccReqStatus {
  PENDING = 'pending',
  DELETING = 'deleting',
  CANCELLED = 'cancelled',
  COMPLETED = 'completed',
}

@Schema({
  collection: 'account-deletion-requests',
})
export class DeleteAccReq {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  })
  userId: Types.ObjectId;

  @Prop({
    type: String,
    enum: DeleteAccReqStatus,
    default: DeleteAccReqStatus.PENDING,
  })
  status: DeleteAccReqStatus;

  @Prop({
    type: Date,
    default: Date.now,
    required: true,
    index: true,
  })
  requestedAt: Date;

  @Prop({
    type: Date,
    required: true,
    index: true,
  })
  deleteAt: Date;

  @Prop({
    type: Date,
    default: null,
  })
  deletedAt?: Date;

  @Prop({
    type: Date,
    default: null,
  })
  cancelledAt?: Date;

  /** Purge step ids already finished (idempotent resume on cron retry). */
  @Prop({ type: [String], default: [] })
  completedSteps: string[];

  @Prop({ type: Number, default: 0 })
  attempts: number;

  @Prop({ type: String, default: null })
  lastError?: string | null;

  @Prop({ type: Date, default: null })
  lastAttemptAt?: Date | null;

  /**
   * Mirrors DriftGame: show the board rows again as "Deleted Captain" once the
   * account row is gone (Legal Rule 3). The game decides it on the first
   * attempt unless the row already carries it; an admin delete sets it before
   * it blocks the account, so a normal player is not treated as banned.
   */
  @Prop({ type: Boolean, default: null })
  boardUnhide?: boolean | null;
}

export type DeleteAccReqDocument = HydratedDocument<DeleteAccReq>;

export const DeleteAccReqSchema = SchemaFactory.createForClass(DeleteAccReq);

DeleteAccReqSchema.index({ status: 1, deleteAt: 1 });
