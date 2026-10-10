import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { defaultCategoryFlags } from '../notification-guardrails';

@Schema({ _id: false })
export class NotificationCategoryFlags {
  @Prop({ type: Boolean, default: true })
  Economy: boolean;

  @Prop({ type: Boolean, default: true })
  Progression: boolean;

  @Prop({ type: Boolean, default: true })
  LiveOps: boolean;

  @Prop({ type: Boolean, default: true })
  Social: boolean;

  @Prop({ type: Boolean, default: true })
  Monetization: boolean;
}

export const NotificationCategoryFlagsSchema = SchemaFactory.createForClass(
  NotificationCategoryFlags,
);

@Schema({
  collection: 'notification-settings',
  timestamps: true,
})
export class NotificationSettings {
  @Prop({ type: String, required: true })
  key: string;

  @Prop({ type: Boolean, default: true })
  enabled: boolean;

  @Prop({
    type: NotificationCategoryFlagsSchema,
    default: () => defaultCategoryFlags(),
  })
  categories: NotificationCategoryFlags;

  @Prop({ type: Number, default: 2, min: 0, max: 20 })
  dailyCap: number;

  @Prop({ type: Number, default: 6, min: 0, max: 50 })
  weeklyCap: number;

  @Prop({ type: String, default: '23:00' })
  quietStart: string;

  @Prop({ type: String, default: '09:00' })
  quietEnd: string;

  @Prop({ type: Date, default: null })
  ramadanStart: Date | null;

  @Prop({ type: Date, default: null })
  ramadanEnd: Date | null;

  @Prop({ type: String, default: '19:30' })
  ramadanWindowStart: string;

  @Prop({ type: String, default: '23:30' })
  ramadanWindowEnd: string;

  @Prop({ type: String, default: 'Asia/Riyadh' })
  fallbackTimezone: string;

  @Prop({ type: Date, default: null })
  dropNight: Date | null;

  @Prop({ type: Date, default: null })
  seasonEnd: Date | null;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', default: null })
  updatedBy: Types.ObjectId | null;

  createdAt?: Date;
  updatedAt?: Date;
}

export type NotificationSettingsDocument = HydratedDocument<NotificationSettings>;
export const NotificationSettingsSchema =
  SchemaFactory.createForClass(NotificationSettings);

NotificationSettingsSchema.index({ key: 1 }, { unique: true });
