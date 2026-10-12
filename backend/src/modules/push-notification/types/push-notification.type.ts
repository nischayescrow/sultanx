import {
  PushAudienceType,
  PushCampaignStatus,
  PushPlayerFilter,
} from '../schemas/notification-campaign.schema';
import { UserBrief } from '@/modules/user/types/user.type';

export type PushDataView = {
  key: string;
  value: string;
};

export type PushFailureView = {
  userId: string;
  playerId: string;
  reason: string;
};

export type NotificationGroupDoc = {
  id: string;
  name: string;
  note: string | null;
  memberCount: number;
  deliverable: number;
  createdAt?: Date;
  updatedAt?: Date;
};

export type NotificationGroupMemberDoc = {
  userId: string;
  playerId: string;
  firstName: string | null;
  lastName: string | null;
  accStatus: number | null;
  hasToken: boolean;
};

export type NotificationCampaignDoc = {
  id: string;
  titleEn: string;
  bodyEn: string;
  titleAr: string;
  bodyAr: string;
  deepLink: string | null;
  imageUrl: string | null;
  ctaEn: string | null;
  ctaAr: string | null;
  ntId: string | null;
  templateVariant: string | null;
  templateVariantB: string | null;
  splitPercent: number | null;
  scheduleMode: number;
  repeatEvery: number | null;
  localTime: boolean;
  holdoutPercent: number | null;
  data: PushDataView[];
  audienceType: PushAudienceType;
  playerIds: string[];
  players?: UserBrief[];
  groupId: string | null;
  crewId: string | null;
  segmentId: string | null;
  audienceLabel: string;
  playerFilter: PushPlayerFilter | null;
  status: PushCampaignStatus;
  scheduledAt: Date | null;
  sentAt: Date | null;
  reviewComment: string | null;
  approvedAt: Date | null;
  firstApprovedBy: string | null;
  createdBy: string;
  createdByName: string;
  targetedCount: number;
  successCount: number;
  failureCount: number;
  failures?: PushFailureView[];
  isTest: boolean;
  paused: boolean;
  usedFallbackZone: boolean;
  errorMessage: string | null;
  createdAt?: Date;
  updatedAt?: Date;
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
  avgPushesToday: number | null;
  avgPushesWeek: number | null;
};
