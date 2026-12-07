import { Types } from 'mongoose';

export type MongoProjection = Record<string, 0 | 1>;

export type MongoEntity<T> = T & {
  _id: Types.ObjectId;
};

export enum Language {
  ENGLISH = 'en',
  ARABIC = 'ar',
}
