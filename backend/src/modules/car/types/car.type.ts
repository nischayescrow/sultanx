import { Types } from 'mongoose';
import { EquippedDecal } from '@/modules/car-config/schema/car-config.schema';
import { CarStatus } from '../schemas/car.schema';

export interface CarResDocType {
  _id: Types.ObjectId;
  name: string;
  assetId: number;
  status: CarStatus;
  defaultDecalPlacement: EquippedDecal[];
}

export interface CarResponseDocType {
  assetId: number;
  name: string;
  status: CarStatus;
  defaultDecalPlacement: EquippedDecal[];
}
