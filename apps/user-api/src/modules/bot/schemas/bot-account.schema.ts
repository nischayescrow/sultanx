import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

/**
 * A permanent bot account (P1 T16, Handoff D2, Game Modes R30/R36). The user
 * document is an ordinary player account; only this collection knows it is
 * a bot, so no player-facing API can mark it. Leased to one match at a time.
 */
@Schema({ collection: 'bot_accounts', timestamps: true, versionKey: false })
export class BotAccount {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ type: Boolean, required: true, default: true })
  active: boolean;

  /** Free once this time has passed (the lease ends with the match). */
  @Prop({ type: Date, required: true, default: () => new Date(0) })
  leasedUntil: Date;

  @Prop({ type: SchemaTypes.ObjectId, default: null })
  leasedMatchId: Types.ObjectId | null;

  createdAt?: Date;
  updatedAt?: Date;
}

export type BotAccountDocument = HydratedDocument<BotAccount>;
export const BotAccountSchema = SchemaFactory.createForClass(BotAccount);

BotAccountSchema.index(
  { userId: 1 },
  { unique: true, name: 'userId_1_unique' },
);
BotAccountSchema.index(
  { active: 1, leasedUntil: 1 },
  { name: 'active_1_leasedUntil_1' },
);
