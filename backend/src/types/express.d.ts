import 'express';
import type { UserRole } from '@/modules/user/schemas/user.schema';

declare global {
  namespace Express {
    interface Request {
      user?: string;
      session?: string;
      /** Staff role of the signed-in account, set by AuthMiddleware. */
      staffRole?: UserRole;
    }
  }
}
