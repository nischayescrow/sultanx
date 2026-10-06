import { CrewConfigStatus } from '../schemas/crew-config.schema';

export type CrewConfigView = {
  id: string;
  status: CrewConfigStatus;
  maxMembers: number;
  /** 0 means a member's season RankXP contribution is uncapped. */
  memberSeasonRankXpCap: number;
  maxOfficers: number;
  nameMinLength: number;
  nameMaxLength: number;
  tagMinLength: number;
  tagMaxLength: number;
  emblemIds: number[];
  createdAt?: Date;
  updatedAt?: Date;
};
