import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

/**
 * How a player left a name: `card` (a Rename Card; also every pre-M16 row),
 * `switch` (a free My names switch, Auth #23) or `removed` (removed by
 * moderation, Customer Support #9; M21).
 */
export type UserNameHistoryKind = 'card' | 'switch' | 'removed';

/**
 * Every previous Username of a player (Authentication AU-R18): kept forever,
 * never issued to another player. Checked on sign-up and rename.
 */
@Schema({
  collection: 'user_name_history',
  timestamps: false,
  versionKey: false,
})
export class UserNameHistory {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ type: String, required: true })
  name: string;

  @Prop({ type: Date, required: true })
  changedAt: Date;

  /**
   * How the player left this name (`UserNameHistoryKind`). Only `card` rows
   * (and rows without a kind) use a Rename Card. A `removed` name never
   * returns to My names and stays blocked for its owner too (M21).
   */
  @Prop({ type: String, required: false, default: undefined })
  kind?: UserNameHistoryKind;
}

export type UserNameHistoryDocument = HydratedDocument<UserNameHistory>;

export const UserNameHistorySchema =
  SchemaFactory.createForClass(UserNameHistory);

UserNameHistorySchema.index({ name: 1 });
UserNameHistorySchema.index({ userId: 1, changedAt: -1 });
