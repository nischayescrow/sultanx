import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

@Schema({
  collection: 'feedback-question',
  timestamps: true,
})
export class FeedbackQuestion {
  @Prop({ type: String, required: true })
  question: string;

  @Prop({ type: Boolean, default: false })
  isActive: boolean;

  createdAt: Date;
  updatedAt: Date;
}

export type FeedbackQuestionDocument = HydratedDocument<FeedbackQuestion>;

export const FeedbackQuestionSchema =
  SchemaFactory.createForClass(FeedbackQuestion);
