export type CrewConfigDoc = {
  id: string;
  status: "active" | "inactive";
  maxMembers: number;
  maxOfficers: number;
  nameMinLength: number;
  nameMaxLength: number;
  tagMinLength: number;
  tagMaxLength: number;
  emblemIds: number[];
  /** Crew #5: open join requests per Captain (default 5). */
  maxOpenJoinRequests: number;
  /** Crew #5: invites per crew per Riyadh day (default 30). */
  maxInvitesPerCrewPerDay: number;
};

export type CrewConfigPayload = Omit<CrewConfigDoc, "id">;
