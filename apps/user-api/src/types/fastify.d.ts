import 'fastify';
import type { UserRole } from '@/modules/user/schemas/user.schema';

declare module 'fastify' {
  interface FastifyRequest {
    user: string;
    /** Staff role of the caller, set by AdminGuard on `@AdminOnly` routes. */
    staffRole?: UserRole;
  }
}
