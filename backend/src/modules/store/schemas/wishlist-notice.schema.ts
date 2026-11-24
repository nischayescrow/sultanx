import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

/** The in-app card (ECO-05e/f/g) for the last NT-012 sent. */
@Schema({ _id: false })
export class WishNoticeCard {
  @Prop({ type: String, required: true }) kind: string;
  @Prop({ type: String, required: true }) code: string;
  @Prop({ type: Number, required: true }) have: number;
  @Prop({ type: Number, required: true }) price: number;
  @Prop({ type: Number, default: null }) was: number | null;
  @Prop({ type: Number, default: null }) pct: number | null;
  @Prop({ type: Date, required: true }) at: Date;
  @Prop({ type: Date, required: true }) expiresAt: Date;
  /** "Not now", the ✕ or "View item". */
  @Prop({ type: Date, default: null }) dismissedAt: Date | null;
}
const WishNoticeCardSchema = SchemaFactory.createForClass(WishNoticeCard);

/**
 * M22 NT-012 state per Captain: the week of the last wishlist push (max one a
 * week), the once-per-cause keys already used, and the in-app card.
 */
@Schema({ collection: 'wishlist_notices', timestamps: true })
export class WishlistNotice {
  @Prop({ type: SchemaTypes.ObjectId, required: true })
  userId: Types.ObjectId;

  /** Riyadh Monday key of the last NT-012 push. */
  @Prop({ type: String, default: null }) weekKey: string | null;

  @Prop({ type: [String], default: [] }) sent: string[];

  @Prop({ type: WishNoticeCardSchema, default: null })
  card: WishNoticeCard | null;

  createdAt?: Date;
  updatedAt?: Date;
}

export type WishlistNoticeDocument = HydratedDocument<WishlistNotice>;
export const WishlistNoticeSchema =
  SchemaFactory.createForClass(WishlistNotice);

WishlistNoticeSchema.index(
  { userId: 1 },
  { unique: true, name: 'userId_1_unique' },
);
/** A Captain with no wishlist activity for 60 days starts fresh. */
WishlistNoticeSchema.index(
  { updatedAt: 1 },
  { name: 'updatedAt_1_ttl', expireAfterSeconds: 60 * 60 * 24 * 60 },
);
