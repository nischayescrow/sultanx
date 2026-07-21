import { AuthType } from '../schemas/user-auth-provider.schema';
import { Types } from 'mongoose';

export interface UserAuthProviderDoc {
  id: string;
  userId: string | Types.ObjectId;
  authType: AuthType;
  authId: string;
  metaData: Record<string, any>;
  linkedAt: Date;
  createdAt?: Date;
  updatedAt?: Date;
}
