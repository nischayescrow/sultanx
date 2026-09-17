import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

/**
 * Fastify-aware throttler that keys limits by the real client IP
 * when the app sits behind a trusted proxy (load balancer / nginx).
 */
@Injectable()
export class ThrottlerBehindProxyGuard extends ThrottlerGuard {
  /** Resolves the client IP from X-Forwarded-For when behind a trusted proxy. */
  protected async getTracker(req: Record<string, any>): Promise<string> {
    const forwarded = Array.isArray(req.ips) && req.ips.length > 0
      ? req.ips[0]
      : undefined;
    return forwarded || req.ip || req.socket?.remoteAddress || 'unknown';
  }
}
