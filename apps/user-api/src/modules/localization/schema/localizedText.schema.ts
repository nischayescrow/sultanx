import { Prop, Schema } from '@nestjs/mongoose';

@Schema({ _id: false, timestamps: false })
export class LocalizedText {
  @Prop({ type: String, trim: true, default: null })
  en: string;

  @Prop({ type: String, trim: true, default: null })
  ar: string;
}
