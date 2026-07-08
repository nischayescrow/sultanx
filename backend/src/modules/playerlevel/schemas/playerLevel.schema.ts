import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { LocalizedText } from '../../localization/schema/localizedText.schema';

export enum PlayerLevelStatus {
  NOTACTIVE = 0,
  ACTIVE = 1,
  DELETED = 2,
}

@Schema({
  collection: 'playerLevels',
  timestamps: true,
})
export class PlayerLevel {
  @Prop({ type: Number, required: true, unique: true, trim: true })
  level: number;

  @Prop({ type: Number, required: true, trim: true })
  xpToLevel: number;

  @Prop({ type: LocalizedText, required: true, trim: true })
  displayName: LocalizedText;

  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'GameData',
    required: true,
  })
  rewardId: Types.ObjectId;

  @Prop({
    type: Number,
    enum: PlayerLevelStatus,
    default: PlayerLevelStatus.NOTACTIVE,
  })
  status: number;

  createdAt?: Date;
  updatedAt?: Date;
}

export type PlayerLevelDocument = HydratedDocument<PlayerLevel>;
export const PlayerLevelSchema = SchemaFactory.createForClass(PlayerLevel);
