import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export enum PlateLeaseSource {
  AUCTION = 'auction',
  DROP = 'drop',
  REWARD = 'reward',
  ADMIN = 'admin',
}

@Schema({
  collection: 'plate_lease_registry',
  timestamps: true,
})
export class PlateLeaseRegistry {
  @Prop({ type: Number, required: true, index: true })
  plateAssetId: number;

  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  })
  holderUserId: Types.ObjectId;

  @Prop({ type: Number, required: true, index: true })
  seasonId: number;

  @Prop({ type: Date, required: true, index: true })
  expiresAt: Date;

  @Prop({ type: String, enum: PlateLeaseSource, required: true })
  source: PlateLeaseSource;

  @Prop({ type: Boolean, default: true, index: true })
  isActive: boolean;

  createdAt?: Date;
  updatedAt?: Date;
}

export type PlateLeaseRegistryDocument = HydratedDocument<PlateLeaseRegistry>;

export const PlateLeaseRegistrySchema =
  SchemaFactory.createForClass(PlateLeaseRegistry);

PlateLeaseRegistrySchema.index(
  { plateAssetId: 1 },
  { unique: true, partialFilterExpression: { isActive: true } },
);
PlateLeaseRegistrySchema.index({ holderUserId: 1, isActive: 1 });
PlateLeaseRegistrySchema.index({ isActive: 1, expiresAt: 1 });
