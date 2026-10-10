export type CatalogCopy = {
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
  references?: Partial<Record<string, CatalogCopy>>;
};

/** Read-only NT-001..NT-032 catalog from the notification framework v1.0. */
export const NOTIFICATION_CATALOG: NotificationCatalogItem[] = [
  {
    id: 'NT-001',
    name: 'Daily Bonus unclaimed',
    category: 'Economy',
    channel: 'Local + Push',
    priority: 'P0',
    deepLink: 'home/daily_bonus',
    variables: ['day_index', 'rc_amount', 'streak_days'],
    daily: true,
    references: {
      A: {
        title: 'Your Daily Bonus is waiting',
        body: 'Day {day_index} pays {rc_amount} RC. Collect before midnight.',
        cta: 'Collect',
        tone: 'Warm, matter-of-fact',
      },
      B: {
        title: 'Streak protect',
        body: "{streak_days}-day streak. Today's {rc_amount} RC keeps it alive.",
        cta: 'Collect',
        tone: 'Light stakes',
      },
    },
  },
  {
    id: 'NT-002',
    name: 'Daily Contracts reset',
    category: 'Gameplay',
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
        tone: 'Professional',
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
    variables: [],
    capExempt: true,
  },
  {
    id: 'NT-006',
    name: 'BP XP weekly pacing',
    category: 'Progression',
    channel: 'In-App',
    priority: 'P1',
    deepLink: 'battle_pass',
    variables: [],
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
    name: 'Season ending - rank seal',
    category: 'Progression',
    channel: 'Push + Inbox',
    priority: 'P0',
    deepLink: 'rank',
    expiring: true,
    variables: ['days_left', 'rank_name'],
    references: {
      A: {
        title: 'Season ends in {days_left} days',
        body: 'Your {rank_name} badge seals at season end. Finish where you want to be remembered.',
        cta: 'Race Now',
        tone: 'Seasonal gravitas',
      },
    },
  },
  {
    id: 'NT-009',
    name: 'Sultan X decay warning',
    category: 'Progression',
    channel: 'Push',
    priority: 'P1',
    deepLink: 'rank',
    expiring: true,
    variables: [],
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
        tone: 'Event energy',
      },
      B: {
        title: '{drop_name} is in',
        body: '{drop_name} is in. {rc_item_count} items cost Royal Credits only.',
        cta: 'Browse Souk',
        tone: 'Inclusive',
      },
    },
  },
  {
    id: 'NT-011',
    name: 'Showroom rotation ending',
    category: 'LiveOps',
    channel: 'Push',
    priority: 'P1',
    deepLink: 'store/showroom/{car}',
    expiring: true,
    variables: [],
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
        tone: 'Helpful',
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
    variables: [],
  },
  {
    id: 'NT-015',
    name: 'Rental expiring - keep your build',
    category: 'Monetization',
    channel: 'Push + Inbox',
    priority: 'P0',
    deepLink: 'garage/rental/{car}',
    expiring: true,
    variables: ['car_name', 'hours_left'],
    references: {
      A: {
        title: 'Keep your build',
        body: '{car_name} rental ends in {hours_left}h. Buy now and every mod you made stays.',
        cta: 'Make It Yours',
        tone: 'Honest value',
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
    variables: [],
  },
  {
    id: 'NT-017',
    name: 'Auction outbid',
    category: 'Social/Status',
    channel: 'Push',
    priority: 'P0',
    deepLink: 'auction/{id}',
    expiring: true,
    variables: ['plate_number', 'current_bid'],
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
    capExempt: true,
    category: 'Social/Status',
    channel: 'Push + Inbox',
    priority: 'P0',
    deepLink: 'auction/{id}',
    expiring: true,
    variables: [],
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
    name: 'Car Grab night',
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
        tone: 'Prestige',
      },
    },
  },
  {
    id: 'NT-023',
    name: 'Lapsed: what changed since you left',
    category: 'Re-engagement',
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
        tone: 'Factual digest',
      },
      B: {
        title: 'Season {season_no}',
        body: 'Season {season_no} is {weeks_left} weeks from sealing badges. {rank_name} is still yours to defend.',
        cta: 'Defend Your Rank',
        tone: 'Identity stakes',
      },
    },
  },
  {
    id: 'NT-024',
    name: 'At-risk: your week in income',
    category: 'Re-engagement',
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
    variables: [],
  },
  {
    id: 'NT-028',
    name: 'Grace week open',
    category: 'Monetization',
    channel: 'Push + Inbox',
    priority: 'P1',
    deepLink: 'battle_pass/grace',
    expiring: true,
    variables: ['season_no'],
    references: {
      A: {
        title: 'Grace week is open',
        body: 'Season {season_no} pass stays purchasable for 7 days. Same prices, no XP - catch-up only, as promised.',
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
    variables: [],
    capExempt: true,
  },
  {
    id: 'NT-030',
    name: 'Purchase receipt / delivery',
    capExempt: true,
    category: 'System',
    channel: 'Inbox',
    priority: 'P0',
    deepLink: 'inbox',
    variables: [],
  },
  {
    id: 'NT-031',
    name: 'Treasury Statement',
    category: 'Economy',
    channel: 'Inbox',
    priority: 'P2',
    deepLink: 'inbox/treasury',
    variables: [],
  },
  {
    id: 'NT-032',
    name: 'Permission pre-prompt',
    category: 'System',
    channel: 'In-App',
    priority: 'P0',
    deepLink: '',
    variables: [],
    references: {
      A: {
        title: "Never miss what's yours",
        body: "We'll ping you for daily rewards you've earned, auction results and drop nights. No spam - you choose categories.",
        cta: 'Turn On',
        tone: 'Respectful ask',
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
