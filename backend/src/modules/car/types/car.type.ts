import { Types } from 'mongoose';
import { CarStatus } from '../schemas/car.schema';

export interface CarResDocType {
  _id: Types.ObjectId;
  name: string;
  topSpeed: number;
  breaking: number;
  fuel: number;
  locked: number;
  unlockedAtLevel: number;
  status: CarStatus;
}

export interface CarResponseDocType {
  id: Types.ObjectId;
  name: string;
  topSpeed: number;
  breaking: number;
  fuel: number;
  locked: number;
  unlockedAtLevel: number;
  status: CarStatus;
}
