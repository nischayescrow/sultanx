export type CatalogCopy = {
  /** GDD variant name when it is not a letter (e.g. "Won", "Refund"). */
  label?: string;
  title: string;
  body: string;
  cta: string;
  tone: string;
};

export type NotificationCatalogItem = {
  id: string;
  name: string;
  category: string;
  channel: string;
  priority: string;
  deepLink: string;
  variables: string[];
  /** Real expiry. Urgency wording is allowed only on these types. */
  expiring?: boolean;
  /** Same type can repeat after 20 hours. Other types wait 72 hours. */
  daily?: boolean;
  /** Transactional types do not count toward the daily or weekly cap. */
  capExempt?: boolean;
  /** Only these variants are transactional (e.g. NT-018 win and refund). */
  capExemptVariants?: string[];
  references?: Partial<Record<string, CatalogCopy>>;
};

/**
 * Read-only notification catalog from the GDD (Notifications › Catalog and
 * Copy sheets). Named GDD variants get the next free letter and keep the GDD
 * name as `label`. Regenerate from the GDD rather than editing by hand.
 */
export const NOTIFICATION_CATALOG: NotificationCatalogItem[] = [
  {
    id: 'NT-001',
    name: 'Daily Reward unclaimed',
    category: 'Economy',
    channel: 'Local + Push',
    priority: 'P0',
    deepLink: 'home/daily_bonus',
    variables: ['day_index', 'rc_amount', 'streak_days', 'reward_name'],
    daily: true,
    references: {
      A: {
        title: 'Your Daily Reward is waiting',
        body: 'Day {day_index} pays {rc_amount} RC. Collect before the daily reset.',
        cta: 'Collect',
        tone: 'Warm, matter-of-fact',
      },
      B: {
        title: 'Streak protect',
        body: "{streak_days}-day streak. Today's {rc_amount} RC keeps it alive.",
        cta: 'Collect',
        tone: 'Light stakes',
      },
      C: {
        label: 'Fallback',
        title: 'Your Daily Reward is waiting',
        body: "Today's reward: {reward_name}. Collect before the daily reset.",
        cta: 'Collect',
        tone: 'Warm, matter-of-fact',
      },
    },
  },
  {
    id: 'NT-002',
    name: 'Daily Contracts reset',
    category: 'Progression',
    channel: 'Local',
    priority: 'P1',
    deepLink: 'missions/daily',
    variables: [],
    daily: true,
  },
  {
    id: 'NT-003',
    name: 'Weekly Contracts expiring',
    category: 'Progression',
    channel: 'Push',
    priority: 'P0',
    deepLink: 'missions/weekly',
    variables: ['n_left', 'rc_total'],
    references: {
      A: {
        title: 'Contracts expire tomorrow',
        body: '{n_left} weekly contracts still open - worth {rc_total} RC.',
        cta: 'View Contracts',
        tone: 'Professional (tycoon tone)',
      },
    },
  },
  {
    id: 'NT-004',
    name: 'Vault daily claim reminder',
    category: 'Monetization',
    channel: 'Push',
    priority: 'P0',
    deepLink: 'house/vault',
    variables: ['rg_daily', 'sku_name', 'bank_days'],
    daily: true,
    references: {
      A: {
        title: 'Your vault is open',
        body: '{rg_daily} RG ready to claim today.',
        cta: 'Claim',
        tone: 'Service, zero pressure',
      },
      B: {
        title: 'Banked note',
        body: '{rg_daily} RG today. Unclaimed days bank for {bank_days} days.',
        cta: 'Claim',
        tone: 'Informative',
      },
    },
  },
  {
    id: 'NT-005',
    name: 'Sub renewal receipt / lapse notice',
    category: 'System',
    channel: 'Inbox + Push',
    priority: 'P0',
    deepLink: 'house/subscriptions',
    variables: ['sku_name', 'term', 'receipt_no', 'end_date', 'lapse_effect'],
    capExempt: true,
    references: {
      A: {
        label: 'Renewal',
        title: '{sku_name} renewed',
        body: 'Your {sku_name} renewed for {term}. Receipt {receipt_no} is in your Inbox.',
        cta: 'View Receipt',
        tone: 'Service, transparent',
      },
      B: {
        label: 'Lapse',
        title: '{sku_name} has ended',
        body: '{sku_name} ended on {end_date}. Everything you own stays yours. {lapse_effect}',
        cta: 'Manage',
        tone: 'Transparent, no guilt',
      },
    },
  },
  {
    id: 'NT-006',
    name: 'BPXP weekly pacing',
    category: 'Progression',
    channel: 'In-App',
    priority: 'P1',
    deepLink: 'battle_pass',
    variables: ['tier_now', 'tiers_per_week', 'target_tier'],
    references: {
      A: {
        label: 'In-App',
        title: 'Pass pace',
        body: "You're on Tier {tier_now}. About {tiers_per_week} tiers a week reaches Tier {target_tier} by season end.",
        cta: 'Open Pass',
        tone: 'Informative, no pressure',
      },
    },
  },
  {
    id: 'NT-007',
    name: 'BP milestone within reach',
    category: 'Progression',
    channel: 'Push',
    priority: 'P1',
    deepLink: 'battle_pass',
    variables: ['milestone_name', 'tiers_left', 'reward_name'],
    references: {
      A: {
        title: 'One push from the {milestone_name}',
        body: "You're {tiers_left} tier(s) from {reward_name}.",
        cta: 'Open Pass',
        tone: 'Encouraging',
      },
    },
  },
  {
    id: 'NT-008',
    name: 'Season ending - rank reset',
    category: 'Progression',
    channel: 'Push + Inbox',
    priority: 'P0',
    deepLink: 'rank',
    variables: ['days_left', 'rank_name'],
    expiring: true,
    references: {
      A: {
        title: 'Season ends in {days_left} days',
        body: 'Ranks soft-reset at season end. Climb as high as you can before it does.',
        cta: 'Race Now',
        tone: 'Seasonal gravitas',
      },
    },
  },
  {
    id: 'NT-010',
    name: 'Thursday Drop live',
    category: 'LiveOps',
    channel: 'Push',
    priority: 'P0',
    deepLink: 'store/drop/{id}',
    variables: ['drop_name', 'rc_item_count'],
    references: {
      A: {
        title: '{drop_name} is live',
        body: "Tonight's drop just landed in the Showroom.",
        cta: 'See the Drop',
        tone: 'Event energy, no urgency words',
      },
      B: {
        title: 'Souk angle',
        body: '{drop_name} is in. {rc_item_count} items cost Royal Coins only.',
        cta: 'Browse Souk',
        tone: 'Inclusive (F2P-friendly)',
      },
    },
  },
  {
    id: 'NT-011',
    name: 'Car going to rest',
    category: 'LiveOps',
    channel: 'Push',
    priority: 'P1',
    deepLink: 'store/showroom/{car}',
    variables: [],
    expiring: true,
  },
  {
    id: 'NT-012',
    name: 'Wishlist item available/affordable',
    category: 'Economy',
    channel: 'Push',
    priority: 'P0',
    deepLink: 'store/item/{id}',
    variables: ['item_name', 'rc_balance', 'price'],
    references: {
      A: {
        title: 'Your wishlist item is in reach',
        body: '{item_name} is available - you have {rc_balance} of {price} RC.',
        cta: 'View Item',
        tone: 'Helpful, no countdown theatrics',
      },
    },
  },
  {
    id: 'NT-013',
    name: 'Archive re-drop vote result',
    category: 'LiveOps',
    channel: 'Inbox + Push',
    priority: 'P2',
    deepLink: 'store/drop/{id}',
    variables: [],
  },
  {
    id: 'NT-014',
    name: 'Test drive available on promoted car',
    category: 'Monetization',
    channel: 'In-App',
    priority: 'P1',
    deepLink: 'store/test_drive/{car}',
    variables: ['car_name'],
    references: {
      A: {
        label: 'In-App',
        title: 'Test drive the {car_name}',
        body: 'Free 10-minute drive, once per car.',
        cta: 'Test Drive',
        tone: 'Inviting',
      },
    },
  },
  {
    id: 'NT-015',
    name: 'Rental expiring - keep your build',
    category: 'Monetization',
    channel: 'Push + Inbox',
    priority: 'P0',
    deepLink: 'garage/rental/{car}',
    variables: ['car_name', 'hours_left'],
    expiring: true,
    references: {
      A: {
        title: 'Keep your build',
        body: '{car_name} rental ends in {hours_left}h. Buy now and every mod you made stays.',
        cta: 'Make It Yours',
        tone: 'Honest value ("keeps customization" is a real GDD rule)',
      },
    },
  },
  {
    id: 'NT-016',
    name: '3rd rental honesty nudge',
    category: 'Monetization',
    channel: 'In-App',
    priority: 'P1',
    deepLink: 'store/item/{car}',
    variables: ['car_name', 'rental_n', 'rg_spent', 'price'],
    references: {
      A: {
        label: 'In-App',
        title: "You've rented the {car_name} {rental_n}×",
        body: 'That is {rg_spent} RG so far. Buying for {price} RG keeps it forever.',
        cta: 'Make It Yours / Rent Again',
        tone: 'Honest math',
      },
    },
  },
  {
    id: 'NT-017',
    name: 'Auction outbid',
    category: 'Social',
    channel: 'Push',
    priority: 'P0',
    deepLink: 'auction/{id}',
    variables: ['plate_number', 'current_bid'],
    expiring: true,
    references: {
      A: {
        title: 'Outbid on {plate_number}',
        body: 'Your bid was passed at {current_bid} RG.',
        cta: 'Rebid',
        tone: 'Crisp, real-time',
      },
    },
  },
  {
    id: 'NT-018',
    name: 'Auction ending / won / refund',
    category: 'Social',
    channel: 'Push + Inbox',
    priority: 'P0',
    deepLink: 'auction/{id}',
    variables: [
      'plate_number',
      'your_bid',
      'top_bid',
      'final_bid',
      'lease_end',
      'refund_rg',
    ],
    expiring: true,
    capExemptVariants: ['B', 'C'],
    references: {
      A: {
        label: 'Ending',
        title: '{plate_number} closes in 1 hour',
        body: 'Your bid: {your_bid} RG. Top bid: {top_bid} RG.',
        cta: 'View Auction',
        tone: 'Crisp, real-time',
      },
      B: {
        label: 'Won',
        title: '{plate_number} is yours',
        body: 'You won with {final_bid} RG. Lease ends {lease_end}.',
        cta: 'Open Garage',
        tone: 'Celebratory, factual',
      },
      C: {
        label: 'Refund',
        title: 'Bid refunded',
        body: '{plate_number} closed at {final_bid} RG. Your {refund_rg} RG is back in your balance.',
        cta: 'View Inbox',
        tone: 'Service',
      },
    },
  },
  {
    id: 'NT-019',
    name: 'Circle member car reveal',
    category: 'Monetization',
    channel: 'Push + Inbox',
    priority: 'P0',
    deepLink: 'garage/car/{id}',
    variables: ['car_name', 'kit_count'],
    references: {
      A: {
        title: 'Your member car has arrived',
        body: '{car_name} with its full {kit_count}-item kit is in your garage.',
        cta: 'Open Garage',
        tone: 'White-glove',
      },
    },
  },
  {
    id: 'NT-020',
    name: 'VIP plate window open',
    category: 'Monetization',
    channel: 'Push',
    priority: 'P1',
    deepLink: 'store/plates',
    variables: [],
  },
  {
    id: 'NT-021',
    name: 'Car Grab night (promoted stack)',
    category: 'LiveOps',
    channel: 'Push',
    priority: 'P1',
    deepLink: 'drift_club',
    variables: [],
  },
  {
    id: 'NT-022',
    name: 'Earned Edition release',
    category: 'LiveOps',
    channel: 'Push + Inbox',
    priority: 'P0',
    deepLink: 'store/earned/{id}',
    variables: ['ee_name', 'price_rc'],
    references: {
      A: {
        title: '{ee_name}: built, not bought',
        body: 'New Earned Edition. {price_rc} RC. No shortcut exists.',
        cta: 'View',
        tone: 'Prestige, brand line verbatim',
      },
    },
  },
  {
    id: 'NT-023',
    name: 'Lapsed: what changed since you left',
    category: 'LiveOps',
    channel: 'Push',
    priority: 'P0',
    deepLink: 'home',
    variables: [
      'headline',
      'news_1',
      'news_2',
      'season_no',
      'weeks_left',
      'rank_name',
    ],
    references: {
      A: {
        title: 'Since you left: {headline}',
        body: '{news_1}. {news_2}. Your garage is where you parked it.',
        cta: 'Return to the Circuit',
        tone: 'Factual digest, zero guilt',
      },
      B: {
        title: 'Rank frame',
        body: 'Season {season_no} ends in {weeks_left} weeks. {rank_name} is still yours to defend.',
        cta: 'Defend Your Rank',
        tone: 'Identity stakes',
      },
    },
  },
  {
    id: 'NT-024',
    name: 'At-risk: your week in income',
    category: 'LiveOps',
    channel: 'Push',
    priority: 'P1',
    deepLink: 'profile/statistics',
    variables: [],
  },
  {
    id: 'NT-025',
    name: 'Friend/Crew invite received',
    category: 'Social',
    channel: 'Push',
    priority: 'P1',
    deepLink: 'social/invites',
    variables: [],
  },
  {
    id: 'NT-026',
    name: 'Crew activity digest',
    category: 'Social',
    channel: 'Inbox',
    priority: 'P2',
    deepLink: 'crew',
    variables: [],
  },
  {
    id: 'NT-027',
    name: 'Tournament registration/starting',
    category: 'LiveOps',
    channel: 'Push + Inbox',
    priority: 'P1',
    deepLink: 'tournament/{id}',
    variables: [
      'cup_name',
      'reg_close',
      'round_name',
      'rival_name',
      'round_close',
    ],
    references: {
      A: {
        label: 'Registration',
        title: '{cup_name}: registration open',
        body: 'Free entry. Register before {reg_close}. Each bracket round stays open 48 h.',
        cta: 'Register',
        tone: 'Event energy, free entry stated',
      },
      B: {
        label: 'Round open',
        title: '{round_name} is open',
        body: 'Play your match vs {rival_name} any time before {round_close}.',
        cta: 'Join Match',
        tone: 'Clear, no urgency words',
      },
    },
  },
  {
    id: 'NT-028',
    name: 'Grace week open (BP)',
    category: 'Monetization',
    channel: 'Push + Inbox',
    priority: 'P1',
    deepLink: 'battle_pass/grace',
    variables: ['season_no'],
    expiring: true,
    references: {
      A: {
        title: 'Grace week is open',
        body: 'Season {season_no} pass stays purchasable for 7 days. Same prices, no new BPXP - catch-up only, as promised.',
        cta: 'Open Grace Shop',
        tone: 'Transparent',
      },
    },
  },
  {
    id: 'NT-029',
    name: 'Support ticket update',
    category: 'System',
    channel: 'Push + Inbox',
    priority: 'P0',
    deepLink: 'support/ticket/{id}',
    variables: ['ticket_no', 'reply_preview'],
    capExempt: true,
    references: {
      A: {
        title: 'Support replied',
        body: 'Ticket {ticket_no}: {reply_preview}',
        cta: 'View Reply',
        tone: 'Service',
      },
    },
  },
  {
    id: 'NT-030',
    name: 'Purchase receipt / delivery',
    category: 'System',
    channel: 'Inbox',
    priority: 'P0',
    deepLink: 'inbox',
    variables: ['item_name', 'receipt_no', 'price'],
    capExempt: true,
    references: {
      A: {
        title: 'Purchase delivered',
        body: '{item_name} is yours. Receipt {receipt_no}: {price}.',
        cta: 'View',
        tone: 'Service, factual',
      },
    },
  },
  {
    id: 'NT-031',
    name: 'Treasury Statement',
    category: 'Economy',
    channel: 'Inbox',
    priority: 'P2',
    deepLink: 'inbox/treasury',
    variables: ['from', 'to', 'reason'],
    references: {
      A: {
        title: 'Treasury Statement',
        body: 'Prosperity Index ×{from} → ×{to}. Reason: {reason}. Cup prizes are not affected.',
        cta: 'Read Statement',
        tone: 'Public, honest',
      },
    },
  },
  {
    id: 'NT-032',
    name: 'Permission pre-prompt',
    category: 'System',
    channel: 'In-App',
    priority: 'P0',
    deepLink: '(system)',
    variables: [],
    references: {
      A: {
        title: "Never miss what's yours",
        body: "We'll ping you for daily rewards you've earned, auction results and drop nights. No spam - you choose categories.",
        cta: 'Turn On / Not Now',
        tone: 'Respectful ask',
      },
    },
  },
  {
    id: 'NT-033',
    name: 'Weekly payday',
    category: 'Economy',
    channel: 'Push',
    priority: 'P1',
    deepLink: 'wallet/weekly_income',
    variables: ['rc_week'],
    references: {
      A: {
        title: 'Payday, Captain',
        body: 'Last week you earned {rc_week} RC. Your Weekly Income statement is ready.',
        cta: 'See Weekly Income',
        tone: 'Tycoon, celebratory',
      },
    },
  },
  {
    id: 'NT-034',
    name: 'Season results',
    category: 'Progression',
    channel: 'Inbox',
    priority: 'P2',
    deepLink: 'inbox',
    variables: ['season_no', 'rank_name', 'wins'],
    references: {
      A: {
        title: 'Season {season_no} results',
        body: 'You finished {rank_name} with {wins} wins. See the final standings in the Season Archive.',
        cta: 'View Results',
        tone: 'Seasonal gravitas',
      },
    },
  },
];

const catalogById = new Map(
  NOTIFICATION_CATALOG.map((item) => [item.id, item]),
);

export const findCatalogItem = (id: string) => catalogById.get(id) ?? null;

const VARIABLE = /\{([a-zA-Z_][a-zA-Z0-9_]*)\}/g;

export const unknownTemplateVariables = (
  text: string,
  allowed: string[],
): string[] => {
  const permitted = new Set(allowed);
  const unknown = new Set<string>();

  for (const match of text.matchAll(VARIABLE)) {
    if (!permitted.has(match[1])) unknown.add(match[1]);
  }

  return [...unknown];
};

/** Whether a send of `ntId` (and template variant) is transactional. */
export const isCapExempt = (ntId: string | null, variant?: string | null) => {
  const item = ntId ? findCatalogItem(ntId) : null;
  if (!item) return false;
  if (item.capExempt) return true;
  return !!variant && (item.capExemptVariants ?? []).includes(variant);
};
