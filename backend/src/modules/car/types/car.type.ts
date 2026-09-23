import { LocalizedTextType } from '../../localization/types/localized.type';
import { CarStatus, DecalGeometry } from '../schemas/car.schema';

export interface CarPayload {
  name: LocalizedTextType;
  assetId: number;
  status: CarStatus;
  defaultDecalGeometry?: DecalGeometry[];
}

export interface CarFullDoc extends CarPayload {
  id: string;
  defaultDecalGeometry: DecalGeometry[];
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
