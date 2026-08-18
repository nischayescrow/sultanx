import { LocalizedTextType } from '../../localization/types/localized.type';
import { EquippedDecal } from '@/modules/car-config/schemas/car-config.schema';
import { CarStatus } from '../schemas/car.schema';

export interface CarPayload {
  name: LocalizedTextType;
  assetId: number;
  status: CarStatus;
  defaultDecalPlacement?: EquippedDecal[];
}

export interface CarFullDoc extends CarPayload {
  id: string;
  defaultDecalPlacement: EquippedDecal[];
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
