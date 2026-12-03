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
  /** Open join requests per Captain (default 5). */
  maxOpenJoinRequests: number;
  /** Invites per crew per Riyadh day (default 30). */
  maxInvitesPerCrewPerDay: number;
  createdAt?: Date;
  updatedAt?: Date;
};
