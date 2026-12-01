import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { RANKED_MODES, type RankedMode } from '../ranked-activation.logic';

export enum RankedActivationEventKind {
  /** The bar was met: admin notice + email to the LEAD (sent once per mode). */
  ALERT = 'alert',
  /** The LEAD approved and ranked was switched on (Ashish #1 approval record). */
  APPROVAL = 'approval',
}

/**
 * BF34b NEW-2: the approval record (approver, time, metric snapshot) and the
 * one-time alert per mode. Rows are never edited.
 */
@Schema({
  collection: 'ranked_activation_events',
  timestamps: { createdAt: true, updatedAt: false },
  versionKey: false,
})
export class RankedActivationEvent {
  @Prop({ type: String, enum: RANKED_MODES, required: true })
  mode: RankedMode;

  @Prop({ type: String, enum: RankedActivationEventKind, required: true })
  kind: RankedActivationEventKind;

  @Prop({ type: Date, required: true })
  at: Date;

  /** The approver (approval rows); null on an alert. */
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', default: null })
  actorId: Types.ObjectId | null;

  /** The approver's staff role name, e.g. LEAD. */
  @Prop({ type: String, default: null })
  actorRole: string | null;

  @Prop({ type: String, default: null, maxlength: 500 })
  reason: string | null;

  /** The Lobby Config version that switched ranked on (approval rows). */
  @Prop({ type: Number, default: null })
  lobbyVersion: number | null;

  /** The bar numbers at that moment (`RankedBarSnapshot`). */
  @Prop({ type: SchemaTypes.Mixed, required: true })
  snapshot: Record<string, unknown>;

  /** Email outcome of an alert (`MailSendResult`); null on approvals. */
  @Prop({ type: String, default: null })
  mailResult: string | null;

  createdAt?: Date;
}

export type RankedActivationEventDocument =
  HydratedDocument<RankedActivationEvent>;
export const RankedActivationEventSchema = SchemaFactory.createForClass(
  RankedActivationEvent,
);

/** One alert per mode, even with several API instances running the job. */
RankedActivationEventSchema.index(
  { mode: 1, kind: 1 },
  {
    unique: true,
    partialFilterExpression: { kind: RankedActivationEventKind.ALERT },
    name: 'one_alert_per_mode',
  },
);
RankedActivationEventSchema.index(
  { mode: 1, kind: 1, at: -1 },
  { name: 'mode_kind_at' },
);
