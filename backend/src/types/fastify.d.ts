import 'fastify';
import type { UserRole } from '@/modules/user/schemas/user.schema';

declare module 'fastify' {
  interface FastifyRequest {
    user: string;
    /** `session_id` claim of the caller's access token, set by AuthGuard with `user`. */
    sessionId: string;
    /** Staff role of the caller, set by AdminGuard on `@AdminOnly` routes. */
    staffRole?: UserRole;
  }
}
