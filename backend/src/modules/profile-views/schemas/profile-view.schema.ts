import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

/**
 * BF24: one viewer's views of one Captain on one Riyadh day (Player Profile
 * #15: one view per viewer per day, kept per kind so SOC-05 can count
 * "Profile views" and "Garage views"). Logged only while the owner is a VIP
 * member; Mongo's TTL removes a row a day after it leaves the 30-day window.
 */
@Schema({ collection: 'profile_views', timestamps: false })
export class ProfileView {
  /** The Captain whose profile / garage was opened. */
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  ownerId: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  viewerId: Types.ObjectId;

  /** Riyadh day key (`ClockService.dayKey`). */
  @Prop({ type: String, required: true })
  day: string;

  @Prop({ type: Boolean, default: false })
  profile: boolean;

  @Prop({ type: Boolean, default: false })
  garage: boolean;

  /** The latest view that day (SOC-05 "newest first", relative time). */
  @Prop({ type: Date, required: true })
  lastAt: Date;

  @Prop({ type: Date, required: true })
  expireAt: Date;
}

export type ProfileViewDocument = HydratedDocument<ProfileView>;
export const ProfileViewSchema = SchemaFactory.createForClass(ProfileView);
ProfileViewSchema.index(
  { ownerId: 1, viewerId: 1, day: 1 },
  { unique: true, name: 'owner_viewer_day_unique' },
);
ProfileViewSchema.index({ ownerId: 1, lastAt: -1 }, { name: 'owner_last' });
/** Account deletion of a viewer. */
ProfileViewSchema.index({ viewerId: 1 }, { name: 'viewer_1' });
ProfileViewSchema.index(
  { expireAt: 1 },
  { expireAfterSeconds: 0, name: 'expire_ttl' },
);
