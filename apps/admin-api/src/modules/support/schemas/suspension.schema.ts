import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export enum SuspensionStatus {
  ACTIVE = 'active',
  ENDED = 'ended',
  REVERSED = 'reversed',
}

/**
 * DriftGame's `suspensions` (M13), read only: DriftGame writes every row
 * through `/support/admin`. No indexes here; DriftGame owns them.
 */
@Schema({ collection: 'suspensions', timestamps: true, autoIndex: false })
export class Suspension {
  @Prop({ type: String, required: true })
  caseNo: string;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ type: Date, default: null })
  endsAt: Date | null;

  @Prop({ type: String, enum: SuspensionStatus, required: true })
  status: SuspensionStatus;
}

export type SuspensionDocument = HydratedDocument<Suspension>;
export const SuspensionSchema = SchemaFactory.createForClass(Suspension);
