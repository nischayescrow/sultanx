import { Types } from 'mongoose';
import { CarStatus, DecalGeometry } from '../schemas/car.schema';

export interface CarResDocType {
  _id: Types.ObjectId;
  name: string;
  assetId: number;
  status: CarStatus;
  defaultDecalGeometry: DecalGeometry[];
}

export interface CarResponseDocType {
  assetId: number;
  name: string;
  status: CarStatus;
  defaultDecalGeometry: DecalGeometry[];
}
