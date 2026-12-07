import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

/**
 * M21 round 2 · a Crew name removed by moderation (ADM-18b "Remove Username or
 * Crew name"; Ashish 2026-11-23 #1, Crew System rule still to be written).
 * The name stays blocked for everyone, the crew it came from included: no
 * crew can be created or renamed with it (ignoring case, as `nameLower`).
 */
@Schema({ collection: 'crew_name_blocks', timestamps: true })
export class CrewNameBlock {
  /** The removed name as it was shown. */
  @Prop({ type: String, required: true })
  name: string;

  /** Lowercase name, the same key as `crews.nameLower`. */
  @Prop({ type: String, required: true })
  nameLower: string;

  /** The crew the name was removed from. */
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Crew', required: true })
  crewId: Types.ObjectId;

  /** Staff account that removed it. */
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  removedBy: Types.ObjectId;

  /** Where the removal came from, e.g. `moderation:<caseId>`. */
  @Prop({ type: String, default: null, maxlength: 200 })
  ref: string | null;

  createdAt?: Date;
  updatedAt?: Date;
}

export type CrewNameBlockDocument = HydratedDocument<CrewNameBlock>;
export const CrewNameBlockSchema = SchemaFactory.createForClass(CrewNameBlock);

/** One row per blocked name; built at boot like the `crews` indexes. */
CrewNameBlockSchema.index(
  { nameLower: 1 },
  { unique: true, name: 'nameLower_unique' },
);
CrewNameBlockSchema.index({ crewId: 1 }, { name: 'crewId_1' });
