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
  myRole: CrewRole | null;
  members: CrewDetailMember[];
};

/** Redis snapshot. `userId` is stripped before the client response. */
export type CachedCrewMember = Omit<CrewDetailMember, 'isMe'> & {
  userId: string;
};

export type CachedCrewDetail = Omit<CrewDetail, 'myRole' | 'members'> & {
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
