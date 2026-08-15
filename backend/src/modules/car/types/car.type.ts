import { Types } from 'mongoose';
import { CarStatus } from '../schemas/car.schema';

export interface CarResDocType {
  _id: Types.ObjectId;
  name: string;
  assetId: number;
  status: CarStatus;
}

export interface CarResponseDocType {
  assetId: number;
  name: string;
  status: CarStatus;
}
