import { LocalizedText } from '@/modules/localization/schema/localizedText.schema';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

@Schema({
  collection: 'seasons',
  timestamps: true,
})
export class Season {
  /** Numeric season id referenced by missions and mission-progress. */
  @Prop({ type: Number, required: true, unique: true, index: true })
  seasonId: number;

  @Prop({ type: LocalizedText, required: true })
  name: LocalizedText;

  @Prop({ type: Date, required: true, index: true })
  startDate: Date;

  @Prop({ type: Date, required: true, index: true })
  endDate: Date;

  @Prop({ type: String, default: 'Asia/Riyadh' })
  timezone: string;

  /** Length of one battle-pass week in calendar days. */
  @Prop({ type: Number, default: 7, min: 1 })
  weekDurationDays: number;

  /** Number of weeks in this season (PDF rank season = 8; BP half-cycle = 4). */
  @Prop({ type: Number, default: 8, min: 1 })
  totalWeeks: number;

  @Prop({ type: Boolean, default: false, index: true })
  isActive: boolean;

  createdAt?: Date;
  updatedAt?: Date;
}

export type SeasonDocument = HydratedDocument<Season>;
export const SeasonSchema = SchemaFactory.createForClass(Season);

SeasonSchema.index({ isActive: 1, startDate: 1 });
