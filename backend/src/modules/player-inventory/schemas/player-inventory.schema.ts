import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

/** Minimal schema for admin hard-delete of player-inventory collection. */
@Schema({
  collection: 'player-inventory',
  timestamps: true,
  strict: false,
})
export class PlayerInventory {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    required: true,
    unique: true,
    index: true,
  })
  userId: Types.ObjectId;
}

export type PlayerInventoryDocument = HydratedDocument<PlayerInventory>;
export const PlayerInventorySchema =
  SchemaFactory.createForClass(PlayerInventory);
