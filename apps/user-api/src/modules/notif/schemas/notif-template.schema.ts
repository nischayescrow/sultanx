import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export enum TemplateStatus {
  DRAFT = 'draft',
  REVIEW = 'review',
  APPROVED = 'approved',
  ARCHIVED = 'archived',
}

export enum TemplateLocale {
  EN = 'en',
  AR = 'ar',
}

/**
 * Template library (Data Model `templates`, ADM-23a): copy per NT, variant
 * and locale, versioned and never hard-deleted. English is required; Arabic
 * is optional in Phase 1 (players see English until it is filled).
 */
@Schema({ collection: 'notif_templates', timestamps: false, versionKey: false })
export class NotifTemplate {
  @Prop({ type: String, required: true })
  nt: string;

  @Prop({ type: String, required: true })
  variant: string;

  @Prop({ type: String, enum: TemplateLocale, required: true })
  locale: TemplateLocale;

  @Prop({ type: Number, required: true, min: 1 })
  version: number;

  @Prop({ type: String, required: true })
  title: string;

  @Prop({ type: String, required: true })
  body: string;

  @Prop({ type: String, required: true })
  cta: string;

  @Prop({ type: String, default: null })
  imageUrl: string | null;

  @Prop({ type: String, default: null })
  tone: string | null;

  @Prop({ type: String, enum: TemplateStatus, default: TemplateStatus.DRAFT })
  status: TemplateStatus;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', default: null })
  createdBy: Types.ObjectId | null;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', default: null })
  approvedBy: Types.ObjectId | null;

  @Prop({ type: Date, default: null })
  approvedAt: Date | null;

  @Prop({ type: Date, required: true })
  createdAt: Date;

  @Prop({ type: Date, required: true })
  updatedAt: Date;
}

export type NotifTemplateDocument = HydratedDocument<NotifTemplate>;

export const NotifTemplateSchema = SchemaFactory.createForClass(NotifTemplate);

NotifTemplateSchema.index(
  { nt: 1, variant: 1, locale: 1, version: 1 },
  { unique: true, name: 'nt_variant_locale_version_unique' },
);
NotifTemplateSchema.index({ status: 1 }, { name: 'status_1' });
