export interface CrewDoc {
  id: string;
  name: string;
  tag: string;
  emblemId: number;
  visibility: number;
  crewCode: string;
  leaderId: string;
  leaderName: string;
  memberCount: number;
  seasonScore: number | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface CrewMemberDoc {
  userId: string;
  playerId: string;
  firstName: string | null;
  lastName: string | null;
  role: number;
  liveStatus: number;
}

export interface CrewDetailDoc extends CrewDoc {
  maxMembers: number;
  maxOfficers: number;
  emblemIds: number[];
  members: CrewMemberDoc[];
}
