import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { LocalizedText } from '../../localization/schema/localizedText.schema';
import { GameModeCode } from '../types/game-mode-code';

export enum GameModeStatus {
  NOTACTIVE = 0,
  ACTIVE = 1,
  DELETED = 2,
}

@Schema({
  collection: 'gameModes',
  timestamps: true,
})
export class GameMode {
  @Prop({ type: LocalizedText, required: true })
  name: LocalizedText;

  @Prop({ type: String, required: true, trim: true })
  identity: string;

  /** Canonical mode id (Handoff D8). Backfilled from `identity` by migration. */
  @Prop({ type: String, enum: GameModeCode, required: false })
  code?: GameModeCode;

  @Prop({ type: LocalizedText, required: true })
  purpose: LocalizedText;

  @Prop({ type: String, required: false, trim: true })
  map: string;

  @Prop({ type: Number, required: true, min: 1 })
  players: number;

  /** Session length in minutes. Stored as 2 when an admin leaves it unset. */
  @Prop({ type: Number, required: true, default: 2 })
  sessionTime: number;

  @Prop({
    type: Number,
    enum: GameModeStatus,
    default: GameModeStatus.NOTACTIVE,
  })
  status: GameModeStatus;

  createdAt: Date;
  updatedAt: Date;
}

export type GameModeDocument = HydratedDocument<GameMode>;
export const GameModeSchema = SchemaFactory.createForClass(GameMode);

/** Stable game-facing mode key (e.g. ranked, FreeToPlay). */
GameModeSchema.index(
  { identity: 1 },
  { unique: true, name: 'identity_1_unique' },
);

/** One document per canonical code; rows without a code are ignored. */
GameModeSchema.index(
  { code: 1 },
  {
    unique: true,
    name: 'code_1_unique',
    partialFilterExpression: { code: { $type: 'string' } },
  },
);
