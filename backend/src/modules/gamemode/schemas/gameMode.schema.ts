import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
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
  @Prop({ type: LocalizedText, required: true, unique: true })
  name: LocalizedText;

  @Prop({ type: String, required: true, trim: true })
  identity: string;

  @Prop({ type: LocalizedText, required: true })
  purpose: LocalizedText;

  @Prop({ type: String, required: false, trim: true })
  map: string;

  @Prop({ type: Number, required: true })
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
