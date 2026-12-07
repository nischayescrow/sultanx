import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import {
  type CategoryFlags,
  FatigueState,
  NotifPermission,
  NotifPlatform,
} from '../types/notif.types';

/**
 * Per-Captain push state (Data Model `user_notification_profile` +
 * `user_preferences`): device time zone (captured at session start), OS
 * permission, the master push toggle and the 6 category toggles (SET-07),
 * fatigue. Created on first use with every category on (Settings Defaults).
 */
@Schema({
  collection: 'notif_profiles',
  timestamps: false,
  versionKey: false,
})
export class NotifProfile {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  /** IANA zone from the device, e.g. `Asia/Riyadh`; null until the first session. */
  @Prop({ type: String, default: null })
  tzName: string | null;

  /** Minutes east of UTC at capture time (bucketing fallback). */
  @Prop({ type: Number, default: null })
  tzOffsetMin: number | null;

  @Prop({ type: Date, default: null })
  tzCapturedAt: Date | null;

  @Prop({
    type: String,
    enum: NotifPermission,
    default: NotifPermission.UNDETERMINED,
  })
  permission: NotifPermission;

  @Prop({ type: String, enum: NotifPlatform, default: null })
  platform: NotifPlatform | null;

  /** SET-07 master push toggle (Defaults: on). */
  @Prop({ type: Boolean, default: true })
  pushEnabled: boolean;

  @Prop({ type: SchemaTypes.Mixed, required: true })
  categories: CategoryFlags;

  /** Last change per category (consent ledger: in-game toggles). */
  @Prop({ type: SchemaTypes.Mixed, default: {} })
  categoriesChangedAt: Partial<Record<keyof CategoryFlags, Date>>;

  @Prop({ type: String, enum: FatigueState, default: FatigueState.NORMAL })
  fatigue: FatigueState;

  @Prop({ type: Date, default: null })
  fatigueUntil: Date | null;

  @Prop({ type: Date, required: true })
  createdAt: Date;

  @Prop({ type: Date, required: true })
  updatedAt: Date;
}

export type NotifProfileDocument = HydratedDocument<NotifProfile>;

export const NotifProfileSchema = SchemaFactory.createForClass(NotifProfile);

NotifProfileSchema.index(
  { userId: 1 },
  { unique: true, name: 'userId_1_unique' },
);
/** Local-time scheduler buckets. */
NotifProfileSchema.index({ tzName: 1 }, { name: 'tzName_1' });
