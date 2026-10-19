import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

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
}

export type UserNameHistoryDocument = HydratedDocument<UserNameHistory>;

export const UserNameHistorySchema =
  SchemaFactory.createForClass(UserNameHistory);

UserNameHistorySchema.index({ name: 1 });
UserNameHistorySchema.index({ userId: 1, changedAt: -1 });
