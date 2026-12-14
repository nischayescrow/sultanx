import { Injectable, Logger } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { VIP_MEMBERSHIP, type VipMembership } from './vip-membership';

/**
 * Sultan's VIP Circle status hook (Garage #8; M16, filled by M19). VIP-only
 * identity items (source `vip`: NFR-023 VIP Name Frame, TTL-050 VIP Title)
 * equip only while the membership is active; plate auctions open their
 * 2-hour early window to members (Number Plate Economy #17).
 *
 * Active = a `vip` subscription paid until later, or in the store's grace
 * period (M19 `SubscriptionService.vipActive`, provided as `VIP_MEMBERSHIP`).
 * It is looked up lazily (IapModule imports this module, not the other way),
 * so a context without it (unit tests) answers false.
 */
@Injectable()
export class VipStatusService {
  private readonly logger = new Logger(VipStatusService.name);
  private subs: VipMembership | null | undefined;

  constructor(private readonly moduleRef: ModuleRef) {}

  async isActive(userId: string): Promise<boolean> {
    const subs = this.subscriptions();
    if (!subs) return false;
    try {
      // BF53 · TC-387: a VIP row past its expiry is re-read first (renewal vs lapse).
      return await (subs.vipActiveNow
        ? subs.vipActiveNow(userId)
        : subs.vipActive(userId));
    } catch (error) {
      // Fail closed: a VIP-only perk is not given when the state can't be read.
      this.logger.warn(
        `VIP status unavailable user=${userId}: ${String(error)}`,
      );
      return false;
    }
  }

  private subscriptions(): VipMembership | null {
    if (this.subs === undefined) {
      try {
        this.subs = this.moduleRef.get<VipMembership>(VIP_MEMBERSHIP, {
          strict: false,
        });
      } catch {
        this.subs = null;
      }
    }
    return this.subs ?? null;
  }
}
