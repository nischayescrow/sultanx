/**
 * M19: the membership source behind `VipStatusService` (provided by IapModule
 * as the subscription service). A token, not the class, so player-inventory
 * never imports the subscription code (that import would be circular).
 */
export const VIP_MEMBERSHIP = Symbol('VIP_MEMBERSHIP');

export interface VipMembership {
  /** Sultan's VIP Circle paid now (or in the store's grace period). */
  vipActive(userId: string): Promise<boolean>;
  /** BF53: the same, after re-reading a VIP row past its expiry from the store. */
  vipActiveNow?(userId: string): Promise<boolean>;
}
