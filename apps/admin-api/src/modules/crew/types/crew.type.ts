import { CrewVisibility } from '../schemas/crew.schema';
import { CrewRole } from '../../crew-member/schemas/crew-member.schema';

export type CrewListDoc = {
  id: string;
  name: string;
  tag: string;
  emblemId: number;
  visibility: CrewVisibility;
  crewCode: string;
  leaderId: string;
  leaderName: string;
  memberCount: number;
  seasonScore: number | null;
  createdAt?: Date;
  updatedAt?: Date;
};

export type CrewMemberDoc = {
  userId: string;
  playerId: string;
  firstName: string | null;
  lastName: string | null;
  role: CrewRole;
  liveStatus: number;
};

export type CrewDetailDoc = CrewListDoc & {
  maxMembers: number;
  maxOfficers: number;
  emblemIds: number[];
  members: CrewMemberDoc[];
};

export type CrewFindAllRes = {
  data: CrewListDoc[];
  total: number;
  page: number;
  limit: number;
  emblemIds: number[];
};
