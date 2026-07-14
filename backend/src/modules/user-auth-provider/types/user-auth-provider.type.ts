import { AuthType } from '../schemas/user-auth-provider.schema';
import { Types } from 'mongoose';

export interface UserAuthProviderDoc {
  id: string;
  userId: string | Types.ObjectId;
  authType: AuthType;
  authId: string;
  email: string | null;
  metaData: Record<string, any>;
  linkedAt: Date;
  createdAt?: Date;
  updatedAt?: Date;
}
