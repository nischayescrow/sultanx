import { LocalizedTextType } from '../../localization/types/localized.type';
import { CarStatus } from '../schemas/car.schema';

export interface CarPayload {
  name: LocalizedTextType;
  topSpeed: number;
  breaking: number;
  fuel: number;
  unlockedAtLevel: number;
  assetId: number;
  status: CarStatus;
}

export interface CarFullDoc extends CarPayload {
  id: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface CarDoc extends Omit<CarFullDoc, 'name'> {
  name: string;
}

export interface CarFindAllResType {
  data: CarDoc[];
  total: number;
  page: number;
  limit: number;
}
