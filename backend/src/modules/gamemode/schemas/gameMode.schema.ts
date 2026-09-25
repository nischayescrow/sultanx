import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { LocalizedText } from '../../localization/schema/localizedText.schema';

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

  @Prop({ type: LocalizedText, required: true })
  purpose: LocalizedText;

  @Prop({ type: String, required: false, trim: true })
  map: string;

  @Prop({ type: Number, required: true, min: 1 })
  players: number;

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
GameModeSchema.index({ identity: 1 }, { unique: true, name: 'identity_1_unique' });
