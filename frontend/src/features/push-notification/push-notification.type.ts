export type PushDataPair = {
  key: string;
  value: string;
};

export type PushPreviewPlayer = {
  playerId: string;
  firstName: string | null;
  lastName: string | null;
  hasToken: boolean;
};

export type PushPreview = {
  audienceSize: number;
  deliverable: number;
  players?: PushPreviewPlayer[];
  avgPushesToday?: number | null;
  avgPushesWeek?: number | null;
};

export type NotificationGroup = {
  id: string;
  name: string;
  note: string | null;
  memberCount: number;
  deliverable: number;
  createdAt?: string;
  updatedAt?: string;
};

export type GroupMember = {
  userId: string;
  playerId: string;
  firstName: string | null;
  lastName: string | null;
  accStatus: number | null;
  hasToken: boolean;
};

export type PushPlayer = {
  id: string;
  playerId: string;
  firstName: string | null;
  lastName: string | null;
  hasToken: boolean;
};

export type PushFailure = {
  userId: string;
  playerId: string;
  reason: string;
};

export type PushCampaign = {
  id: string;
  titleEn: string;
  bodyEn: string;
  titleAr: string;
  bodyAr: string;
  deepLink: string | null;
  imageUrl: string | null;
  ctaEn?: string | null;
  ctaAr?: string | null;
  ntId?: string | null;
  templateVariant?: string | null;
  templateVariantB?: string | null;
  splitPercent?: number | null;
  scheduleMode?: number;
  repeatEvery?: number | null;
  localTime?: boolean;
  holdoutPercent?: number | null;
  reviewComment?: string | null;
  approvedAt?: string | null;
  data: PushDataPair[];
  audienceType: number;
  playerIds: string[];
  players?: PushPlayer[];
  groupId: string | null;
  crewId: string | null;
  segmentId?: string | null;
  firstApprovedBy?: string | null;
  audienceLabel: string;
  playerFilter?: PushPlayerFilter | null;
  status: number;
  scheduledAt: string | null;
  sentAt: string | null;
  createdByName: string;
  targetedCount: number;
  successCount: number;
  failureCount: number;
  failures?: PushFailure[];
  isTest: boolean;
  paused?: boolean;
  usedFallbackZone?: boolean;
  errorMessage: string | null;
  createdAt?: string;
};

export type PushPlayerFilter = {
  ranks?: number[];
  levelMin?: number | null;
  levelMax?: number | null;
  inactiveDays?: number | null;
  platform?: number | null;
  language?: string | null;
  tutorialIncomplete?: boolean;
  notInCrew?: boolean;
};

export const audienceLabel = (type: number) => {
  if (type === 1) return "Group";
  if (type === 2) return "Crew";
  if (type === 3) return "All active users";
  if (type === 4) return "Filtered players";
  if (type === 5) return "Segment";
  return "Players";
};

export const statusLabel = (status: number) => {
  if (status === 1) return "Scheduled";
  if (status === 2) return "Sending";
  if (status === 3) return "Sent";
  if (status === 4) return "Failed";
  if (status === 5) return "Cancelled";
  if (status === 6) return "In review";
  return "Draft";
};

export const playerLabel = (player: {
  firstName?: string | null;
  lastName?: string | null;
  playerId?: string;
}) => {
  const name = `${player.firstName ?? ""} ${player.lastName ?? ""}`.trim();
  return name || player.playerId || "Player";
};

/** DD/MM/YYYY, HH:MM:SS AM/PM in the admin's local time. */
export const formatPushDate = (
  value?: string | Date | null,
  empty = "—",
) => {
  if (value == null || value === "") return empty;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return empty;
  const pad = (part: number) => String(part).padStart(2, "0");
  const hours24 = date.getHours();
  const hours12 = hours24 % 12 || 12;
  const meridiem = hours24 < 12 ? "AM" : "PM";
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}, ${pad(hours12)}:${pad(date.getMinutes())}:${pad(date.getSeconds())} ${meridiem}`;
};

export const apiError = (error: any) => {
  const message = error?.response?.data?.message;
  if (Array.isArray(message)) return message[0];
  return message || error?.message || "Request failed";
};
