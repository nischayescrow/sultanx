import { Injectable } from '@nestjs/common';

/**
 * Sultan's VIP Circle status hook (Garage #8; M16). VIP-only identity items
 * (source `vip`: NFR-023 VIP Name Frame, TTL-050 VIP Title) equip only while
 * the membership is active. The membership itself is M19 (Subscriptions):
 * until then nobody is a member, so this returns false and M19 replaces the
 * body (keep the signature: the Garage equip and lapse revert call it).
 */
@Injectable()
export class VipStatusService {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars, @typescript-eslint/require-await
  async isActive(_userId: string): Promise<boolean> {
    return false;
  }
}
