import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export enum CrewVisibility {
  PUBLIC = 0,
  PRIVATE = 1,
}

/** Safety ceilings. Live limits come from the active crew config. */
export const CREW_NAME_SAFETY_MAX = 64;
export const CREW_TAG_SAFETY_MAX = 8;

/** One season Tier emblem the Crew earned (Crew System R13, R16: kept for good). */
@Schema({ _id: false })
export class CrewEarnedEmblem {
  @Prop({ type: Number, required: true })
  seasonId: number;

  /** 1–5 = Tier I–V. */
  @Prop({ type: Number, required: true, min: 1, max: 5 })
  tier: number;

  @Prop({ type: Date, required: true })
  earnedAt: Date;
}

/** Top 10 finisher stamp on that season's emblem (Crew System R15). */
@Schema({ _id: false })
export class CrewSeasonStamp {
  @Prop({ type: Number, required: true })
  seasonId: number;

  /** Final place on the season's Crew Leaderboard (1–10). */
  @Prop({ type: Number, required: true, min: 1 })
  place: number;
}

@Schema({
  collection: 'crews',
  timestamps: true,
})
export class Crew {
  @Prop({
    type: String,
    required: true,
    trim: true,
    maxlength: CREW_NAME_SAFETY_MAX,
  })
  name: string;

  /** Lowercase name used for uniqueness. */
  @Prop({ type: String, required: true })
  nameLower: string;

  @Prop({
    type: String,
    required: true,
    uppercase: true,
    trim: true,
    maxlength: CREW_TAG_SAFETY_MAX,
  })
  tag: string;

  @Prop({ type: Number, required: true, min: 1 })
  emblemId: number;

  @Prop({
    type: Number,
    enum: CrewVisibility,
    required: true,
    index: true,
  })
  visibility: CrewVisibility;

  @Prop({ type: String, required: true })
  crewCode: string;

  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  })
  leaderId: Types.ObjectId;

  @Prop({ type: Number, required: true, default: 1, min: 1 })
  memberCount: number;

  /** Season Tier emblems earned. The default Rukn emblem is implied. */
  @Prop({
    type: [SchemaFactory.createForClass(CrewEarnedEmblem)],
    default: [],
  })
  emblems: CrewEarnedEmblem[];

  @Prop({
    type: [SchemaFactory.createForClass(CrewSeasonStamp)],
    default: [],
  })
  stamps: CrewSeasonStamp[];

  /** Lifetime final match EXP of members in Auto matches (R14). Display only. */
  @Prop({ type: Number, default: 0, min: 0 })
  crewExp: number;

  /**
   * BF69 (Anti-Cheat #12): match EXP taken back after a void, one entry per
   * match and member, written with the new `crewExp`, so it is never taken
   * twice. Internal: not read with the Crew. Absent until a void.
   */
  @Prop({ type: [SchemaTypes.Mixed], default: undefined, select: false })
  expReversals?: { matchId: string; userId: string; exp: number }[];

  /**
   * M21 round 2 · set when moderation removes the crew name (ADM-18b): the
   * case reason. Cleared when the Leader picks a new name (SOC-12r / 12s,
   * the lobby dot). Null on every other crew.
   */
  @Prop({ type: String, default: null })
  nameRemovedReason?: string | null;

  @Prop({ type: Date, default: null })
  nameRemovedAt?: Date | null;

  createdAt?: Date;
  updatedAt?: Date;
}

export type CrewDocument = HydratedDocument<Crew>;
export const CrewSchema = SchemaFactory.createForClass(Crew);

CrewSchema.index({ nameLower: 1 }, { unique: true });
CrewSchema.index({ tag: 1 }, { unique: true });
CrewSchema.index({ crewCode: 1 }, { unique: true });
CrewSchema.index({ visibility: 1, memberCount: -1 });
