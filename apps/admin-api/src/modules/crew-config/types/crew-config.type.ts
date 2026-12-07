import { CrewConfigStatus } from '../schemas/crew-config.schema';

export type CrewConfigView = {
  id: string;
  status: CrewConfigStatus;
  maxMembers: number;
  memberSeasonRankXpCap: number;
  maxOfficers: number;
  nameMinLength: number;
  nameMaxLength: number;
  tagMinLength: number;
  tagMaxLength: number;
  emblemIds: number[];
  maxOpenJoinRequests: number;
  maxInvitesPerCrewPerDay: number;
  createdAt?: Date;
  updatedAt?: Date;
};
