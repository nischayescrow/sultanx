import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { MAIL_RECIPIENT_ROLES, MAIL_TEMPLATE_IDS } from '../mailer.types';
import type {
  MailRecipientRole,
  MailSendResult,
  MailTemplateId,
} from '../mailer.types';

/**
 * BF34b NEW-5: one row per send attempt (Maulik §98: "log each send:
 * recipient role, template, result"). No body, subject or address is stored.
 */
@Schema({ collection: 'mail_send_log', timestamps: false, versionKey: false })
export class MailSendLog {
  @Prop({ type: String, enum: MAIL_TEMPLATE_IDS, required: true })
  template: MailTemplateId;

  @Prop({ type: String, enum: MAIL_RECIPIENT_ROLES, required: true })
  recipientRole: MailRecipientRole;

  @Prop({ type: String, required: true })
  result: MailSendResult;

  @Prop({ type: String, required: true })
  transport: 'log' | 'smtp';

  /** Transport error code only (e.g. EAUTH, ECONNECTION), never the message. */
  @Prop({ type: String, default: null })
  errorCode: string | null;

  /** What the mail is about, e.g. `design_change:<id>` (no personal data). */
  @Prop({ type: String, default: null })
  ref: string | null;

  @Prop({ type: Date, required: true })
  at: Date;
}

export type MailSendLogDocument = HydratedDocument<MailSendLog>;
export const MailSendLogSchema = SchemaFactory.createForClass(MailSendLog);
MailSendLogSchema.index({ at: -1 });
MailSendLogSchema.index({ template: 1, at: -1 });
