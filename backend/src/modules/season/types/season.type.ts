import { LocalizedTextType } from '@/modules/localization/types/localized.type';

export type SeasonDoc = {
  id: string;
  seasonId: number;
  name: string;
  startDate: Date;
  endDate: Date;
  totalWeeks: number;
  isActive: boolean;
  createdAt?: Date;
  updatedAt?: Date;
};

export type SeasonFullDoc = Omit<SeasonDoc, 'name'> & {
  name: LocalizedTextType;
};

export type SeasonFindAllResType = {
  data: SeasonDoc[];
  total: number;
  page: number;
  limit: number;
};
