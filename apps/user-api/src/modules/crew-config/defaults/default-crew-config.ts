import { CrewConfigStatus } from '../schemas/crew-config.schema';

export const DEFAULT_CREW_CONFIG = {
  status: CrewConfigStatus.ACTIVE,
  maxMembers: 30,
  /** 0 = no per-member season cap. */
  memberSeasonRankXpCap: 0,
  maxOfficers: 3,
  nameMinLength: 1,
  nameMaxLength: 20,
  tagMinLength: 3,
  tagMaxLength: 4,
  emblemIds: [1, 2, 3, 4, 5, 6, 7, 8],
  /** Ashish 2026-12-03 Crew #5: max 5 open join requests per Captain. */
  maxOpenJoinRequests: 5,
  /** Ashish 2026-12-03 Crew #5: max 30 invites per crew per day. */
  maxInvitesPerCrewPerDay: 30,
};
