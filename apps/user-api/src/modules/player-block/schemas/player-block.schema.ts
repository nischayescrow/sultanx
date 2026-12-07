import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

/**
 * One Captain blocking another (Friend System R21–R25). Directed: the blocked
 * player cannot find the blocker, send them requests or appear in their Recent
 * Players; neither side is told (R23). Unblock is Settings › Blocked (SET-13).
 */
@Schema({ collection: 'player_blocks', timestamps: true })
export class PlayerBlock {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  blockerId: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  blockedId: Types.ObjectId;

  createdAt?: Date;
  updatedAt?: Date;
}

export type PlayerBlockDocument = HydratedDocument<PlayerBlock>;
export const PlayerBlockSchema = SchemaFactory.createForClass(PlayerBlock);

/** One row per pair; SET-13 lists newest first. */
PlayerBlockSchema.index(
  { blockerId: 1, blockedId: 1 },
  { unique: true, name: 'blocker_blocked_unique' },
);
/** "Who blocked me" lookups for search and requests. */
PlayerBlockSchema.index({ blockedId: 1 }, { name: 'blocked_1' });
