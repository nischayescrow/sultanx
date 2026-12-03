import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export enum CrewConfigStatus {
  ACTIVE = 'active',
  INACTIVE = 'inactive',
}

@Schema({
  collection: 'crew-configs',
  timestamps: true,
})
export class CrewConfig {
  @Prop({
    type: String,
    enum: CrewConfigStatus,
    required: true,
    default: CrewConfigStatus.ACTIVE,
    index: true,
  })
  status: CrewConfigStatus;

  /** Maximum players in one crew, including the Leader. */
  @Prop({ type: Number, required: true, min: 1 })
  maxMembers: number;

  /**
   * Most RankXP one member can add to one crew in a season.
   * 0 means no cap.
   */
  @Prop({ type: Number, required: true, min: 0, default: 0 })
  memberSeasonRankXpCap: number;

  /** Officers besides the Leader. */
  @Prop({ type: Number, required: true, min: 0 })
  maxOfficers: number;

  @Prop({ type: Number, required: true, min: 1 })
  nameMinLength: number;

  @Prop({ type: Number, required: true, min: 1 })
  nameMaxLength: number;

  @Prop({ type: Number, required: true, min: 1 })
  tagMinLength: number;

  @Prop({ type: Number, required: true, min: 1 })
  tagMaxLength: number;

  @Prop({ type: [Number], required: true })
  emblemIds: number[];

  /**
   * Open join requests one Captain may have at once (Ashish 2026-12-03 Crew
   * #5: 5). One per crew is fixed by the unique pending index.
   */
  @Prop({ type: Number, min: 1 })
  maxOpenJoinRequests?: number;

  /**
   * Invites one crew may send per Riyadh day (Ashish 2026-12-03 Crew #5: 30).
   * One open invite per Captain per crew is fixed by the unique pending index.
   */
  @Prop({ type: Number, min: 1 })
  maxInvitesPerCrewPerDay?: number;

  createdAt?: Date;
  updatedAt?: Date;
}

export type CrewConfigDocument = HydratedDocument<CrewConfig>;
export const CrewConfigSchema = SchemaFactory.createForClass(CrewConfig);
