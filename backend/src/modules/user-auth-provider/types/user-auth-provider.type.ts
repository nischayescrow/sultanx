import { MongoEntity } from '@/types/common.type';
import {
  AuthProviderStatus,
  AuthType,
  UserAuthProvider,
} from '../schemas/user-auth-provider.schema';

export interface UserAuthProviderDoc {
  id: string;
  userId: string;
  authType: AuthType;
  authId: string;
  email: string | null;
  metaData: Record<string, any>;
  linkedAt: Date;
  status: AuthProviderStatus;
  createdAt?: Date;
  updatedAt?: Date;
}

export type UserAuthProviderPayload = Pick<
  MongoEntity<UserAuthProvider>,
  | 'userId'
  | 'authType'
  | 'authId'
  | 'email'
  | 'metaData'
  | 'linkedAt'
  | 'status'
>;
