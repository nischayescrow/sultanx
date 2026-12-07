import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

/** Sequence behind the ticket numbers (`ticket`, `appeal`). */
@Schema({ collection: 'support_counters' })
export class SupportCounter {
  @Prop({ type: String, required: true })
  _id: string;

  @Prop({ type: Number, required: true })
  seq: number;
}

export type SupportCounterDocument = HydratedDocument<SupportCounter>;
export const SupportCounterSchema =
  SchemaFactory.createForClass(SupportCounter);
