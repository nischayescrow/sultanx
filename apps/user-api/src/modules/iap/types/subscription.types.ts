import type { SubscriptionKind } from '@/modules/config/keys/subscriptions.schema';
import type { SubscriptionState } from '../schemas/subscription.schema';

/** One product card (STO-21 / STO-22). Prices come from the billing SDK (store-localised). */
export interface SubscriptionProductView {
  kind: SubscriptionKind;
  productId: string;
  name: string;
  period: 'week' | 'month';
  /** RG on purchase and on each renewal (0 for VIP). */
  instantRg: number;
  /** RG per daily claim (0 for VIP). */
  dailyRg: number;
  /** Daily claims per term (0 for VIP). */
  claims: number;
  /** Total RG per term = instant + daily × claims (the card's largest element). */
  totalRg: number;
}

/** What the Captain holds of one kind (null in the view when never bought). */
export interface SubscriptionHoldingView {
  kind: SubscriptionKind;
  productId: string;
  state: SubscriptionState;
  /** Paid (or in the store's grace period): perks on / the vault is open. */
  active: boolean;
  autoRenewing: boolean;
  /** Next renewal (active + auto-renewing), ISO; null otherwise. */
  renewsAt: string | null;
  /** End of the paid period, ISO. */
  endsAt: string;
  /** Vaults: claims taken / granted in the current term. */
  claimed: number;
  claims: number;
  /** Vaults: claims ready now (banked days included, all terms). */
  claimable: number;
}

export interface MemberRewardView {
  code: string;
  name: string;
  rarity: string;
  /** Unity: the themed car (car_skin) / the accessory's asset id. */
  assetId: number;
  assetType: string;
  /** Member car: the car model asset id (3D) and its kit size. */
  modelAssetId: number | null;
  kitCount: number;
}

/** GET /iap/subscriptions (STO-21 / STO-22, LOB-01k). */
export interface SubscriptionsView {
  store: 'google_play';
  /** False → STO-21c / STO-22c guest gate (link before buying). */
  accountLinked: boolean;
  obfuscatedAccountId: string | null;
  products: SubscriptionProductView[];
  holdings: Record<SubscriptionKind, SubscriptionHoldingView | null>;
  vip: {
    active: boolean;
    renewsAt: string | null;
    endsAt: string | null;
    /** This season's member car (month 1) and accessory (month 2). */
    season: number | null;
    memberCar: MemberRewardView | null;
    accessory: MemberRewardView | null;
    /** The member owns this season's car (STO-22b "This season's car is in your Garage"). */
    memberCarOwned: boolean;
    perks: {
      rgPackBonusPct: number;
      plateEarlyHours: number;
      supportHours: number;
    };
  };
}

/** One vault on LOB-05 (pill + daily claim popup). */
export interface VaultView {
  kind: SubscriptionKind;
  productId: string;
  name: string;
  active: boolean;
  /**
   * BF15 · Subscriptions #19: the renewal payment failed and the store is in
   * its grace period (Falcon 3 days, Royal 7): the vault stays open, but the
   * daily claims bank and pay out only once the payment goes through.
   */
  paymentPending: boolean;
  /** BF15: claims banked while the payment is pending (not claimable yet). */
  pendingClaims: number;
  /** BF15b · #20: their RG (LOB-05d "Claims saved" amount); granted when the payment goes through. */
  pendingRg: number;
  dailyRg: number;
  /** Claims ready now, banked days included, and their RG. */
  readyClaims: number;
  readyRg: number;
  /** Current term: claims taken / granted. */
  claimed: number;
  claims: number;
  /** Already claimed today (Asia/Riyadh day). */
  claimedToday: boolean;
  /** Next claim unlocks at (ISO); null when nothing more unlocks. */
  nextClaimAt: string | null;
  renewsAt: string | null;
  endsAt: string;
}

/** POST /iap/vaults/claim. */
export interface VaultClaimView {
  claimed: { kind: SubscriptionKind; claims: number; rg: number }[];
  totalRg: number;
  balances: { rc: number; rg: number };
  vaults: VaultView[];
}

/** GET /iap/subscription-card (LOB-06a / 06b). */
export interface SubscriptionCardView {
  show: boolean;
  /** `vaults` = LOB-06a, `vip` = LOB-06b. */
  kind: 'vaults' | 'vip' | null;
  products: SubscriptionProductView[];
}
