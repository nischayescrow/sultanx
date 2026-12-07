import { LocalizedText } from '@/modules/localization/schema/localizedText.schema';
import {
  CarGrabConfigStatus,
  CarGrabStackSource,
} from '../schemas/car-grab-config.schema';

export type CarGrabStackEntryDoc = {
  source: CarGrabStackSource;
  sourceId: string;
};

export type CarGrabConfigPayload = {
  gameMode: string;
  configVersion: number;
  status: CarGrabConfigStatus;
  minPlayers: number;
  everyNthChallenge: number;
  announcementLeadSeconds: number;
  previousWinnerDelaySeconds: number;
  announcementText?: LocalizedText | null;
  stack: CarGrabStackEntryDoc[];
};

/** English-only list row. */
export type CarGrabConfigDoc = {
  id: string;
  gameMode: string;
  gameModeName?: string;
  configVersion: number;
  status: CarGrabConfigStatus;
  minPlayers: number;
  everyNthChallenge: number;
  announcementLeadSeconds: number;
  previousWinnerDelaySeconds: number;
  announcementText?: string | null;
  stack: CarGrabStackEntryDoc[];
  createdAt?: Date;
  updatedAt?: Date;
};

/** Full localized document for findById. */
export type CarGrabConfigFullDoc = Omit<
  CarGrabConfigDoc,
  'announcementText'
> & {
  announcementText?: LocalizedText | null;
};

export type CarGrabConfigFindAllResType = {
  data: CarGrabConfigDoc[];
  total: number;
  page: number;
  limit: number;
};
