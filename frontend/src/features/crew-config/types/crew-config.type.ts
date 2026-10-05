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
};

export type CrewConfigPayload = Omit<CrewConfigDoc, "id">;
