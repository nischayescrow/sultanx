export type SegmentDefinition = {
  id: string;
  name: string;
  rule: string;
  source: string;
  refresh: string;
  example: string;
  /** Count can be computed from the player record already in this database. */
  available: boolean;
};

export const NOTIFICATION_SEGMENTS: SegmentDefinition[] = [
  {
    id: 'SG-01',
    name: 'New players',
    rule: 'Account created within the last 3 days',
    source: 'Player record',
    refresh: 'On open',
    example: 'NT-001/002 only; permission flow',
    available: true,
  },
  {
    id: 'SG-02',
    name: 'Engaged core',
    rule: 'At least 4 active days in the last 7, and 10 to 24 lifetime matches',
    source: 'User property + audience',
    refresh: 'Daily',
    example: 'Drop, battle pass, and contract pushes',
    available: false,
  },
  {
    id: 'SG-03',
    name: 'Weekly Ranked Drifters',
    rule: 'At least 5 ranked matches finished this ISO week',
    source: 'Warehouse query',
    refresh: 'Daily',
    example: 'Season and rank messaging',
    available: false,
  },
  {
    id: 'SG-04',
    name: 'At-risk',
    rule: 'No session for 4 to 6 days, and at least 14 active days lifetime',
    source: 'Warehouse query',
    refresh: 'Daily',
    example: 'NT-024',
    available: false,
  },
  {
    id: 'SG-05',
    name: 'Lapsed 7/14/30',
    rule: 'Last account activity was 7, 14, or 30 days ago',
    source: 'Player record',
    refresh: 'On open',
    example: 'NT-023 ladder',
    available: true,
  },
  {
    id: 'SG-06',
    name: 'Vault subscribers',
    rule: 'Subscription status is falcon, royal, or both',
    source: 'Subscriptions',
    refresh: 'Real-time',
    example: 'NT-004/005',
    available: false,
  },
  {
    id: 'SG-07',
    name: "Sultan's Circle",
    rule: 'Subscription status contains circle',
    source: 'Subscriptions',
    refresh: 'Real-time',
    example: 'NT-019/020',
    available: false,
  },
  {
    id: 'SG-08',
    name: 'Claim-streak broken',
    rule: 'Subscriber missed the vault claim for 2 consecutive days',
    source: 'Warehouse query',
    refresh: 'Daily',
    example: 'Renewal-risk save',
    available: false,
  },
  {
    id: 'SG-09',
    name: 'BP premium unfinished',
    rule: 'Battle pass premium is owned and the tier is under 50',
    source: 'Battle pass',
    refresh: 'Daily',
    example: 'NT-006/007/028',
    available: false,
  },
  {
    id: 'SG-10',
    name: 'Wishlist holders',
    rule: 'At least one active wishlist item',
    source: 'Wishlist',
    refresh: 'Daily',
    example: 'NT-012',
    available: false,
  },
  {
    id: 'SG-11',
    name: 'Auction participants',
    rule: 'Placed a bid in the current auction week',
    source: 'Auctions',
    refresh: 'Real-time',
    example: 'NT-017/018',
    available: false,
  },
  {
    id: 'SG-12',
    name: 'Renters (active)',
    rule: 'A rental started and has not converted or expired',
    source: 'Rentals',
    refresh: 'Real-time',
    example: 'NT-015/016',
    available: false,
  },
  {
    id: 'SG-13',
    name: 'Payer tiers',
    rule: 'Payer tier is minnow, dolphin, or whale',
    source: 'Warehouse query',
    refresh: 'Daily',
    example: 'Tone and cap tuning',
    available: false,
  },
  {
    id: 'SG-14',
    name: 'Ramadan-mode geos',
    rule: 'Country is in the fasting-observance set during Ramadan',
    source: 'Warehouse query',
    refresh: 'Seasonal',
    example: 'Post-iftar send window',
    available: false,
  },
  {
    id: 'SG-15',
    name: 'Minor-flagged accounts',
    rule: 'Age gate declared under 18',
    source: 'Age',
    refresh: 'Real-time',
    example: 'Excluded from monetization messages',
    available: false,
  },
  {
    id: 'SG-16',
    name: 'Notification-fatigued',
    rule: 'At most 1 open of the last 10 pushes, or a category opt-out in 30 days',
    source: 'Warehouse query',
    refresh: 'Daily',
    example: 'Throttle to transactional only',
    available: false,
  },
];

export const findSegment = (id: string) =>
  NOTIFICATION_SEGMENTS.find((segment) => segment.id === id) ?? null;

export type SegmentMatch = {
  createdSince?: Date;
  activityWindows?: { start: Date; end: Date }[];
};

/** Player query for a segment the admin database can count. */
export const segmentMatch = (id: string, now = Date.now()): SegmentMatch | null => {
  const segment = findSegment(id.trim().toUpperCase());
  if (!segment?.available) return null;
  const day = 24 * 60 * 60 * 1000;
  if (segment.id === 'SG-01') {
    return { createdSince: new Date(now - 3 * day) };
  }
  if (segment.id === 'SG-05') {
    return {
      activityWindows: [7, 14, 30].map((days) => ({
        start: new Date(now - (days + 1) * day),
        end: new Date(now - days * day),
      })),
    };
  }
  return null;
};
