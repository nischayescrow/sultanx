import { AssetType } from '@/modules/assetData/schemas/assetData.schema';
import { sinkOf } from '@/modules/store/purchase/store-purchase.service';
import type { ServerAnalyticsEvent } from '../types/analytics-event.types';
import {
  SUBSCRIPTION_KINDS,
  subStatusOf,
  type SubscriptionKind,
} from '@/modules/config/keys/subscriptions.schema';
import {
  ANALYTICS_ITEM_CATEGORIES,
  EV007_STATES,
  EV004_SOURCES,
  EV005_SINKS,
  GA4_EVENT_SPECS,
  GA4_MAX_STRING,
  IAP_PILLARS,
  itemCategorySlug,
  normalizeSubStatus,
  SUB_STATUSES,
  toGa4Event,
  type Ga4MapIssue,
} from './ga4-mappers';

const U = '65a1b2c3d4e5f60718293a4b';

/** One sample per server event, as the emitting module sends it. */
const SAMPLES: Record<ServerAnalyticsEvent['name'], ServerAnalyticsEvent> = {
  social_event: {
    name: 'social_event',
    userId: U,
    params: {
      action: 'crew_kick',
      crew_id: '6b100028898109c4b8d13866',
      source: 'admin',
    },
  },
  subscription_state: {
    name: 'subscription_state',
    userId: U,
    params: { sku: 'royal_vault', state: 'renew', cycle_n: 2, co_hold: true },
  },
  vault_claim: {
    name: 'vault_claim',
    userId: U,
    params: { sku: 'falcon_vault', rg: 75, streak_days: 3, banked: false },
  },
  iap_purchase: {
    name: 'iap_purchase',
    userId: U,
    params: {
      sku: 'rg_1999',
      pillar: 'rg_pack',
      usd: 19.99,
      rg_granted: 2200,
      is_first: true,
      store: 'google_play',
    },
  },
  currency_earn: {
    name: 'currency_earn',
    userId: U,
    params: {
      currency: 'rg',
      source: 'pack',
      amount: 2200,
      balance_after: 2350,
      mode: '',
      ref_id: 'GPA.123',
    },
  },
  currency_spend: {
    name: 'currency_spend',
    userId: U,
    params: {
      currency: 'RC',
      sink: 'plate_shop',
      item_id: 'plate:AE-12345',
      rarity: 'rare',
      amount: 7500,
      balance_after: 300,
      deal_id: '',
      instrument: '',
      discount_pct: 0,
    },
  },
  bp_event: {
    name: 'bp_event',
    userId: U,
    params: {
      action: 'catchup_buy',
      pass_id: 'S1',
      tier: 12,
      rg_spent: 275,
      pack: 'pack5_275',
    },
  },
  club_activity: {
    name: 'club_activity',
    userId: U,
    params: {
      action: 'challenge_win',
      challenge_id: 'CH-08',
      position: 1,
      rc: 30,
      room_type: 'matchmaking',
    },
  },
  daily_bonus_claim: {
    name: 'daily_bonus_claim',
    userId: U,
    params: { day_index: 3, reward_type: 'rc', rc: 300 },
  },
  rc_daily_alert: {
    name: 'rc_daily_alert',
    userId: U,
    params: {
      day_key: '2026-11-24',
      rc_today: 2100,
      threshold: 2000,
      source: 'race_income',
    },
  },
  achievement_unlock: {
    name: 'achievement_unlock',
    userId: U,
    params: { ach_id: 'ACH-004', tier: 2, title_id: 'faris_al_sahra' },
  },
  mission_event: {
    name: 'mission_event',
    userId: U,
    params: {
      action: 'completed',
      mission_id: 'MS-12',
      cadence: 'event',
      difficulty: null,
      rc: 70,
    },
  },
  level_up: {
    name: 'level_up',
    userId: U,
    params: { level: 4, lxp_total: 1800 },
  },
  match_end: {
    name: 'match_end',
    userId: U,
    params: {
      mode: 'elimination',
      room_type: 'matchmaking',
      result: 'pos_3',
      position: 3,
      drift_pts: 14000,
      longest_drift_s: 18,
      peak_speed_kmh: 182,
      rank_xp_delta: 12,
      rc_earned: 38,
      duration_s: 240,
      streak: 2,
      first_of_day: false,
    },
  },
  car_acquired: {
    name: 'car_acquired',
    userId: U,
    params: {
      car_model: 'falcon',
      car_theme: 'night',
      rarity: 'epic',
      source: 'buy',
      kit_items: 4,
      rc_price: 0,
      rg_price: 1200,
    },
  },
  drop_event: {
    name: 'drop_event',
    userId: U,
    params: { action: 'view', drop_id: 's1w3_night_falcon', items: 3 },
  },
  item_view: {
    name: 'item_view',
    userId: U,
    params: {
      item_id: 'RIM-004',
      category: 'rim',
      rarity: 'rare',
      price: 450,
      currency: 'RG',
      surface: 'souk',
      pedestal: false,
    },
  },
  wishlist_add: {
    name: 'wishlist_add',
    userId: U,
    params: { item_id: 'RIM-004', action: 'add', price: 450, eta_days: 3 },
  },
  test_drive: {
    name: 'test_drive',
    userId: U,
    params: {
      action: 'end',
      car_model: 'falcon',
      car_theme: 'night',
      duration_s: 600,
      completed: true,
    },
  },
  rental_event: {
    name: 'rental_event',
    userId: U,
    params: {
      action: 'convert',
      car_model: 'falcon',
      days: 3,
      rg: 180,
      rental_n: 2,
      kind: 'paid',
    },
  },
  redrop_vote: {
    name: 'redrop_vote',
    userId: U,
    params: { item_id: 'CAR-011', votes_total: 4 },
  },
  reminder_set: {
    name: 'reminder_set',
    userId: U,
    params: { target: 'auction', target_id: 'AUC-7', action: 'set' },
  },
  live_event: {
    name: 'live_event',
    userId: U,
    params: {
      action: 'set_buy',
      event_id: 'eid_2026',
      template: 'festival',
      bundle_id: 'B1',
      rg: 500,
    },
  },
  experiment_exposure: {
    name: 'experiment_exposure',
    userId: U,
    params: { exp_id: 'EX-036', variant: 'B', exposure_n: 1 },
  },
};

const EXPECTED: Record<ServerAnalyticsEvent['name'], Record<string, unknown>> =
  {
    // EV-025: action, crew_id, source (no target on crew actions)
    social_event: {
      action: 'crew_kick',
      crew_id: '6b100028898109c4b8d13866',
      source: 'admin',
    },
    // GDD examples: sku=royal_vault, state=renew, co_hold=true; sku=falcon_vault, rg=75
    subscription_state: {
      sku: 'royal_vault',
      state: 'renew',
      cycle_n: 2,
      co_hold: 1,
    },
    vault_claim: { sku: 'falcon_vault', rg: 75, streak_days: 3, banked: 0 },
    iap_purchase: {
      sku: 'rg_1999',
      pillar: 'rg_pack',
      usd: 19.99,
      rg_granted: 2200,
      is_first: 1,
      store: 'google_play',
    },
    // mode '' is left out (client convention).
    currency_earn: {
      currency: 'rg',
      source: 'pack',
      amount: 2200,
      balance_after: 2350,
      ref_id: 'GPA.123',
    },
    // RC → rc; empty deal fields left out.
    currency_spend: {
      currency: 'rc',
      sink: 'plate_shop',
      item_id: 'plate:AE-12345',
      rarity: 'rare',
      amount: 7500,
      balance_after: 300,
      discount_pct: 0,
    },
    bp_event: {
      action: 'catchup_buy',
      pass_id: 'S1',
      tier: 12,
      rg_spent: 275,
      pack: 'pack5_275',
    },
    club_activity: {
      action: 'challenge_win',
      challenge_id: 'CH-08',
      position: 1,
      rc: 30,
      room_type: 'matchmaking',
    },
    daily_bonus_claim: { day_index: 3, reward_type: 'rc', rc: 300 },
    rc_daily_alert: {
      day_key: '2026-11-24',
      rc_today: 2100,
      threshold: 2000,
      source: 'race_income',
    },
    achievement_unlock: {
      ach_id: 'ACH-004',
      tier: 2,
      title_id: 'faris_al_sahra',
    },
    // difficulty null (event missions) is left out.
    mission_event: {
      action: 'completed',
      mission_id: 'MS-12',
      cadence: 'event',
      rc: 70,
    },
    level_up: { level: 4, lxp_total: 1800 },
    match_end: {
      mode: 'elimination',
      room_type: 'matchmaking',
      result: 'pos_3',
      position: 3,
      drift_pts: 14000,
      longest_drift_s: 18,
      peak_speed_kmh: 182,
      rank_xp_delta: 12,
      rc_earned: 38,
      duration_s: 240,
      streak: 2,
      first_of_day: 0,
    },
    car_acquired: {
      car_model: 'falcon',
      car_theme: 'night',
      rarity: 'epic',
      source: 'buy',
      kit_items: 4,
      rc_price: 0,
      rg_price: 1200,
    },
    drop_event: { action: 'view', drop_id: 's1w3_night_falcon', items: 3 },
    item_view: {
      item_id: 'RIM-004',
      category: 'rims',
      rarity: 'rare',
      price: 450,
      currency: 'rg',
      surface: 'souk',
      pedestal: 0,
    },
    wishlist_add: {
      item_id: 'RIM-004',
      action: 'add',
      price: 450,
      eta_days: 3,
    },
    test_drive: {
      action: 'end',
      car_model: 'falcon',
      car_theme: 'night',
      duration_s: 600,
      completed: 1,
    },
    rental_event: {
      action: 'convert',
      car_model: 'falcon',
      days: 3,
      rg: 180,
      rental_n: 2,
      kind: 'paid',
    },
    redrop_vote: { item_id: 'CAR-011', votes_total: 4 },
    reminder_set: { target: 'auction', target_id: 'AUC-7', action: 'set' },
    live_event: {
      action: 'set_buy',
      event_id: 'eid_2026',
      template: 'festival',
      bundle_id: 'B1',
      rg: 500,
    },
    experiment_exposure: { exp_id: 'EX-036', variant: 'B', exposure_n: 1 },
  };

/** No PII may reach GA4: no account id, email, name or device id in params. */
function assertNoPii(params: Record<string, unknown>) {
  for (const [k, v] of Object.entries(params)) {
    expect(k).not.toMatch(/email|phone|name$|device_id|user_id|ip$/);
    expect(String(v)).not.toContain('@');
    expect(String(v)).not.toBe(U);
  }
}

describe('GA4 event mappers (M25, Analytics Events sheet)', () => {
  it('has a spec for every server event', () => {
    for (const name of Object.keys(SAMPLES)) {
      expect(GA4_EVENT_SPECS[name as keyof typeof SAMPLES]).toBeDefined();
    }
  });

  it.each(Object.keys(SAMPLES) as (keyof typeof SAMPLES)[])(
    '%s: params, types and enums as the GDD; no PII',
    (name) => {
      const issues: Ga4MapIssue[] = [];
      const out = toGa4Event(SAMPLES[name], issues);
      expect(out).toEqual({ name, params: EXPECTED[name] });
      expect(issues).toEqual([]);
      expect(name.length).toBeLessThanOrEqual(40);
      for (const [k, v] of Object.entries(out!.params)) {
        expect(k.length).toBeLessThanOrEqual(40);
        expect(['string', 'number']).toContain(typeof v);
      }
      assertNoPii(out!.params);
    },
  );

  it('EV-004: vault_instant / vault_claim carry the vault as sku (Maulik §64.1)', () => {
    for (const source of ['vault_instant', 'vault_claim'] as const) {
      const issues: Ga4MapIssue[] = [];
      const out = toGa4Event(
        {
          ...SAMPLES.currency_earn,
          params: {
            ...SAMPLES.currency_earn.params,
            currency: 'rg',
            source,
            sku: 'royal_vault',
          },
        } as ServerAnalyticsEvent,
        issues,
      );
      expect(out!.params).toMatchObject({ source, sku: 'royal_vault' });
      expect(issues).toEqual([]);
    }
  });

  it('EV-004: no referral source; an unknown source goes out as other', () => {
    expect(EV004_SOURCES).not.toContain('referral');
    const issues: Ga4MapIssue[] = [];
    const out = toGa4Event(
      {
        ...SAMPLES.currency_earn,
        params: { ...SAMPLES.currency_earn.params, source: 'referral' },
      } as ServerAnalyticsEvent,
      issues,
    );
    expect(out!.params.source).toBe('other');
    expect(issues).toEqual([
      {
        event: 'currency_earn',
        param: 'source',
        kind: 'enum_other',
        value: 'referral',
      },
    ]);
  });

  it('EV-005: plate_shop is a sink, the old plate_lease is not', () => {
    expect(EV005_SINKS).toContain('plate_shop');
    expect(EV005_SINKS).not.toContain('plate_lease');
    const out = toGa4Event({
      ...SAMPLES.currency_spend,
      params: { ...SAMPLES.currency_spend.params, sink: 'plate_lease' },
    } as ServerAnalyticsEvent);
    expect(out!.params.sink).toBe('other');
  });

  it('item categories drop emote / stamp / companion (GDD 2026-11-13)', () => {
    for (const cut of [
      AssetType.EMOTE,
      AssetType.POST_MATCH_STAMP,
      AssetType.COMPANION,
      AssetType.NAME_CARD,
      AssetType.CAR_MODEL,
      'nonsense',
    ]) {
      const out = toGa4Event({
        ...SAMPLES.item_view,
        params: { ...SAMPLES.item_view.params, category: cut },
      } as ServerAnalyticsEvent);
      expect(out!.params.category).toBe('other');
    }
  });

  it('EV-013 / EV-018 category = the GDD sub-category slug (5 · 17)', () => {
    expect(ANALYTICS_ITEM_CATEGORIES).toHaveLength(17);
    expect(itemCategorySlug(AssetType.RIM)).toBe('rims');
    expect(itemCategorySlug(AssetType.DECAL)).toBe('decals');
    expect(itemCategorySlug(AssetType.PLATE_DECORATION)).toBe(
      'number_plate_decoration',
    );
    expect(itemCategorySlug(AssetType.ENGINE_SOUND)).toBe('engine_sound_pack');
    expect(itemCategorySlug(AssetType.CAR_SKIN)).toBe('car');
    expect(itemCategorySlug(AssetType.STICKER)).toBe('sticker_animated');
    expect(itemCategorySlug('rims')).toBe('rims');
    expect(itemCategorySlug(undefined)).toBe('other');
  });

  it('Server #13: VIP pillar is `vip`; old circle values are aliases', () => {
    for (const old of ['sultans_circle', 'circle', 'SULTANS_CIRCLE']) {
      const out = toGa4Event({
        ...SAMPLES.iap_purchase,
        params: { ...SAMPLES.iap_purchase.params, pillar: old },
      } as unknown as ServerAnalyticsEvent);
      expect(out!.params.pillar).toBe('vip');
    }
    expect(normalizeSubStatus('circle')).toBe('vip');
    expect(normalizeSubStatus('circle+royal')).toBe('vip+royal');
    expect(normalizeSubStatus('sultans_circle')).toBe('vip');
    expect(normalizeSubStatus('royal')).toBe('royal');
    expect(normalizeSubStatus('gold')).toBeNull();
  });

  it('§63 EV-006: every subscription pillar goes out as itself', () => {
    for (const pillar of ['falcon_vault', 'royal_vault', 'vip'] as const) {
      const out = toGa4Event({
        ...SAMPLES.iap_purchase,
        params: { ...SAMPLES.iap_purchase.params, pillar },
      } as ServerAnalyticsEvent);
      expect(out!.params.pillar).toBe(pillar);
    }
  });

  it('§63 EV-007: the five GDD states; an unknown state is reported', () => {
    expect([...EV007_STATES]).toEqual([
      'start',
      'renew',
      'cancel',
      'lapse',
      'resub',
    ]);
    const issues: Ga4MapIssue[] = [];
    toGa4Event(
      {
        ...SAMPLES.subscription_state,
        params: { ...SAMPLES.subscription_state.params, state: 'grace' },
      } as unknown as ServerAnalyticsEvent,
      issues,
    );
    expect(issues.map((i) => i.kind)).toContain('enum_other');
  });

  it('§63 sub_status: every value M19 subStatusOf writes is a known value', () => {
    const subsets: SubscriptionKind[][] = [[]];
    for (const k of SUBSCRIPTION_KINDS)
      for (const s of [...subsets]) subsets.push([...s, k]);
    for (const kinds of subsets) {
      const v = subStatusOf(kinds);
      expect(normalizeSubStatus(v)).toBe(v);
    }
  });

  it('BF20 (GDD 2026-11-26): sub_status, EV-006 vip, EV-016 grant + kind daily / paid', () => {
    expect([...SUB_STATUSES].sort()).toEqual(
      [
        'none',
        'falcon',
        'royal',
        'both',
        'vip',
        'vip+falcon',
        'vip+royal',
        'vip+both',
      ].sort(),
    );
    expect(IAP_PILLARS).toContain('vip');
    for (const kind of ['daily', 'paid']) {
      const issues: Ga4MapIssue[] = [];
      const out = toGa4Event(
        {
          ...SAMPLES.rental_event,
          params: { ...SAMPLES.rental_event.params, action: 'grant', kind },
        } as ServerAnalyticsEvent,
        issues,
      );
      expect(out!.params).toMatchObject({ action: 'grant', kind });
      expect(issues).toEqual([]);
    }
    const issues: Ga4MapIssue[] = [];
    const out = toGa4Event(
      {
        ...SAMPLES.rental_event,
        params: { ...SAMPLES.rental_event.params, kind: 'rental' },
      } as ServerAnalyticsEvent,
      issues,
    );
    expect(out!.params.kind).toBe('other');
    expect(issues.map((i) => i.kind)).toEqual(['enum_other']);
  });

  it('drops params that are not in the spec (no PII by accident)', () => {
    const issues: Ga4MapIssue[] = [];
    const out = toGa4Event(
      {
        ...SAMPLES.level_up,
        params: {
          ...SAMPLES.level_up.params,
          email: 'a@b.co',
          username: 'Captain',
        },
      } as unknown as ServerAnalyticsEvent,
      issues,
    );
    expect(out!.params).toEqual(EXPECTED.level_up);
    expect(issues.map((i) => i.kind)).toEqual([
      'unknown_param',
      'unknown_param',
    ]);
  });

  it('an event without a spec keeps primitives but never PII keys or emails', () => {
    const issues: Ga4MapIssue[] = [];
    const out = toGa4Event(
      {
        // A future event with no spec yet (EV-007 got its spec in §63).
        name: 'future_event',
        userId: U,
        params: {
          sku: 'royal_vault',
          state: 'renew',
          cycle_n: 3,
          co_hold: true,
          email: 'x@y.com',
          display_name: 'Falcon',
          note: 'mail me at x@y.com',
          device_id: 'abc',
        },
      } as unknown as ServerAnalyticsEvent,
      issues,
    );
    expect(out!.params).toEqual({
      sku: 'royal_vault',
      state: 'renew',
      cycle_n: 3,
      co_hold: 1,
    });
    expect(issues.filter((i) => i.kind === 'pii').map((i) => i.param)).toEqual([
      'email',
      'display_name',
      'note',
      'device_id',
    ]);
  });

  it('cuts long strings to 100 chars and refuses bad names', () => {
    const out = toGa4Event({
      ...SAMPLES.redrop_vote,
      params: { item_id: 'x'.repeat(150), votes_total: 1 },
    } as ServerAnalyticsEvent);
    expect(String(out!.params.item_id)).toHaveLength(GA4_MAX_STRING);
    expect(
      toGa4Event({ ...SAMPLES.level_up, name: 'Bad-Name' } as never),
    ).toBeNull();
  });

  it('EV-005 sink of a store order: plates are plate_shop, every sink is in the enum', () => {
    expect(sinkOf(null, 'plate:DXB-7')).toBe('plate_shop');
    expect(sinkOf(null, 'plate_edition:drop-1:12')).toBe('plate_shop');
    expect(sinkOf(null, 'rental:CAR-013')).toBe('rental');
    expect(sinkOf(null, 'rename:card')).toBe('rename_card');
    expect(sinkOf(null, 'bp:premium')).toBe('bp_premium');
    expect(sinkOf(null, 'bp:catch_up')).toBe('bp_catchup');
    for (const sku of ['plate:a', 'rental:b', 'rename:c', 'bp:d', 'x']) {
      expect(EV005_SINKS).toContain(sinkOf(null, sku));
    }
  });
});
