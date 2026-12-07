import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

@Schema({ _id: false })
export class NotifAsk {
  @Prop({ type: Date, required: true })
  at: Date;

  /** `first_daily_claim` (FTU-06), `first_auction_bid`, `first_sub`. */
  @Prop({ type: String, required: true })
  moment: string;
}

export const NotifAskSchema = SchemaFactory.createForClass(NotifAsk);

/**
 * BF25: the push permission asks of one Captain (Notifications ›
 * Permission: re-ask after 30 d at a new value moment, max 2 lifetime).
 * Server state, never PlayerPrefs.
 */
@Schema({ collection: 'notif_reasks', timestamps: true })
export class NotifReask {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ type: [NotifAskSchema], default: [] })
  asks: NotifAsk[];
}

export type NotifReaskDocument = HydratedDocument<NotifReask>;
export const NotifReaskSchema = SchemaFactory.createForClass(NotifReask);
NotifReaskSchema.index({ userId: 1 }, { unique: true });
