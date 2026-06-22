import { ItemType } from '@/modules/assetData/schemas/item.schema';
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
  user_id: Types.ObjectId;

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
}

export type DeleteAccReqDocument = HydratedDocument<DeleteAccReq>;

export const DeleteAccReqSchema = SchemaFactory.createForClass(DeleteAccReq);
