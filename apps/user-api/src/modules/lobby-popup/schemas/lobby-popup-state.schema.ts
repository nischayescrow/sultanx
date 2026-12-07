import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

/**
 * When a Captain last saw one Lobby popup, for its cooldown and caps (M05).
 * One row per (user, popup); impressions are not stored one by one.
 */
@Schema({
  collection: 'lobby_popup_states',
  timestamps: { createdAt: true, updatedAt: true },
})
export class LobbyPopupState {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  /** `POP-###` from the `popups` config key. */
  @Prop({ type: String, required: true })
  popupId: string;

  @Prop({ type: Date, required: true })
  lastShownAt: Date;

  /** Client id of the last impression; a replay of it is not counted again. */
  @Prop({ type: String, required: true })
  lastImpressionId: string;

  /** Asia/Riyadh day of `dayCount`, `YYYY-MM-DD`. */
  @Prop({ type: String, required: true })
  dayKey: string;

  @Prop({ type: Number, required: true, min: 0 })
  dayCount: number;

  /** Window start the `windowCount` belongs to (a new window starts at 0). */
  @Prop({ type: Date, required: true })
  windowFrom: Date;

  @Prop({ type: Number, required: true, min: 0 })
  windowCount: number;

  createdAt: Date;
  updatedAt: Date;
}

export type LobbyPopupStateDocument = HydratedDocument<LobbyPopupState>;
export const LobbyPopupStateSchema =
  SchemaFactory.createForClass(LobbyPopupState);

LobbyPopupStateSchema.index(
  { userId: 1, popupId: 1 },
  { unique: true, name: 'userId_1_popupId_1_unique' },
);
