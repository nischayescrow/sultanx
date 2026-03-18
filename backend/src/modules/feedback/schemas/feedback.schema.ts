import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

@Schema({
  collection: 'feedback',
  timestamps: true,
})
export class Feedback {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true, trim: true })
  user_id: Types.ObjectId;

  @Prop({ type: Number, required: true, min: 0, max: 5, trim: true })
  rating: number;

  @Prop({ type: String, required: true, trim: true })
  description: string;

  @Prop({ type: Boolean, default: false })
  isDeleted: boolean;

  createdAt?: Date;
  updatedAt?: Date;
}

export type FeedbackDocument = HydratedDocument<Feedback>;

export const FeedbackSchema = SchemaFactory.createForClass(Feedback);
