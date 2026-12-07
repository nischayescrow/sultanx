import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

/** One current member's season standing, as last computed. */
@Schema({ _id: false })
export class CrewScoreContributor {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  /** Season ladder RXP. */
  @Prop({ type: Number, required: true, default: 0, min: 0 })
  score: number;

  /** Ranked matches finished this season. */
  @Prop({ type: Number, default: 0, min: 0 })
  matches: number;

  /** Counts toward the crew score (Crew System R11). */
  @Prop({ type: Boolean, default: false })
  qualified: boolean;
}

export const CrewScoreContributorSchema =
  SchemaFactory.createForClass(CrewScoreContributor);

/**
 * A Crew's standing in one season (Crew System R11): the average season RXP
 * of its qualified members, recomputed from the current roster.
 */
@Schema({
  collection: 'crew-season-scores',
  timestamps: true,
})
export class CrewSeasonScore {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Crew', required: true })
  crewId: Types.ObjectId;

  @Prop({ type: Number, required: true, index: true })
  seasonId: number;

  /** Average season RXP of qualified members, rounded down; 0 while not listed. */
  @Prop({ type: Number, required: true, default: 0, min: 0 })
  score: number;

  @Prop({ type: Number, default: 0, min: 0 })
  qualifiedCount: number;

  /** Scored and shown on the Crew Leaderboard (3+ qualified members). */
  @Prop({ type: Boolean, default: false })
  listed: boolean;

  /** When the score last changed. Equal scores: the earlier one ranks higher. */
  @Prop({ type: Date, default: null })
  scoredAt: Date | null;

  /** When the roster standing was last computed. */
  @Prop({ type: Date, default: null })
  computedAt: Date | null;

  /** Highest season Tier reached (0–5). Never goes down. */
  @Prop({ type: Number, default: 0, min: 0, max: 5 })
  tiersEarned: number;

  /** Final place, set at season end for the Top 10. */
  @Prop({ type: Number, default: null })
  finalPlace: number | null;

  /** Season-end run finished for this row. */
  @Prop({ type: Date, default: null })
  finalizedAt: Date | null;

  @Prop({ type: [CrewScoreContributorSchema], default: [] })
  contributors: CrewScoreContributor[];

  createdAt?: Date;
  updatedAt?: Date;
}

export type CrewSeasonScoreDocument = HydratedDocument<CrewSeasonScore>;
export const CrewSeasonScoreSchema =
  SchemaFactory.createForClass(CrewSeasonScore);

CrewSeasonScoreSchema.index({ crewId: 1, seasonId: 1 }, { unique: true });
CrewSeasonScoreSchema.index({ seasonId: 1, score: -1 });
CrewSeasonScoreSchema.index({
  seasonId: 1,
  listed: 1,
  score: -1,
  scoredAt: 1,
});
