import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

/**
 * One season-end soft reset run (BF21): `fromSeasonId` → `fromSeasonId + 1`.
 * `done` makes the season-end chain skip it; a `running` row left by a crash
 * is picked up again (each Captain's new row is idempotent).
 */
@Schema({ collection: 'season_rank_reset_runs', timestamps: true })
export class SeasonRankResetRun {
  @Prop({ type: Number, required: true, unique: true })
  fromSeasonId: number;

  @Prop({ type: Number, required: true })
  toSeasonId: number;

  @Prop({ type: String, enum: ['running', 'done'], required: true })
  status: 'running' | 'done';

  /** Rows of the ended season seen. */
  @Prop({ type: Number, default: 0 })
  scanned: number;

  /** New-season rows this run created (the rest already existed). */
  @Prop({ type: Number, default: 0 })
  created: number;

  @Prop({ type: Date, required: true })
  startedAt: Date;

  @Prop({ type: Date, default: null })
  finishedAt: Date | null;
}

export type SeasonRankResetRunDocument = HydratedDocument<SeasonRankResetRun>;
export const SeasonRankResetRunSchema =
  SchemaFactory.createForClass(SeasonRankResetRun);
