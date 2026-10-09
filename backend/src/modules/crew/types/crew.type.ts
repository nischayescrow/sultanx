import { CrewVisibility } from '../schemas/crew.schema';
import { CrewRole } from '../../crew-member/schemas/crew-member.schema';
import { PlayerRankNo, UserLiveStatus } from '../../user/schemas/user.schema';

export type CrewDetailMember = {
  id: string;
  first_name: string;
  avatar_id: number;
  equipped_avatarFrame: number;
  equipped_nameFrame: number;
  equipped_title: Record<number, string>;
  rank_text: string;
  rank_id: PlayerRankNo;
  level: number;
  role: CrewRole;
  isMe: boolean;
  live_status: UserLiveStatus;
};

export type CrewDetail = {
  id: string;
  name: string;
  tag: string;
  emblemId: number;
  visibility: CrewVisibility;
  crewCode: string;
  memberCount: number;
  maxMembers: number;
  officerCount: number;
  maxOfficers: number;
  seasonRank: number | null;
  score: number;
  gapToAbove: number;
  above: CrewSeasonAbove | null;
  contributors: CrewSeasonContributor[];
  myRole: CrewRole | null;
  members: CrewDetailMember[];
};

/** Redis roster slot. Profile fields are read from the user cache per request. */
export type CachedCrewMember = {
  userId: string;
  role: CrewRole;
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
  maxMembers: number;
  officerCount: number;
  maxOfficers: number;
  members: CachedCrewMember[];
};

/** Directory button on the crew search screen. */
export enum CrewJoinState {
  REQUEST = 0,
  REQUESTED = 1,
  FULL = 2,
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
  score: number;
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
  rows: CrewLeaderboardRow[];
};

export type CrewSeasonAbove = {
  rank: number;
  name: string;
  tag: string;
  score: number;
};

export type CrewSeasonContributor = {
  rank: number;
  score: number;
  isMe: boolean;
  id: string;
  first_name: string;
  avatar_id: number;
  equipped_avatarFrame: number;
  equipped_nameFrame: number;
  equipped_title: number;
  role: string;
};

export type CrewSeasonSummary = {
  rank: number | null;
  score: number;
  gapToAbove: number;
  above: CrewSeasonAbove | null;
  contributors: CrewSeasonContributor[];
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
