import { CrewVisibility } from '../schemas/crew.schema';
import { CrewRole } from '../../crew-member/schemas/crew-member.schema';
import { PlayerRankNo, UserLiveStatus } from '../../user/schemas/user.schema';

export type CrewDetailMember = {
  id: string;
  first_name: string;
  avatar_id: number;
  equipped_avatarFrame: number;
  equipped_nameFrame: number;
  /** The equipped photo / photo frame / name frame (identityIds; -1 name frame = none). */
  photo_id: number;
  photo_frame_id: number;
  name_frame_id: number;
  equipped_title: Record<number, string>;
  rank_text: string;
  rank_id: PlayerRankNo;
  level: number;
  role: CrewRole;
  isMe: boolean;
  live_status: UserLiveStatus;
  /**
   * Season ladder RXP, ranked matches this season, counts toward the score.
   * Members of this crew only: another crew's member list is name, role and
   * rank badge (SOC-15; Ashish 2026-12-03 Crew #2).
   */
  season_rxp?: number;
  ranked_matches?: number;
  qualified?: boolean;
};

export type CrewDetail = {
  id: string;
  name: string;
  tag: string;
  emblemId: number;
  visibility: CrewVisibility;
  /**
   * Null for a non-member: the Crew ID joins directly (R7; Ashish 2026-12-03
   * Crew #3), so only the crew's members get it to share.
   */
  crewCode: string | null;
  memberCount: number;
  maxMembers: number;
  officerCount: number;
  maxOfficers: number;
  /** Crew Leaderboard position; null = not listed ('Not ranked yet'). */
  seasonRank: number | null;
  /**
   * The crew's season score; its own members only. Another crew's page
   * (SOC-15) shows the board position instead (Crew #11).
   */
  score?: number;
  gapToAbove: number;
  above: CrewSeasonAbove | null;
  contributors: CrewSeasonContributor[];
  standing: CrewStanding;
  /** Lifetime Crew EXP (display only). */
  crewExp: number;
  myRole: CrewRole | null;
  members: CrewDetailMember[];
  /** M21 round 2 · null unless moderation removed the name and no new one is picked yet. */
  nameRemoved: CrewNameRemoved | null;
  /**
   * BF53 TC-903 (SOC-15 "Emblems 7 / 10"): emblems the crew owns, Rukn plus
   * every season Tier it earned (Crew System #13).
   */
  emblemsOwned: number;
  /**
   * Emblems there were to own so far: Rukn plus every Tier of each configured
   * season up to the current one; never below `emblemsOwned`.
   */
  emblemsTotal: number;
};

/** Season score rules and progress for the Members and Progress tabs. */
export type CrewStanding = {
  season: CrewLeaderboardSeason | null;
  /** On the Crew Leaderboard (3+ qualified members). */
  listed: boolean;
  qualifiedCount: number;
  minQualifiedMembers: number;
  minMemberMatches: number;
  /** Listed crews this season (the "of N ranked crews" line). */
  rankedCrews: number;
  /** Season Tier reached, 0–5. */
  tierReached: number;
  tierThresholds: number[];
  /** Score of the next Tier; null after Tier V. */
  nextTierScore: number | null;
};

/** Redis roster slot. Profile fields are read from the user cache per request. */
export type CachedCrewMember = {
  userId: string;
  role: CrewRole;
};

/**
 * M21 round 2 · the crew's name was removed by moderation and the Leader has
 * not picked a new one yet (SOC-12r banner, SOC-12s badge, lobby dot).
 * `reason` is the case reason id, `reasonLabel` its English name.
 */
export type CrewNameRemoved = {
  reason: string;
  reasonLabel: string;
};

/** Stable crew card plus membership. Season and member profiles are not stored. */
export type CachedCrewDetail = {
  id: string;
  name: string;
  tag: string;
  emblemId: number;
  visibility: CrewVisibility;
  crewCode: string;
  memberCount: number;
  /** Lifetime Crew EXP; older cache entries may not have it. */
  crewExp?: number;
  maxMembers: number;
  officerCount: number;
  maxOfficers: number;
  members: CachedCrewMember[];
  /** M21 round 2; older cache entries may not have it. */
  nameRemoved?: CrewNameRemoved | null;
  /** BF53 · Rukn + earned Tiers; older cache entries may not have it (read as 1). */
  emblemsOwned?: number;
};

/** Directory button on the crew search screen. */
export enum CrewJoinState {
  REQUEST = 0,
  REQUESTED = 1,
  FULL = 2,
  /**
   * A Private crew found by its exact Crew ID: the join goes through at once
   * (Crew #7). A Public crew found by its ID stays REQUEST (Crew #6).
   */
  JOIN = 3,
}

export type CrewSearchRow = {
  id: string;
  name: string;
  tag: string;
  emblemId: number;
  leaderName: string;
  memberCount: number;
  visibility: CrewVisibility;
  seasonRank: number | null;
  joinState: CrewJoinState;
};

export type CrewSearchResult = {
  maxMembers: number;
  rows: CrewSearchRow[];
};

export type CrewLeaderboardRow = {
  id: string;
  name: string;
  isMine: boolean;
  rank: number;
  /**
   * The Captain's own crew only. Other crews are position only: rank, emblem,
   * name, tag, member count (Crew #11; Ashish 2026-12-03 Crew #1).
   */
  score?: number;
  tag: string;
  emblemId: number;
  memberCount: number;
};

export type CrewLeaderboardSeason = {
  seasonId: number;
  name: string;
  endDate: string;
};

export type CrewLeaderboard = {
  season: CrewLeaderboardSeason;
  maxMembers: number;
  /** Listed crews this season. */
  rankedCrews: number;
  rows: CrewLeaderboardRow[];
};

/** The crew one place up: position only, no score (Crew #11). */
export type CrewSeasonAbove = {
  rank: number;
  name: string;
  tag: string;
};

export type CrewSeasonContributor = {
  rank: number;
  /** Season RXP; members of this crew only (SOC-15 hides it, Crew #2). */
  score?: number;
  isMe: boolean;
  id: string;
  first_name: string;
  avatar_id: number;
  equipped_avatarFrame: number;
  equipped_nameFrame: number;
  photo_id: number;
  photo_frame_id: number;
  name_frame_id: number;
  equipped_title: number;
  role: string;
};

export type CrewSeasonSummary = {
  rank: number | null;
  score: number;
  gapToAbove: number;
  above: CrewSeasonAbove | null;
  contributors: CrewSeasonContributor[];
  standing: CrewStanding;
  /** Per member, keyed by user id (merged into the roster rows). */
  memberSeason: Map<string, CrewMemberSeasonView>;
};

export type CrewMemberSeasonView = {
  rxp: number;
  matches: number;
  qualified: boolean;
};

/** One emblem the Crew owns (SOC-13 and the Leader's picker). */
export type CrewEmblemView = {
  emblemId: number | null;
  /** 'CEM-###'; null while the season's art ID is not set. */
  code: string | null;
  name: string;
  /** Null for the default Rukn emblem. */
  seasonId: number | null;
  /** 0 = Rukn, 1–5 = Tier I–V. */
  tier: number;
  earnedAt: string | null;
  /** Final place when the Crew finished that season in the Top 10. */
  topStampPlace: number | null;
  equipped: boolean;
};

export type CrewEmblems = {
  equippedId: number;
  canChange: boolean;
  emblems: CrewEmblemView[];
  /** This season's track: theme, thresholds and the Tier reached. */
  season: {
    seasonId: number;
    theme: string | null;
    score: number;
    listed: boolean;
    tierReached: number;
    tierThresholds: number[];
  } | null;
};

export type CrewCard = {
  id: string;
  name: string;
  tag: string;
  emblemId: number;
  visibility: CrewVisibility;
  crewCode: string;
  leaderId: string;
  memberCount: number;
  createdAt?: Date;
};
