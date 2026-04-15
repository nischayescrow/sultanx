import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

@Schema({
  collection: 'feedback-user',
  timestamps: true,
})
export class Feedback {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true, trim: true })
  user_id: Types.ObjectId;

  @Prop({ type: Number, required: true, min: 0, max: 5, trim: true })
  rating: number;

  @Prop({ type: String, trim: true, default: '' })
  description: string;

  @Prop({ type: SchemaTypes.Mixed, default: {} })
  questions: Record<string, string>;

  createdAt?: Date;
  updatedAt?: Date;
}

export type FeedbackDocument = HydratedDocument<Feedback>;

export const FeedbackSchema = SchemaFactory.createForClass(Feedback);
