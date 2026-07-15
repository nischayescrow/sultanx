import { MongoEntity } from '@/types/common.type';
import { AuthProviderStatus, AuthType } from '../schemas/user-auth-provider.schema';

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
  MongoEntity<import('../schemas/user-auth-provider.schema').UserAuthProvider>,
  'userId' | 'authType' | 'authId' | 'email' | 'metaData' | 'linkedAt' | 'status'
>;
