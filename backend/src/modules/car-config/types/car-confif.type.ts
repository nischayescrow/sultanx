import { Types } from 'mongoose';

export interface CarConfigDocType {
  id: string;
  userId: Types.ObjectId;
  baseCarId: Types.ObjectId;
  acquiredAt: Date;
  decal: Types.ObjectId;
  rims: Types.ObjectId;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface CarConfigResDocType {
  id: string;
  userId: string;
  baseCarId: string;
  acquiredAt: Date;
  decal: string;
  rims: string;
  createdAt?: Date;
  updatedAt?: Date;
}
