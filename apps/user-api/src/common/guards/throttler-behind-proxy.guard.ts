import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

type TrackedRequest = {
  user?: unknown;
  ip?: string;
  socket?: { remoteAddress?: string };
};

/**
 * Global HTTP throttle (P0.2.7.3). Registered after AuthGuard, so a signed-in
 * request is limited per user id (players behind one carrier NAT do not share
 * a bucket) and an anonymous one per client IP.
 * `req.ip` follows TRUST_PROXY: the socket address unless the request came
 * through a trusted proxy, so a direct client cannot pick its bucket with
 * X-Forwarded-For.
 */
@Injectable()
export class ThrottlerBehindProxyGuard extends ThrottlerGuard {
  protected getTracker(req: Record<string, unknown>): Promise<string> {
    const { user, ip, socket } = req as TrackedRequest;
    if (typeof user === 'string' && user.length > 0) {
      return Promise.resolve(`user:${user}`);
    }
    return Promise.resolve(`ip:${ip || socket?.remoteAddress || 'unknown'}`);
  }
}
