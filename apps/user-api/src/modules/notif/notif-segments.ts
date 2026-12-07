/**
 * Segment library (Notifications › Segments, ADM-27): read-only logic from
 * the GDD. Segments resolve to Captain ids in the game backend (decision
 * 2026-10-22: Mongo now, a BigQuery import later for SG-03/04/05/16);
 * Firebase Audiences are not used. `available` = countable and targetable
 * from data the game stores today.
 */
export interface SegmentDef {
  id: string;
  name: string;
  logic: string;
  /** GDD source column. */
  source: string;
  refresh: string;
  example: string;
  available: boolean;
  /** Why it cannot be targeted yet. */
  missing: string | null;
}

export const NOTIF_SEGMENTS: readonly SegmentDef[] = [
  {
    id: 'SG-01',
    name: 'New players',
    logic: 'first_open <= 3d ago',
    source: 'Backend segment (real-time): account creation date',
    refresh: 'Real-time',
    example: 'NT-001/002 only; permission flow',
    available: true,
    missing: null,
  },
  {
    id: 'SG-02',
    name: 'Engaged core',
    logic: '>=4 active days in last 7; matches_lifetime_band >= 10-24',
    source: 'Backend segment (user property)',
    refresh: 'Daily',
    example: 'Drop, BP, contracts pushes',
    available: false,
    missing:
      'deferred: active-day history and the lifetime-match band are not stored yet; no M07 send needs it',
  },
  {
    id: 'SG-03',
    name: 'Weekly Ranked Drifters',
    logic: '>=5 ranked match_end this ISO week',
    source: 'Backend segment: settled online matches (BigQuery export later)',
    refresh: 'Daily',
    example: 'Season/rank messaging',
    available: true,
    missing: null,
  },
  {
    id: 'SG-04',
    name: 'At-risk',
    logic: '0 sessions in 4-6d AND >=14 active days lifetime',
    source: 'BigQuery',
    refresh: 'Daily',
    example: 'NT-024',
    available: false,
    missing: 'active-day history (BigQuery import)',
  },
  {
    id: 'SG-05',
    name: 'Lapsed 7/14/30',
    logic: 'No session for exactly 7/14/30d',
    source: 'App opens (BigQuery later)',
    refresh: 'Daily',
    example: 'NT-023 ladder',
    available: true,
    missing: null,
  },
  {
    id: 'SG-06',
    name: 'Vault subscribers',
    logic:
      'sub_status in (falcon, royal, both, vip+falcon, vip+royal, vip+both)',
    source: 'User property',
    refresh: 'Real-time',
    example: 'NT-004/005',
    available: true,
    missing: null,
  },
  {
    id: 'SG-07',
    name: "Sultan's VIP Circle",
    // Server & Backend #13: stored as `vip` (old `circle` / `circle+royal` /
    // `sultans_circle` read as aliases for one release).
    logic: 'sub_status contains vip',
    source: 'User property',
    refresh: 'Real-time',
    example: 'NT-019/020, priority support',
    available: true,
    missing: null,
  },
  {
    id: 'SG-08',
    name: 'Claim-streak broken',
    logic: 'Subscriber with vault_claim missing 2 consecutive days',
    source: 'BigQuery',
    refresh: 'Daily',
    example: 'Renewal-risk save (service tone)',
    available: false,
    missing: 'vault_claim history (BigQuery import)',
  },
  {
    id: 'SG-09',
    name: 'BP premium unfinished',
    logic: 'bp_premium=true AND tier<30 in active/ended season',
    source: 'User property + BQ',
    refresh: 'Daily',
    example: 'NT-006/007/028',
    available: false,
    missing: 'Battle Pass (M23)',
  },
  {
    id: 'SG-10',
    name: 'Wishlist holders',
    logic: '>=1 active wishlist_add item',
    source: 'BigQuery',
    refresh: 'Daily',
    example: 'NT-012',
    available: false,
    missing: 'wishlist (M17)',
  },
  {
    id: 'SG-11',
    name: 'Auction participants',
    logic: 'auction_event bid in current auction week',
    source: 'BigQuery/real-time server',
    refresh: 'Real-time',
    example: 'NT-017/018',
    available: false,
    missing: 'served by the auction triggers, not campaigns',
  },
  {
    id: 'SG-12',
    name: 'Renters (active)',
    logic: 'rental_event start without convert/expire',
    source: 'Server state',
    refresh: 'Real-time',
    example: 'NT-015/016',
    available: false,
    missing: 'rentals (G07)',
  },
  {
    id: 'SG-13',
    name: 'Payer tiers',
    logic: 'payer_tier in (minnow,dolphin,whale)',
    source: 'User property (nightly)',
    refresh: 'Daily',
    example: 'Tone and cap tuning',
    available: false,
    missing: 'payments (M18)',
  },
  {
    id: 'SG-14',
    name: 'Ramadan-mode geos',
    logic: 'country in fasting-observance set during Ramadan dates',
    source: 'Remote config + geo',
    refresh: 'Seasonal',
    example: 'Send-window shift to post-iftar',
    available: false,
    missing: 'used by the Ramadan window, not a campaign audience',
  },
  {
    id: 'SG-16',
    name: 'Notification-fatigued',
    logic: '<=1 open of last 10 pushes OR opt-out of any category in 30d',
    source: 'BigQuery',
    refresh: 'Daily',
    example: 'Auto-throttle to P0 transactional only',
    available: false,
    missing: 'open history (fatigue job, LiveOps maturity)',
  },
];

/**
 * SG-06 / SG-07 membership from the Captain's `sub_status` (M19
 * `subStatusOf`: falcon / royal / both / vip / vip+falcon / vip+royal /
 * vip+both / none). SG-06 = Notifications › Segments (Ashish 2026-11-27,
 * Bilkesh OK): `sub_status in (falcon, royal, both, vip+falcon, vip+royal,
 * vip+both)`, so a VIP who also holds a vault is in SG-06 and SG-07.
 */
export const SG06_SUB_STATUSES: readonly string[] = [
  'falcon',
  'royal',
  'both',
  'vip+falcon',
  'vip+royal',
  'vip+both',
];

export function inSubStatusSegment(
  segmentId: 'SG-06' | 'SG-07',
  subStatus: string,
): boolean {
  return segmentId === 'SG-06'
    ? SG06_SUB_STATUSES.includes(subStatus)
    : subStatus.split('+').includes('vip');
}

export function findSegment(id: string): SegmentDef | null {
  return NOTIF_SEGMENTS.find((s) => s.id === id) ?? null;
}
