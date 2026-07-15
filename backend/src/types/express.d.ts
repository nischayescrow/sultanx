import 'express';
import { SessionHash } from '@/modules/auth/types/auth.type';
import { UserDoc } from '@/modules/user/types/user.type';

declare global {
  namespace Express {
    interface Request {
      user?: UserDoc;
      session?: SessionHash;
    }
  }
}
