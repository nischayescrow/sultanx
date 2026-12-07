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
  /** Crew #5 (Ashish 2026-12-03): open join requests per Captain. */
  maxOpenJoinRequests: 5,
  /** Crew #5 (Ashish 2026-12-03): invites per crew per day. */
  maxInvitesPerCrewPerDay: 30,
};

/**
 * Admin-side ceilings for the Crew #5 limits (10× the GDD values), so a typo like 5000 can't be saved.
 * DriftGame checks only `min: 1` (hand-off #38). Mirrored in the frontend crew-config schema.
 */
export const CREW_LIMIT_MAX = {
  maxOpenJoinRequests: 50,
  maxInvitesPerCrewPerDay: 300,
};
