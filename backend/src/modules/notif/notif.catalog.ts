import { NotifCategory } from './types/notif.types';

export type NotifPriority = 'P0' | 'P1' | 'P2';

/** One copy row of the Notifications › Copy sheet. */
export interface NotifCopyVariant {
  /** A, B, C…; a named GDD variant (Fallback, Won…) takes the next free letter. */
  variant: string;
  /** The GDD variant name when it is not a letter. */
  label: string | null;
  title: string;
  body: string;
  cta: string;
  tone: string;
}

export interface NotifCatalogItem {
  id: string;
  name: string;
  category: NotifCategory;
  /** The Catalog `Channel` text. */
  channel: string;
  /** Push is part of the channel (the send service may send it). */
  push: boolean;
  /** An Inbox row is the mandatory leg (Architecture "In-game Inbox"). */
  inbox: boolean;
  /** Scheduled by the client as a local notification (NT-001/002). */
  local: boolean;
  /** An in-app card rendered by the client (NT-006/014/016/032). */
  inApp: boolean;
  priority: NotifPriority;
  /** `sultanx://` route without the scheme. */
  deeplink: string;
  trigger: string;
  /** Triggers sheet `Source`. */
  source: string | null;
  variables: string[];
  /** Same type repeats after 20 h; the others wait 72 h (Guardrails dedupe). */
  daily: boolean;
  /** A real expiring state: urgency copy is allowed (Guardrails, no fake urgency). */
  expiring: boolean;
  /** Transactional: outside the daily/weekly caps and sent at once, quiet hours or not (Rules #7). */
  capExempt: boolean;
  /** Only these variants are transactional (NT-018 Won / Refund). */
  capExemptVariants?: string[];
  variants: NotifCopyVariant[];
}

/**
 * Notifications › Catalog + Copy + Triggers (41 types; NT-009 removed,
 * NT-033/034 added; NT-035/036 added by hand from the drive GDD until the
 * accepted `gdd_txt` has them; NT-037/038 added by hand from the drive GDD
 * (Ashish 2026-11-24) until the accepted `gdd_txt` has them). Generated from
 * `docs/gdd_txt/Sultan_X_Notifications.txt`; regenerate from the GDD rather
 * than editing copy by hand.
 * Flags from the Guardrails/Rules sheets: daily = NT-001/002/004;
 * cap-exempt (transactional: no caps, quiet hours or Ramadan window, Rules
 * #7) = NT-005, NT-018 Won/Refund, NT-029, NT-030, NT-037/038/039 (NT-039
 * added by BF28), NT-040/041 (BF73); expiring = season
 * (NT-008), rest (NT-011), rental (NT-015), auctions (NT-017/018), grace
 * week (NT-028).
 */
export const NOTIF_CATALOG: readonly NotifCatalogItem[] = [
  {
    id: 'NT-001',
    name: 'Daily Reward unclaimed',
    category: NotifCategory.ECONOMY,
    channel: 'Local + Push',
    push: true,
    inbox: false,
    local: true,
    inApp: false,
    priority: 'P0',
    deeplink: 'home/daily_bonus',
    trigger: 'Time/state: 20:00 local if daily_bonus_claim absent today',
    source: 'Client (local)',
    variables: ['day_index', 'rc_amount', 'n', 'reward_name'],
    daily: true,
    expiring: false,
    capExempt: false,
    variants: [
      {
        variant: 'A',
        label: null,
        title: 'Your Daily Reward is waiting',
        body: 'Day {day_index} pays {rc_amount} RC. Collect before the daily reset.',
        cta: 'Collect',
        tone: 'Warm, matter-of-fact',
      },
      // BF17: drive GDD Copy "(B) Week progress" (no streak: Daily Reward #1).
      {
        variant: 'B',
        label: null,
        title: 'Week progress',
        body: "{n} of 7 days claimed this week. Today's {rc_amount} RC is waiting.",
        cta: 'Collect',
        tone: 'Light stakes',
      },
      {
        variant: 'C',
        label: 'Fallback',
        title: 'Your Daily Reward is waiting',
        body: "Today's reward: {reward_name}. Collect before the daily reset.",
        cta: 'Collect',
        tone: 'Warm, matter-of-fact',
      },
    ],
  },
  {
    id: 'NT-002',
    name: 'Daily Contracts reset',
    category: NotifCategory.PROGRESSION,
    channel: 'Local',
    push: false,
    inbox: false,
    local: true,
    inApp: false,
    priority: 'P1',
    deeplink: 'missions/daily',
    trigger: 'Time: daily reset + player-typical play hour',
    source: 'Client (local)',
    variables: [],
    daily: true,
    expiring: false,
    capExempt: false,
    variants: [
      // BF29: Notifications › Copy (GDD 2026-11-26, Maulik §77.7).
      {
        variant: 'A',
        label: null,
        title: 'New contracts',
        body: '2 fresh daily missions are waiting.',
        cta: 'Play',
        tone: 'Neutral',
      },
    ],
  },
  {
    id: 'NT-003',
    name: 'Weekly Contracts expiring',
    category: NotifCategory.PROGRESSION,
    channel: 'Push',
    push: true,
    inbox: false,
    local: false,
    inApp: false,
    priority: 'P0',
    deeplink: 'missions/weekly',
    trigger: 'State: >=2 weekly missions incomplete 24h before weekly reset',
    source: 'Backend scheduler',
    variables: ['n_left', 'rc_total'],
    daily: false,
    expiring: false,
    capExempt: false,
    variants: [
      {
        variant: 'A',
        label: null,
        title: 'Contracts expire tomorrow',
        body: '{n_left} weekly contracts still open - worth {rc_total} RC.',
        cta: 'View Contracts',
        tone: 'Professional (tycoon tone)',
      },
    ],
  },
  {
    id: 'NT-004',
    name: 'Vault daily claim reminder',
    category: NotifCategory.MONETIZATION,
    channel: 'Push',
    push: true,
    inbox: false,
    local: false,
    inApp: false,
    priority: 'P0',
    deeplink: 'house/vault',
    trigger: 'State: subscriber, vault_claim absent by 19:00 local',
    source: 'Backend scheduler',
    // BF15: Copy A vars rg_daily, sku_name; B rg_daily, bank_days (Falcon only).
    variables: ['rg_daily', 'sku_name', 'bank_days'],
    daily: true,
    expiring: false,
    capExempt: false,
    variants: [
      {
        variant: 'A',
        label: null,
        title: 'Your vault is open',
        body: '{rg_daily} RG ready to claim today.',
        cta: 'Claim',
        tone: 'Service, zero pressure',
      },
      {
        variant: 'B',
        label: null,
        title: 'Banked note',
        body: '{rg_daily} RG today. Unclaimed days bank for {bank_days} days.',
        cta: 'Claim',
        tone: 'Informative',
      },
    ],
  },
  {
    id: 'NT-005',
    name: 'Sub renewal receipt / lapse notice',
    category: NotifCategory.SYSTEM,
    channel: 'Inbox + Push',
    push: true,
    inbox: true,
    local: false,
    inApp: false,
    priority: 'P0',
    deeplink: 'house/subscriptions',
    trigger: 'Event: subscription_state renew/lapse',
    source: 'Backend event',
    variables: ['sku_name', 'term', 'receipt_no', 'end_date', 'lapse_effect'],
    daily: false,
    expiring: false,
    capExempt: true,
    variants: [
      {
        variant: 'A',
        label: 'Renewal',
        title: '{sku_name} renewed',
        body: 'Your {sku_name} renewed for {term}. Receipt {receipt_no} is in your Inbox.',
        cta: 'View Receipt',
        tone: 'Service, transparent',
      },
      {
        variant: 'B',
        label: 'Lapse',
        title: '{sku_name} has ended',
        body: '{sku_name} ended on {end_date}. Everything you own stays yours. {lapse_effect}',
        cta: 'Manage',
        tone: 'Transparent, no guilt',
      },
    ],
  },
  {
    id: 'NT-006',
    name: 'BPXP weekly pacing',
    category: NotifCategory.PROGRESSION,
    channel: 'In-App',
    push: false,
    inbox: false,
    local: false,
    inApp: true,
    priority: 'P1',
    deeplink: 'battle_pass',
    trigger: 'State: session start, BP behind pace for T30 by >5 tiers',
    source: 'Client in-app',
    variables: ['tier_now', 'tiers_per_week', 'target_tier'],
    daily: false,
    expiring: false,
    capExempt: false,
    variants: [
      {
        variant: 'A',
        label: 'In-App',
        title: 'Pass pace',
        body: "You're on Tier {tier_now}. About {tiers_per_week} tiers a week reaches Tier {target_tier} by season end.",
        cta: 'Open Pass',
        tone: 'Informative, no pressure',
      },
    ],
  },
  {
    id: 'NT-007',
    name: 'BP milestone within reach',
    category: NotifCategory.PROGRESSION,
    channel: 'Push',
    push: true,
    inbox: false,
    local: false,
    inApp: false,
    priority: 'P1',
    deeplink: 'battle_pass',
    trigger: 'State: tier in {1-2 below milestone} and 3+ days inactive on BP',
    source: 'Backend scheduler',
    variables: ['milestone_name', 'tiers_left', 'reward_name'],
    daily: false,
    expiring: false,
    capExempt: false,
    variants: [
      {
        variant: 'A',
        label: null,
        title: 'One push from the {milestone_name}',
        body: "You're {tiers_left} tier(s) from {reward_name}.",
        cta: 'Open Pass',
        tone: 'Encouraging',
      },
    ],
  },
  {
    id: 'NT-008',
    name: 'Season ending - rank reset',
    category: NotifCategory.PROGRESSION,
    channel: 'Push + Inbox',
    push: true,
    inbox: true,
    local: false,
    inApp: false,
    priority: 'P0',
    deeplink: 'rank',
    trigger: 'Scheduler: season T-7d and T-24h',
    source: 'Backend scheduler',
    variables: ['days_left'],
    daily: false,
    expiring: true,
    capExempt: false,
    variants: [
      {
        variant: 'A',
        label: null,
        title: 'Season ends in {days_left} days',
        body: 'Ranks soft-reset at season end. Climb as high as you can before it does.',
        cta: 'Race Now',
        tone: 'Seasonal gravitas',
      },
    ],
  },
  {
    id: 'NT-010',
    name: 'Thursday Drop live',
    category: NotifCategory.LIVEOPS,
    channel: 'Push',
    push: true,
    inbox: false,
    local: false,
    inApp: false,
    priority: 'P0',
    deeplink: 'store/drop/{id}',
    trigger: 'Scheduler: drop golive (quiet-hours safe per geo)',
    source: 'Backend scheduler',
    variables: ['drop_name', 'rc_item_count', 'car_name'],
    daily: false,
    expiring: false,
    capExempt: false,
    variants: [
      {
        variant: 'A',
        label: null,
        title: '{drop_name} is live',
        body: "Tonight's drop just landed in the Showroom.",
        cta: 'See the Drop',
        tone: 'Event energy, no urgency words',
      },
      {
        variant: 'B',
        label: null,
        title: 'Souk angle',
        body: '{drop_name} is in. {rc_item_count} items cost Royal Coins only.',
        cta: 'Browse Souk',
        tone: 'Inclusive (F2P-friendly)',
      },
      // BF80 · Store Design #9 / #13: C and D are sent only in an earlier-car
      // week, in place of A for everyone (not A/B arms; EX-034 gives no variant).
      {
        variant: 'C',
        label: null,
        title: '{car_name} is Car of the week',
        body: 'See it in the Showroom tonight.',
        cta: 'See the Car',
        tone: 'Event energy, no urgency words',
      },
      {
        variant: 'D',
        label: null,
        title: '{car_name} is back',
        body: "Tonight's Re-Drop is in the Showroom.",
        cta: 'See the Car',
        tone: 'Event energy, no urgency words',
      },
    ],
  },
  {
    id: 'NT-011',
    name: 'Car going to rest',
    category: NotifCategory.LIVEOPS,
    channel: 'Push',
    push: true,
    inbox: false,
    local: false,
    inApp: false,
    priority: 'P1',
    deeplink: 'store/showroom/{car}',
    trigger: 'State: item_view>=2 or test_drive on car AND rotation T-48h',
    source: 'Backend (BQ segment)',
    variables: ['car_name'],
    daily: false,
    expiring: true,
    capExempt: false,
    variants: [
      // BF29: Notifications › Copy (GDD 2026-11-26, Maulik §77.7).
      {
        variant: 'A',
        label: null,
        title: 'Last call',
        body: '{car_name} rests in the Archive in 48 h.',
        cta: 'View',
        tone: 'Neutral',
      },
    ],
  },
  {
    id: 'NT-012',
    name: 'Wishlist item available/affordable',
    category: NotifCategory.ECONOMY,
    channel: 'Push',
    push: true,
    inbox: false,
    local: false,
    inApp: false,
    priority: 'P0',
    deeplink: 'store/item/{id}',
    trigger: 'State: wishlist_add item AND (restocked OR balance >= price)',
    source: 'Backend event+scheduler',
    variables: ['item_name', 'rc_balance', 'price'],
    daily: false,
    expiring: false,
    capExempt: false,
    variants: [
      {
        variant: 'A',
        label: null,
        title: 'Your wishlist item is in reach',
        body: '{item_name} is available - you have {rc_balance} of {price} RC.',
        cta: 'View Item',
        tone: 'Helpful, no countdown theatrics',
      },
    ],
  },
  {
    id: 'NT-013',
    name: 'Archive re-drop vote result',
    category: NotifCategory.LIVEOPS,
    channel: 'Inbox + Push',
    push: true,
    inbox: true,
    local: false,
    inApp: false,
    priority: 'P2',
    deeplink: 'store/drop/{id}',
    trigger: 'Event: redrop selection final',
    source: 'Backend event',
    variables: ['item_name'],
    daily: false,
    expiring: false,
    capExempt: false,
    variants: [
      {
        variant: 'A',
        label: null,
        title: 'Your vote won',
        body: '{item_name} is back in the Store this Thursday.',
        cta: 'View',
        tone: 'Celebratory',
      },
    ],
  },
  {
    id: 'NT-014',
    name: 'Test drive available on promoted car',
    category: NotifCategory.MONETIZATION,
    channel: 'In-App',
    push: false,
    inbox: false,
    local: false,
    inApp: true,
    priority: 'P1',
    deeplink: 'store/test_drive/{car}',
    trigger: 'State: showroom view of pedestal car, no test_drive yet',
    source: 'Client in-app',
    variables: ['car_name'],
    daily: false,
    expiring: false,
    capExempt: false,
    variants: [
      {
        variant: 'A',
        label: 'In-App',
        title: 'Test drive the {car_name}',
        body: 'Free 10-minute test drive. Split it over as many drives as you like.',
        cta: 'Test Drive',
        tone: 'Inviting',
      },
    ],
  },
  {
    id: 'NT-015',
    name: 'Rental expiring - keep your build',
    category: NotifCategory.MONETIZATION,
    channel: 'Push + Inbox',
    push: true,
    inbox: true,
    local: false,
    inApp: false,
    priority: 'P0',
    deeplink: 'garage/rental/{car}',
    trigger: 'State: rental T-24h (7d) / T-6h (1-3d)',
    source: 'Backend scheduler',
    variables: ['car_name', 'hours_left'],
    daily: false,
    expiring: true,
    capExempt: false,
    variants: [
      {
        variant: 'A',
        label: null,
        title: 'Keep your build',
        body: '{car_name} rental ends in {hours_left}h. Buy now and every mod you made stays.',
        cta: 'Make It Yours',
        tone: 'Honest value ("keeps customization" is a real GDD rule)',
      },
    ],
  },
  {
    id: 'NT-016',
    name: '3rd rental honesty nudge',
    category: NotifCategory.MONETIZATION,
    channel: 'In-App',
    push: false,
    inbox: false,
    local: false,
    inApp: true,
    priority: 'P1',
    deeplink: 'store/item/{car}',
    trigger: 'Event: rental_event rental_n=3 same car',
    source: 'Client in-app',
    variables: ['car_name', 'rental_n', 'rg_spent', 'price'],
    daily: false,
    expiring: false,
    capExempt: false,
    variants: [
      {
        variant: 'A',
        label: 'In-App',
        title: "You've rented the {car_name} {rental_n}×",
        body: 'That is {rg_spent} RG so far. Buying for {price} RG keeps it forever.',
        cta: 'Make It Yours / Rent Again',
        tone: 'Honest math',
      },
    ],
  },
  {
    id: 'NT-017',
    name: 'Auction outbid',
    category: NotifCategory.SOCIAL,
    channel: 'Push',
    push: true,
    inbox: false,
    local: false,
    inApp: false,
    priority: 'P0',
    deeplink: 'auction/{id}',
    trigger: 'Event: auction outbid (server)',
    source: 'Backend event',
    variables: ['plate_number', 'current_bid'],
    daily: false,
    expiring: true,
    capExempt: false,
    variants: [
      {
        variant: 'A',
        label: null,
        title: 'Outbid on {plate_number}',
        body: 'Your bid was passed at {current_bid} RG.',
        cta: 'Rebid',
        tone: 'Crisp, real-time',
      },
    ],
  },
  {
    id: 'NT-018',
    name: 'Auction ending / won / refund',
    category: NotifCategory.SOCIAL,
    channel: 'Push + Inbox',
    push: true,
    inbox: true,
    local: false,
    inApp: false,
    priority: 'P0',
    deeplink: 'auction/{id}',
    trigger: 'Event/scheduler: auction states',
    source: 'Backend',
    variables: [
      'plate_number',
      'your_bid',
      'top_bid',
      'final_bid',
      'refund_rg',
    ],
    daily: false,
    expiring: true,
    capExempt: false,
    capExemptVariants: ['B', 'C'],
    variants: [
      {
        variant: 'A',
        label: 'Ending',
        title: '{plate_number} closes in 1 hour',
        body: 'Your bid: {your_bid} RG. Top bid: {top_bid} RG.',
        cta: 'View Auction',
        tone: 'Crisp, real-time',
      },
      {
        variant: 'B',
        label: 'Won',
        title: '{plate_number} is yours',
        body: 'You won with {final_bid} RG. It’s yours permanently.',
        cta: 'Open Garage',
        tone: 'Celebratory, factual',
      },
      {
        variant: 'C',
        label: 'Refund',
        title: 'Bid refunded',
        body: '{plate_number} closed at {final_bid} RG. Your {refund_rg} RG is back in your balance.',
        cta: 'View Inbox',
        tone: 'Service',
      },
    ],
  },
  {
    id: 'NT-019',
    name: 'VIP member car reveal',
    category: NotifCategory.MONETIZATION,
    channel: 'Push + Inbox',
    push: true,
    inbox: true,
    local: false,
    inApp: false,
    priority: 'P0',
    deeplink: 'garage/car/{id}',
    trigger: 'Event: member car grant / reveal date',
    source: 'Backend',
    variables: ['car_name', 'kit_count'],
    daily: false,
    expiring: false,
    capExempt: false,
    variants: [
      {
        variant: 'A',
        label: null,
        title: 'Your member car has arrived',
        body: '{car_name} with its full {kit_count}-item kit is in your garage.',
        cta: 'Open Garage',
        tone: 'White-glove',
      },
    ],
  },
  {
    id: 'NT-020',
    name: 'VIP plate window open',
    category: NotifCategory.MONETIZATION,
    channel: 'Push',
    push: true,
    inbox: false,
    local: false,
    inApp: false,
    priority: 'P1',
    deeplink: 'store/plates',
    trigger: 'Scheduler: VIP window start',
    source: 'Backend scheduler',
    // BF15 (Notifications Copy, GDD 2026-11-25; Ashish §48 item 7).
    variables: ['plate_number'],
    daily: false,
    expiring: false,
    capExempt: false,
    variants: [
      {
        variant: 'A',
        label: null,
        title: 'Your VIP plate window is open',
        body: '{plate_number} opens to VIP members 2 h before everyone. Bid now.',
        cta: 'View auction',
        tone: 'Exclusive, urgent',
      },
    ],
  },
  {
    id: 'NT-021',
    name: 'Car Grab night (promoted stack)',
    category: NotifCategory.LIVEOPS,
    channel: 'Push',
    push: true,
    inbox: false,
    local: false,
    inApp: false,
    priority: 'P1',
    deeplink: 'drift_club',
    trigger: 'Scheduler: LiveOps campaign, evening local',
    source: 'Admin campaign',
    variables: ['car_name'],
    daily: false,
    expiring: false,
    capExempt: false,
    variants: [
      // BF29: Notifications › Copy (GDD 2026-11-26, Maulik §77.7).
      {
        variant: 'A',
        label: null,
        title: 'Car Grab night',
        body: "Tonight's Drift Club stack: {car_name}.",
        cta: 'Join',
        tone: 'Neutral',
      },
    ],
  },
  {
    id: 'NT-022',
    name: 'Earned Edition release',
    category: NotifCategory.LIVEOPS,
    channel: 'Push + Inbox',
    push: true,
    inbox: true,
    local: false,
    inApp: false,
    priority: 'P0',
    deeplink: 'store/earned/{id}',
    trigger: 'Scheduler: EE golive (1-2/season)',
    source: 'Backend scheduler',
    variables: ['ee_name', 'price_rc'],
    daily: false,
    expiring: false,
    capExempt: false,
    variants: [
      {
        variant: 'A',
        label: null,
        title: '{ee_name}: built, not bought',
        body: 'New Earned Edition. {price_rc} RC. No shortcut exists.',
        cta: 'View',
        tone: 'Prestige, brand line verbatim',
      },
    ],
  },
  {
    id: 'NT-023',
    name: 'Lapsed: what changed since you left',
    category: NotifCategory.LIVEOPS,
    channel: 'Push',
    push: true,
    inbox: false,
    local: false,
    inApp: false,
    priority: 'P0',
    deeplink: 'home',
    trigger: 'Scheduler: lapse day triggers, decaying',
    source: 'Backend scheduler (BQ)',
    variables: [
      'headline',
      'news_1',
      'news_2',
      'season_no',
      'weeks_left',
      'rank_name',
    ],
    daily: false,
    expiring: false,
    capExempt: false,
    variants: [
      {
        variant: 'A',
        label: null,
        title: 'Since you left: {headline}',
        body: '{news_1}. {news_2}. Your garage is where you parked it.',
        cta: 'Return to the Circuit',
        tone: 'Factual digest, zero guilt',
      },
      {
        variant: 'B',
        label: null,
        title: 'Rank frame',
        body: 'Season {season_no} ends in {weeks_left} weeks. {rank_name} is still yours to defend.',
        cta: 'Defend Your Rank',
        tone: 'Identity stakes',
      },
    ],
  },
  {
    id: 'NT-024',
    name: 'At-risk: your week in income',
    category: NotifCategory.LIVEOPS,
    channel: 'Push',
    push: true,
    inbox: false,
    local: false,
    inApp: false,
    priority: 'P1',
    deeplink: 'profile/statistics',
    trigger: 'State: 4d silent after >=2wk active',
    source: 'Backend scheduler (BQ)',
    variables: [],
    daily: false,
    expiring: false,
    capExempt: false,
    variants: [
      // BF29: Notifications › Copy (GDD 2026-11-26, Maulik §77.7).
      {
        variant: 'A',
        label: null,
        title: 'Your garage misses you',
        body: 'Your Weekly Income is waiting, Captain.',
        cta: 'Open',
        tone: 'Neutral',
      },
    ],
  },
  {
    id: 'NT-025',
    name: 'Friend/Crew invite received',
    category: NotifCategory.SOCIAL,
    channel: 'Push',
    push: true,
    inbox: false,
    local: false,
    inApp: false,
    priority: 'P1',
    deeplink: 'social/invites',
    trigger: 'Event: social invite (server)',
    source: 'Backend event',
    variables: ['name', 'crew_or_friends'],
    daily: false,
    expiring: false,
    capExempt: false,
    variants: [
      // BF29: Notifications › Copy (GDD 2026-11-26, Maulik §77.7).
      {
        variant: 'A',
        label: null,
        title: "You're invited",
        body: '{name} wants you in {crew_or_friends}.',
        cta: 'View',
        tone: 'Neutral',
      },
    ],
  },
  {
    id: 'NT-026',
    name: 'Crew activity digest',
    category: NotifCategory.SOCIAL,
    channel: 'Inbox',
    push: false,
    inbox: true,
    local: false,
    inApp: false,
    priority: 'P2',
    deeplink: 'crew',
    trigger: 'Scheduler: weekly, inbox only',
    source: 'Backend scheduler',
    variables: ['crew_name', 'dp', 'name'],
    daily: false,
    expiring: false,
    capExempt: false,
    variants: [
      // BF29: Notifications › Copy (GDD 2026-11-26, Maulik §77.7).
      {
        variant: 'A',
        label: null,
        title: 'Crew weekly',
        body: '{crew_name}: top drift {dp} by {name}.',
        cta: 'Open',
        tone: 'Neutral',
      },
    ],
  },
  {
    id: 'NT-027',
    name: 'Tournament registration/starting',
    category: NotifCategory.LIVEOPS,
    channel: 'Push + Inbox',
    push: true,
    inbox: true,
    local: false,
    inApp: false,
    priority: 'P1',
    deeplink: 'tournament/{id}',
    trigger: 'Event/scheduler: tournament states',
    source: 'Backend',
    variables: [
      'cup_name',
      'reg_close',
      'round_name',
      'rival_name',
      'round_close',
    ],
    daily: false,
    expiring: false,
    capExempt: false,
    variants: [
      {
        variant: 'A',
        label: 'Registration',
        title: '{cup_name}: registration open',
        body: 'Free entry. Register before {reg_close}. Each bracket round stays open 48 h.',
        cta: 'Register',
        tone: 'Event energy, free entry stated',
      },
      {
        variant: 'B',
        label: 'Round open',
        title: '{round_name} is open',
        body: 'Play your match vs {rival_name} any time before {round_close}.',
        cta: 'Join Match',
        tone: 'Clear, no urgency words',
      },
    ],
  },
  {
    id: 'NT-028',
    name: 'Grace week open (BP)',
    category: NotifCategory.MONETIZATION,
    channel: 'Push + Inbox',
    push: true,
    inbox: true,
    local: false,
    inApp: false,
    priority: 'P1',
    deeplink: 'battle_pass/grace',
    trigger: 'Scheduler: season BP end',
    source: 'Backend scheduler',
    variables: ['season_no'],
    daily: false,
    expiring: true,
    capExempt: false,
    variants: [
      {
        variant: 'A',
        label: null,
        title: 'Grace week is open',
        body: 'Season {season_no} pass stays purchasable for 7 days. Same prices, no new BPXP - catch-up only, as promised.',
        cta: 'Open Grace Shop',
        tone: 'Transparent',
      },
    ],
  },
  {
    id: 'NT-029',
    name: 'Support ticket update',
    category: NotifCategory.SYSTEM,
    channel: 'Push + Inbox',
    push: true,
    inbox: true,
    local: false,
    inApp: false,
    priority: 'P0',
    deeplink: 'support/ticket/{id}',
    trigger: 'Event: support reply',
    source: 'Backend event',
    variables: ['ticket_no', 'reply_preview'],
    daily: false,
    expiring: false,
    capExempt: true,
    variants: [
      {
        variant: 'A',
        label: null,
        title: 'Support replied',
        body: 'Ticket {ticket_no}: {reply_preview}',
        cta: 'View Reply',
        tone: 'Service',
      },
    ],
  },
  {
    id: 'NT-030',
    name: 'Purchase receipt / delivery',
    category: NotifCategory.SYSTEM,
    channel: 'Inbox',
    push: false,
    inbox: true,
    local: false,
    inApp: false,
    priority: 'P0',
    deeplink: 'inbox',
    trigger: 'Event: iap validated / grant',
    source: 'Backend event',
    variables: ['item_name', 'receipt_no', 'price'],
    daily: false,
    expiring: false,
    capExempt: true,
    variants: [
      {
        variant: 'A',
        label: null,
        title: 'Purchase delivered',
        body: '{item_name} is yours. Receipt {receipt_no}: {price}.',
        cta: 'View',
        tone: 'Service, factual',
      },
    ],
  },
  {
    id: 'NT-031',
    name: 'Treasury Statement',
    category: NotifCategory.ECONOMY,
    channel: 'Inbox',
    push: false,
    inbox: true,
    local: false,
    inApp: false,
    priority: 'P2',
    deeplink: 'inbox/treasury',
    trigger:
      'Scheduler: season boundary (if changed) / Event: emergency hotfix go-live',
    source: 'Backend scheduler',
    variables: ['from', 'to', 'reason'],
    daily: false,
    expiring: false,
    capExempt: false,
    variants: [
      {
        variant: 'A',
        label: null,
        title: 'Treasury Statement',
        body: 'Prosperity Index ×{from} → ×{to}. Reason: {reason}. Cup prizes are not affected.',
        cta: 'Read Statement',
        tone: 'Public, honest',
      },
    ],
  },
  {
    id: 'NT-032',
    name: 'Permission pre-prompt',
    category: NotifCategory.SYSTEM,
    channel: 'In-App',
    push: false,
    inbox: false,
    local: false,
    inApp: true,
    priority: 'P0',
    deeplink: '(system)',
    trigger: 'State: first daily_bonus_claim done',
    source: 'Client',
    variables: [],
    daily: false,
    expiring: false,
    capExempt: false,
    variants: [
      {
        variant: 'A',
        label: null,
        title: "Never miss what's yours",
        body: "We'll ping you for daily rewards you've earned, auction results and drop nights. No spam - you choose categories.",
        cta: 'Turn On / Not Now',
        tone: 'Respectful ask',
      },
    ],
  },
  {
    id: 'NT-033',
    name: 'Weekly payday',
    category: NotifCategory.ECONOMY,
    channel: 'Push',
    push: true,
    inbox: false,
    local: false,
    inApp: false,
    priority: 'P1',
    deeplink: 'wallet/weekly_income',
    trigger: 'Scheduler: Monday weekly reset (server clock, Asia/Riyadh)',
    source: 'Backend scheduler',
    variables: ['rc_week'],
    daily: false,
    expiring: false,
    capExempt: false,
    variants: [
      {
        variant: 'A',
        label: null,
        title: 'Payday, Captain',
        body: 'Last week you earned {rc_week} RC. Your Weekly Income statement is ready.',
        cta: 'See Weekly Income',
        tone: 'Tycoon, celebratory',
      },
    ],
  },
  {
    id: 'NT-034',
    name: 'Season results',
    category: NotifCategory.PROGRESSION,
    channel: 'Inbox',
    push: false,
    inbox: true,
    local: false,
    inApp: false,
    priority: 'P2',
    deeplink: 'inbox',
    trigger: 'Event: ranked season end',
    source: 'Backend scheduler',
    variables: ['season_no', 'rank_name', 'wins'],
    daily: false,
    expiring: false,
    capExempt: false,
    variants: [
      {
        variant: 'A',
        label: null,
        title: 'Season {season_no} results',
        body: 'You finished {rank_name} with {wins} wins.',
        cta: 'View Results',
        tone: 'Seasonal gravitas',
      },
    ],
  },
  {
    id: 'NT-035',
    name: 'Drop Day reminder',
    category: NotifCategory.SOCIAL,
    channel: 'Push',
    push: true,
    inbox: false,
    local: false,
    inApp: false,
    priority: 'P1',
    deeplink: 'plates/dropday',
    trigger: 'Event: Drop Day opens (scheduler)',
    source: 'Backend',
    variables: ['count'],
    daily: false,
    expiring: false,
    capExempt: false,
    variants: [
      {
        variant: 'A',
        label: null,
        title: 'Plate Drop Day is live',
        body: '{count} numbered plates are on sale for 72 h.',
        cta: 'View plates',
        tone: 'Crisp, real-time',
      },
    ],
  },
  {
    id: 'NT-036',
    name: 'Crown auction reminder',
    category: NotifCategory.SOCIAL,
    channel: 'Push',
    push: true,
    inbox: false,
    local: false,
    inApp: false,
    priority: 'P1',
    deeplink: 'auction/{id}',
    trigger: 'Event: auction opens (scheduler)',
    source: 'Backend',
    variables: ['plate_number', 'hours', 'start_rg'],
    daily: false,
    expiring: false,
    capExempt: false,
    variants: [
      {
        variant: 'A',
        label: null,
        title: '{plate_number} auction is open',
        body: 'Bidding is open for {hours} h. Starting bid {start_rg} RG.',
        cta: 'Bid now',
        tone: 'Crisp, real-time',
      },
    ],
  },
  // M21 (Notifications Catalog / Triggers / Copy, Ashish 2026-11-24): System
  // (non-mutable), Push + Inbox, P0, transactional (exempt from caps).
  {
    id: 'NT-037',
    name: 'Username changed by moderation',
    category: NotifCategory.SYSTEM,
    channel: 'Push + Inbox',
    push: true,
    inbox: true,
    local: false,
    inApp: false,
    priority: 'P0',
    deeplink: 'garage/rename',
    trigger: 'Event: Admin removes Username (ADM-18c)',
    source: 'Backend event',
    variables: ['new_name', 'category'],
    daily: false,
    expiring: false,
    capExempt: true,
    variants: [
      {
        variant: 'A',
        label: null,
        title: 'Your Username was changed',
        body: 'Moderation changed your Username to {new_name} (reason: {category}). You can pick a new one with a Rename Card.',
        cta: 'Rename',
        tone: 'Neutral, factual',
      },
    ],
  },
  {
    id: 'NT-038',
    name: 'Crew name changed by moderation',
    category: NotifCategory.SYSTEM,
    channel: 'Push + Inbox',
    push: true,
    inbox: true,
    local: false,
    inApp: false,
    priority: 'P0',
    deeplink: 'crew/settings',
    trigger:
      'Event: Admin removes Crew name (ADM-18c), to the crew Leader only',
    source: 'Backend event',
    variables: ['category', 'crew_name'],
    daily: false,
    expiring: false,
    capExempt: true,
    variants: [
      {
        variant: 'A',
        label: null,
        title: 'Your crew name was changed',
        body: 'Moderation removed your crew name (reason: {category}). Your crew is now {crew_name}. Rename it once for free in Crew › Settings.',
        cta: 'Rename crew',
        tone: 'Neutral, factual',
      },
    ],
  },
  // BF28 (Notifications Catalog / Triggers / Copy, GDD 2026-11-26): System,
  // Inbox only, P0, "Immediate - transactional, exempt from caps"; kept for
  // the life of the account (moves RG, Rules #19). The Inbox row is written
  // by M18b / BF12 (inbox type REFUND); the VIP variant by BF15.
  {
    id: 'NT-039',
    name: 'Purchase refunded',
    category: NotifCategory.SYSTEM,
    channel: 'Inbox',
    push: false,
    inbox: true,
    local: false,
    inApp: false,
    priority: 'P0',
    deeplink: 'store/rg',
    trigger: 'Event: store refund notice',
    source: 'Backend event',
    variables: ['store', 'pack_name', 'rg_amount', 'balance_rg'],
    daily: false,
    expiring: false,
    capExempt: true,
    variants: [
      {
        variant: 'A',
        label: null,
        title: 'Purchase refunded',
        body: '{store} refunded your {pack_name}. {rg_amount} RG has been removed from your balance.',
        cta: 'View balance',
        tone: 'Neutral, factual',
      },
      {
        variant: 'B',
        label: 'VIP refund',
        title: 'Purchase refunded',
        body: "{store} refunded your VIP membership. This term's VIP perks and member items have been removed.",
        cta: 'View VIP',
        tone: 'Neutral, factual',
      },
    ],
  },
  // BF73 (Notifications Catalog / Triggers / Copy, Anti-Cheat #12, Rank
  // Algorithm #29): System, Inbox only, "Immediate - transactional, exempt
  // from caps". Written by the late void (MatchReversalService).
  {
    id: 'NT-040',
    name: 'Match not counted',
    category: NotifCategory.SYSTEM,
    channel: 'Inbox',
    push: false,
    inbox: true,
    local: false,
    inApp: false,
    priority: 'P0',
    deeplink: 'inbox',
    trigger: 'Event: staff void of an already-paid match (Anti-Cheat #12)',
    source: 'Backend event',
    variables: [],
    daily: false,
    expiring: false,
    capExempt: true,
    variants: [
      {
        variant: 'A',
        label: null,
        title: 'Match not counted',
        body: 'A match was not counted due to a validation issue. Its results and match rewards were removed.',
        cta: 'OK',
        tone: 'Neutral, factual; never name the trigger',
      },
    ],
  },
  {
    id: 'NT-041',
    name: 'Match result corrected',
    category: NotifCategory.SYSTEM,
    channel: 'Inbox',
    push: false,
    inbox: true,
    local: false,
    inApp: false,
    priority: 'P1',
    deeplink: 'inbox',
    trigger: 'Event: late void corrects the opponent (Rank Algorithm #29)',
    source: 'Backend event',
    variables: [],
    daily: false,
    expiring: false,
    capExempt: true,
    variants: [
      {
        variant: 'A',
        label: null,
        title: 'Match result corrected',
        body: 'A past match was reviewed. Your result was corrected to a win and the missing rewards were added.',
        cta: 'OK',
        tone: 'Neutral, factual',
      },
    ],
  },
  // BF71 (Notifications Catalog / Triggers / Copy, GDD 2026-12-17): Inbox
  // only, written with the level item (Level Rewards #14); kept 90 days. By
  // hand from the drive GDD until the accepted `gdd_txt` has it.
  {
    id: 'NT-042',
    name: 'Level reward arrived',
    category: NotifCategory.PROGRESSION,
    channel: 'Inbox',
    push: false,
    inbox: true,
    local: false,
    inApp: false,
    priority: 'P1',
    deeplink: 'garage',
    trigger:
      'Event: level item ships; auto-grant to Captains already at that level (Level Rewards #14)',
    source: 'Backend event',
    variables: ['level', 'item_name'],
    daily: false,
    expiring: false,
    capExempt: false,
    variants: [
      {
        variant: 'A',
        label: null,
        title: 'Your Level {level} reward is here',
        body: '{item_name} is now in your Garage.',
        cta: 'Open Garage',
        tone: 'Warm, factual',
      },
    ],
  },
];

/** "Remind me" pushes (Number Plate Economy #34): one push when the drop / auction opens. */
export const PLATE_DROP_REMINDER_NT = 'NT-035';
export const CROWN_AUCTION_REMINDER_NT = 'NT-036';

/** M21 round 2 · moderation renames (ADM-18b): the Captain / the crew Leader. */
export const USERNAME_MODERATED_NT = 'NT-037';
export const CREW_NAME_MODERATED_NT = 'NT-038';

const BY_ID = new Map(NOTIF_CATALOG.map((item) => [item.id, item]));

export const NT_ID = /^NT-\d{3}$/;

export function findNt(id: string | null | undefined): NotifCatalogItem | null {
  return id ? (BY_ID.get(id) ?? null) : null;
}

export function ntVariant(
  item: NotifCatalogItem,
  variant: string | null | undefined,
): NotifCopyVariant | null {
  if (!variant) return item.variants[0] ?? null;
  return item.variants.find((v) => v.variant === variant) ?? null;
}

/** Transactional send: outside the caps, the collision slot, quiet hours and the Ramadan window (Rules #7). */
export function isCapExempt(
  id: string | null | undefined,
  variant?: string | null,
): boolean {
  const item = findNt(id);
  if (!item) return false;
  if (item.capExempt) return true;
  return !!variant && (item.capExemptVariants ?? []).includes(variant);
}

/**
 * Priority ladder (Rules #8): P0 transactional (0) > P0 economy/liveops (1)
 * > P1 (2) > P2 (3). Unknown types rank as P1.
 */
export function priorityBand(
  id: string | null | undefined,
  variant?: string | null,
): number {
  const item = findNt(id);
  if (!item) return 2;
  if (isCapExempt(id, variant)) return 0;
  if (item.priority === 'P0') return 1;
  return item.priority === 'P1' ? 2 : 3;
}

const VARIABLE = /\{([a-z_][a-z0-9_]*)\}/g;

/** Fills `{name}`; unknown names stay as written. */
export function fillVars(
  text: string,
  vars: Record<string, string | number | null | undefined>,
): string {
  return text.replace(VARIABLE, (match, name: string) => {
    const v = vars[name];
    return v === undefined || v === null || v === '' ? match : String(v);
  });
}

export function varsIn(text: string): string[] {
  return [...new Set([...text.matchAll(VARIABLE)].map((m) => m[1]))];
}
