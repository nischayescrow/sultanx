import { LocalizedText } from '@/modules/localization/schema/localizedText.schema';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, HydratedDocument } from 'mongoose';

@Schema({ _id: false })
export class UnderMaintenance {
  @Prop({ type: Boolean, required: true })
  currentStatus: boolean;

  @Prop({ type: Boolean, required: true })
  upcomingStatus: boolean;

  @Prop({ type: LocalizedText, required: true })
  message: LocalizedText;
}

@Schema({
  collection: 'masterClientBuildConfig',
  timestamps: true,
})
export class ClientConfig extends Document {
  @Prop({ type: Number, required: true })
  clientBuildVersion: number;

  @Prop({ type: Boolean, default: false })
  updateRequired: boolean;

  @Prop({ type: UnderMaintenance, required: true })
  underMaintenance: UnderMaintenance;

  createdAt?: Date;
  updatedAt?: Date;
}

export type ClientConfigDocument = HydratedDocument<ClientConfig>;

export const ClientConfigSchema = SchemaFactory.createForClass(ClientConfig);

/** One master config row per client build version. */
ClientConfigSchema.index(
  { clientBuildVersion: 1 },
  { unique: true, name: 'clientBuildVersion_1_unique' },
);
