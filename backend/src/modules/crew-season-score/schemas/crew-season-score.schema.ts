import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

@Schema({ _id: false })
export class CrewScoreContributor {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  /** Season contribution. Losses cannot take this below 0. */
  @Prop({ type: Number, required: true, default: 0, min: 0 })
  score: number;
}

export const CrewScoreContributorSchema =
  SchemaFactory.createForClass(CrewScoreContributor);

@Schema({
  collection: 'crew-season-scores',
  timestamps: true,
})
export class CrewSeasonScore {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Crew', required: true })
  crewId: Types.ObjectId;

  @Prop({ type: Number, required: true, index: true })
  seasonId: number;

  /** Crew total for the season. Sum of contributions, never below 0. */
  @Prop({ type: Number, required: true, default: 0, min: 0 })
  score: number;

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
