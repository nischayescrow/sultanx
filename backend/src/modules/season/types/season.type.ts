export interface SeasonDoc {
  id: string;
  seasonId: number;
  name: string;
  startDate?: Date;
  endDate?: Date;
  timezone: string;
  weekDurationDays: number;
  totalWeeks: number;
  isActive: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface SeasonFullDoc {
  id: string;
  seasonId: number;
  name: { en: string; ar: string };
  startDate?: Date;
  endDate?: Date;
  timezone: string;
  weekDurationDays: number;
  totalWeeks: number;
  isActive: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface SeasonFindAllResType {
  data: SeasonDoc[];
  total: number;
  page: number;
  limit: number;
}
