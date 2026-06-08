import { LocalizedText } from '@/modules/localization/schema/localizedText.schema';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export enum FeedabackQuestionTypes {
  'STRING' = 0,
  'CHECKBOX' = 1,
  'RADIO' = 2,
}

@Schema({
  collection: 'feedback-question',
  timestamps: true,
})
export class FeedbackQuestion {
  @Prop({ type: LocalizedText, required: true })
  question: LocalizedText;

  @Prop({
    type: Number,
    enum: FeedabackQuestionTypes,
    default: FeedabackQuestionTypes.STRING,
  })
  question_type: number;

  @Prop({ type: SchemaTypes.Mixed, required: false })
  options: Record<number, LocalizedText>;

  @Prop({ type: Boolean, default: false })
  isActive: boolean;

  createdAt: Date;
  updatedAt: Date;
}

export type FeedbackQuestionDocument = HydratedDocument<FeedbackQuestion>;

export const FeedbackQuestionSchema =
  SchemaFactory.createForClass(FeedbackQuestion);
