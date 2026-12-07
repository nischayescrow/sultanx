import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

/** Why a Rename Card stack changed (Categories #20, Store Catalog #5, Customer Support #9). */
export enum RenameCardSource {
  /** The free card every account starts with (Authentication #17). */
  STARTER = 'starter',
  /** STO-27 pack bought with RG through the M17 pipeline. */
  STORE = 'store',
  /** A reward grant: Player Level 12, Battle Pass, prizes (`grant:<grantKey>`). */
  REWARD = 'reward',
  /** Support compensation (Customer Support #9, ADM-21b). */
  SUPPORT = 'support',
  /** The free card after a name removed by moderation (Customer Support #9, ADM-18b). */
  MODERATION = 'moderation',
  /** A card used on a new Username (`POST /profile/rename`): qty −1. */
  RENAME = 'rename',
  /** The one-time M21 fill lifting a decided account to 0 (`migration_fill:<userId>`). */
  MIGRATION_FILL = 'migration_fill',
}

/**
 * M21 · the Rename Card audit trail (Maulik §38/§40). The count itself is the
 * RNC-001 stack on the player inventory (`player-inventory.renameCards`);
 * every change to it writes one row here in the same transaction, so the sum
 * of a player's rows always equals the stack and Support can explain any
 * count. `ref` is unique (`starter:<userId>`, `store:<userId>:<key>`,
 * `grant:<grantKey>`, `support:<ticketNo>:<key>`, `moderation:<caseId>`,
 * `rename:<userId>:<id>`), so a retry never writes twice.
 */
@Schema({
  collection: 'rename_card_credits',
  timestamps: { createdAt: true, updatedAt: false },
  versionKey: false,
})
export class RenameCardCredit {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  /** Cards added (+) or used (−); never 0. */
  @Prop({
    type: Number,
    required: true,
    validate: {
      validator: (v: number) => Number.isInteger(v) && v !== 0,
      message: 'qty must be a whole number other than 0',
    },
  })
  qty: number;

  @Prop({ type: String, enum: Object.values(RenameCardSource), required: true })
  source: RenameCardSource;

  @Prop({ type: String, required: true })
  ref: string;

  /** Staff account that granted it (support / moderation). */
  @Prop({ type: SchemaTypes.ObjectId, required: false, default: null })
  staffId?: Types.ObjectId | null;

  /**
   * BF34a #10: why staff granted it (ADM-17b Grant Rename Card by player,
   * reason required). Unset on every other row.
   */
  @Prop({ type: String, required: false, default: undefined, maxlength: 500 })
  reason?: string;

  /** Rebuilt from the history by the one-time fill (m21RenameCardStack). */
  @Prop({ type: Boolean, required: false, default: undefined })
  migrated?: boolean;

  createdAt?: Date;
}

export type RenameCardCreditDocument = HydratedDocument<RenameCardCredit>;

export const RenameCardCreditSchema =
  SchemaFactory.createForClass(RenameCardCredit);

RenameCardCreditSchema.index({ ref: 1 }, { unique: true });
RenameCardCreditSchema.index({ userId: 1, createdAt: -1 });
