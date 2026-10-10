import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { Language } from '@/types/common.type';

export enum TemplateStatus {
  DRAFT = 0,
  REVIEW = 1,
  APPROVED = 2,
  ARCHIVED = 3,
}

@Schema({
  collection: 'notification-templates',
  timestamps: true,
})
export class NotificationTemplate {
  @Prop({ type: String, required: true, maxlength: 8 })
  ntId: string;

  @Prop({ type: String, required: true, maxlength: 1 })
  variant: string;

  @Prop({ type: String, enum: Language, required: true })
  locale: Language;

  @Prop({ type: Number, required: true, min: 1 })
  version: number;

  @Prop({ type: String, required: true, maxlength: 120 })
  title: string;

  @Prop({ type: String, required: true, maxlength: 500 })
  body: string;

  @Prop({ type: String, required: true, maxlength: 40 })
  cta: string;

  @Prop({ type: String, default: null, maxlength: 300 })
  deepLink: string | null;

  @Prop({ type: String, default: null, maxlength: 1000 })
  imageUrl: string | null;

  @Prop({ type: String, default: null, maxlength: 80 })
  tone: string | null;

  @Prop({
    type: Number,
    enum: TemplateStatus,
    default: TemplateStatus.DRAFT,
    index: true,
  })
  status: TemplateStatus;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  createdBy: Types.ObjectId;

  createdAt?: Date;
  updatedAt?: Date;
}

export type NotificationTemplateDocument = HydratedDocument<NotificationTemplate>;
export const NotificationTemplateSchema =
  SchemaFactory.createForClass(NotificationTemplate);

NotificationTemplateSchema.index(
  { ntId: 1, variant: 1, locale: 1, version: 1 },
  { unique: true },
);
NotificationTemplateSchema.index({ ntId: 1, variant: 1, locale: 1, version: -1 });
