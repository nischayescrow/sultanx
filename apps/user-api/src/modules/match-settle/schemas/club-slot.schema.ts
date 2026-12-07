import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export type ClubSlotKind = 'challenge' | 'grab';
export type ClubSlotState = 'decided' | 'settled' | 'cancelled';

/** One placed Captain of a settled challenge (DC-R17). */
export interface ClubSlotResult {
  user_id: string;
  match_id: string;
  slot: number;
  display_name: string;
  /** CH-01: longest unbroken drift in ms; CH-02: best single drift in points. */
  value: number;
  position: number;
  /** Base RC by place (0 when the room does not pay). */
  prize_rc: number;
  /** RC after the daily cap and the Prosperity Index. */
  granted_rc: number;
  /** RC paid counted toward the daily cap (= granted_rc; Drift Club #9 counts RC paid). */
  counted_rc: number;
  prosperity_index: number | null;
  /** The daily cap cut this prize (DC-R10/R11). */
  capped: boolean;
  /** Anti-cheat held this Captain: placed, prize not paid (absent on older rows). */
  withheld?: boolean;
}

/**
 * One Micro Challenge slot of a Drift Club room (G04, DC-R15–R20). The kind
 * (challenge or Car Grab) is fixed when first asked for at or after the
 * announce time; the result is stored once and every later call reads it.
 */
@Schema({ collection: 'club_slots', timestamps: true, versionKey: false })
export class ClubSlot {
  /** Fusion session of the room (shared by its rolled-over match records). */
  @Prop({ type: String, required: true })
  room: string;

  /**
   * The room clock's epoch (`match.club.epoch`). A Fusion session name can
   * come back for a later room, so a slot is keyed by name + epoch + number.
   */
  @Prop({ type: Date, required: true })
  epoch: Date;

  @Prop({ type: Number, required: true })
  slot: number;

  @Prop({ type: String, required: true })
  roomKind: string;

  @Prop({ type: String, enum: ['challenge', 'grab'], required: true })
  kind: ClubSlotKind;

  /** CH-01 / CH-02 for a challenge; null for a Car Grab. */
  @Prop({ type: String, default: null })
  challengeId: string | null;

  /** Car Grab: the `club_car_grab.car_stack` entry (null = empty stack) and its index. */
  @Prop({ type: String, default: null })
  car: string | null;

  @Prop({ type: Number, default: null })
  carIndex: number | null;

  @Prop({ type: Date, required: true })
  startsAt: Date;

  @Prop({ type: Date, required: true })
  endsAt: Date;

  @Prop({
    type: String,
    enum: ['decided', 'settled', 'cancelled'],
    required: true,
  })
  state: ClubSlotState;

  /** Human Captains in the room when decided (kind) or at the end (result). */
  @Prop({ type: Number, required: true, default: 0 })
  humans: number;

  /** Prizes paid: public room, ≥ 2 humans at the end (DC-R14/R17). */
  @Prop({ type: Boolean, required: true, default: false })
  paid: boolean;

  /** Human Captains ranked (in the room at the end, user decision G04). */
  @Prop({ type: [String], default: [] })
  entrants: string[];

  /**
   * Drift Club #15–17 (MF9): user ids who tapped ACCEPT on the 10 s LIVE
   * CHALLENGE invite. Only they take part; absent on rows before MF9.
   */
  @Prop({ type: [String], default: [] })
  accepted?: string[];

  /** Drift Club #32: accepted Captains who got out of the car (left the challenge, no prize). */
  @Prop({ type: [String], default: [] })
  withdrawn?: string[];

  @Prop({ type: [SchemaTypes.Mixed], default: [] })
  results: ClubSlotResult[];

  @Prop({ type: Date, default: null })
  settledAt: Date | null;

  createdAt?: Date;
  updatedAt?: Date;
}

export type ClubSlotDocument = HydratedDocument<ClubSlot>;
export const ClubSlotSchema = SchemaFactory.createForClass(ClubSlot);
export type ClubSlotRow = ClubSlot & { _id: Types.ObjectId };

ClubSlotSchema.index(
  { room: 1, epoch: 1, slot: 1 },
  { unique: true, name: 'room_1_epoch_1_slot_1_unique' },
);
/** Session summary: the challenges a Captain played in a room (PST-12). */
ClubSlotSchema.index(
  { room: 1, entrants: 1, endsAt: 1 },
  { name: 'room_1_entrants_1_endsAt_1' },
);
