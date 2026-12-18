import { CONFIG_REGISTRY } from './registry';
import {
  GOOGLE_PLAY_SUBSCRIPTIONS_URL,
  HELP_CENTRE_DEFAULTS,
  helpCentreSchema,
} from './help-centre.schema';
import { LEGAL_DEFAULTS, LEGAL_DOC_IDS, legalSchema } from './legal.schema';
import { TicketCategory } from '@/modules/support/types/support.types';

/** M13 `help_centre` and `legal` keys (Customer Support rules 3, 8; SET-15, SET-16). */
describe('help_centre config key', () => {
  it('is registered ADMIN-only and the defaults validate', () => {
    expect(CONFIG_REGISTRY.help_centre.schema).toBe(helpCentreSchema);
    expect(CONFIG_REGISTRY.help_centre.editors).toEqual([]);
    expect(helpCentreSchema.parse(HELP_CENTRE_DEFAULTS)).toEqual(
      HELP_CENTRE_DEFAULTS,
    );
  });

  it('has one topic per rule 3 category, in GDD order, and no Creator Program', () => {
    expect(HELP_CENTRE_DEFAULTS.topics.map((t) => t.category)).toEqual(
      Object.values(TicketCategory),
    );
    const titles = HELP_CENTRE_DEFAULTS.topics.flatMap((t) =>
      t.articles.map((a) => a.title.en.toLowerCase()),
    );
    expect(titles.some((t) => t.includes('creator'))).toBe(false);
  });

  it('only the Royal Gold article carries steps and store links (board text)', () => {
    const withSteps = HELP_CENTRE_DEFAULTS.topics.flatMap((t) =>
      t.articles.filter((a) => a.steps.length > 0 || a.store_links),
    );
    expect(withSteps.map((a) => a.id)).toEqual(['rg_not_arrived']);
    expect(withSteps[0].steps).toHaveLength(4);
  });

  it('BF53 TC-906: Purchases lists the four SET-16a board articles in board order', () => {
    const purchases = HELP_CENTRE_DEFAULTS.topics.find(
      (t) => t.category === TicketCategory.PURCHASES,
    );
    expect(purchases?.articles.map((a) => a.title.en)).toEqual([
      "My Royal Gold purchase didn't arrive",
      'Cancel Sultan\u2019s VIP Circle or a Vault',
      'A rental or plate lease ended',
      'Refunds from Google Play or the App Store',
    ]);
    // no article text is invented: only the Royal Gold article has steps
    expect(
      purchases?.articles.filter((a) => a.body !== null).map((a) => a.id),
    ).toEqual([]);
  });

  it.each([
    [
      'a category twice',
      {
        ...HELP_CENTRE_DEFAULTS,
        topics: [
          HELP_CENTRE_DEFAULTS.topics[0],
          HELP_CENTRE_DEFAULTS.topics[0],
        ],
      },
    ],
    [
      'an article id twice',
      {
        ...HELP_CENTRE_DEFAULTS,
        topics: [
          {
            ...HELP_CENTRE_DEFAULTS.topics[0],
            articles: [
              HELP_CENTRE_DEFAULTS.topics[0].articles[0],
              HELP_CENTRE_DEFAULTS.topics[0].articles[0],
            ],
          },
        ],
      },
    ],
    [
      'a store URL that is not a URL',
      {
        ...HELP_CENTRE_DEFAULTS,
        store_support_urls: { google_play: 'not a url', app_store: null },
      },
    ],
  ])('rejects %s', (_label, payload) => {
    expect(helpCentreSchema.safeParse(payload).success).toBe(false);
  });
});

/** BF85: the per-article link type and the store URLs (Customer Support Open Items 1). */
describe('help_centre link types (BF85)', () => {
  type Stored = {
    topics: { articles: Record<string, unknown>[] }[];
    [k: string]: unknown;
  };
  const stored = (): Stored =>
    JSON.parse(JSON.stringify(HELP_CENTRE_DEFAULTS)) as Stored;
  const article = (cfg: Stored, id: string) =>
    cfg.topics.flatMap((t) => t.articles).find((a) => a.id === id)!;
  const read = (cfg: unknown) => helpCentreSchema.parse(cfg);
  const kindOf = (cfg: ReturnType<typeof read>, id: string) =>
    cfg.topics.flatMap((t) => t.articles).find((a) => a.id === id)!;

  it('a value saved before BF85 still loads: store_links true is "Contact the store", false is none', () => {
    const old = stored();
    for (const a of old.topics.flatMap((t) => t.articles)) delete a.link_kind;
    delete old.store_subscription_urls;
    const cfg = read(old);
    expect(kindOf(cfg, 'rg_not_arrived').link_kind).toBe('store_support');
    expect(kindOf(cfg, 'rg_not_arrived').store_links).toBe(true);
    expect(kindOf(cfg, 'store_refunds').link_kind).toBe('none');
    expect(kindOf(cfg, 'store_refunds').store_links).toBe(false);
    // the support URLs are untouched; the missing subscription URLs read as the Play page
    expect(cfg.store_support_urls).toEqual(
      HELP_CENTRE_DEFAULTS.store_support_urls,
    );
    expect(cfg.store_subscription_urls).toEqual({
      google_play: GOOGLE_PLAY_SUBSCRIPTIONS_URL,
      app_store: null,
    });
  });

  it('a save from an admin that only knows store_links keeps the button', () => {
    const old = stored();
    const a = article(old, 'store_refunds');
    delete a.link_kind;
    a.store_links = true;
    expect(kindOf(read(old), 'store_refunds').link_kind).toBe('store_support');
  });

  it('link_kind wins over store_links, and store_links follows it (true only for store_support)', () => {
    const cfg = stored();
    const a = article(cfg, 'cancel_circle_vault');
    a.link_kind = 'manage_subscriptions';
    a.store_links = true; // a stale mirror
    const out = kindOf(read(cfg), 'cancel_circle_vault');
    expect(out.link_kind).toBe('manage_subscriptions');
    expect(out.store_links).toBe(false);
    expect(kindOf(read(cfg), 'rg_not_arrived').store_links).toBe(true);
  });

  it('the defaults keep Royal Gold as "Contact the store" and every other article without a link', () => {
    const withLink = HELP_CENTRE_DEFAULTS.topics.flatMap((t) =>
      t.articles.filter((a) => a.link_kind !== 'none'),
    );
    expect(withLink.map((a) => [a.id, a.link_kind])).toEqual([
      ['rg_not_arrived', 'store_support'],
    ]);
  });

  it('takes the Apple and Google URLs for both link types', () => {
    const cfg = stored();
    article(cfg, 'store_refunds').link_kind = 'store_support';
    article(cfg, 'cancel_circle_vault').link_kind = 'manage_subscriptions';
    cfg.store_support_urls = {
      google_play: 'https://support.google.com/googleplay',
      app_store: 'https://support.apple.com/billing',
    };
    cfg.store_subscription_urls = {
      google_play: GOOGLE_PLAY_SUBSCRIPTIONS_URL,
      app_store: 'https://apps.apple.com/account/subscriptions',
    };
    const out = read(cfg);
    expect(out.store_support_urls.app_store).toBe(
      'https://support.apple.com/billing',
    );
    expect(out.store_subscription_urls.app_store).toBe(
      'https://apps.apple.com/account/subscriptions',
    );
    expect(kindOf(out, 'store_refunds').link_kind).toBe('store_support');
    expect(kindOf(out, 'cancel_circle_vault').link_kind).toBe(
      'manage_subscriptions',
    );
  });

  it('an explicit null URL stays null (the link is hidden on that platform)', () => {
    const cfg = stored();
    cfg.store_subscription_urls = { google_play: null, app_store: null };
    expect(read(cfg).store_subscription_urls).toEqual({
      google_play: null,
      app_store: null,
    });
  });

  it.each([
    [
      'an unknown link type',
      (c: Stored) => (article(c, 'store_refunds').link_kind = 'chat'),
    ],
    [
      'a subscription URL that is not a URL',
      (c: Stored) =>
        (c.store_subscription_urls = { google_play: 'nope', app_store: null }),
    ],
    [
      'a subscription URL object with an extra key',
      (c: Stored) =>
        (c.store_subscription_urls = {
          google_play: null,
          app_store: null,
          x: 1,
        }),
    ],
  ])('rejects %s', (_label, edit) => {
    const cfg = stored();
    edit(cfg);
    expect(helpCentreSchema.safeParse(cfg).success).toBe(false);
  });
});

describe('legal config key', () => {
  it('is registered ADMIN-only with a reason, and the defaults validate', () => {
    expect(CONFIG_REGISTRY.legal.schema).toBe(legalSchema);
    expect(CONFIG_REGISTRY.legal.editors).toEqual([]);
    expect(CONFIG_REGISTRY.legal.reasonRequired).toBe(true);
    expect(legalSchema.parse(LEGAL_DEFAULTS)).toEqual(LEGAL_DEFAULTS);
  });

  it('lists the six SET-15a documents with no invented URLs, dates or texts', () => {
    expect(LEGAL_DEFAULTS.docs.map((d) => d.id)).toEqual([...LEGAL_DOC_IDS]);
    for (const d of LEGAL_DEFAULTS.docs) {
      expect(d.url).toBeNull();
      expect(d.updated_on).toBeNull();
      expect(d.sections.every((s) => s.body === null)).toBe(true);
    }
    expect(LEGAL_DEFAULTS.docs[0].sections).toHaveLength(8);
  });

  it('takes counsel URLs and dates once they exist', () => {
    const docs = LEGAL_DEFAULTS.docs.map((d) =>
      d.id === 'terms' || d.id === 'privacy'
        ? { ...d, url: `https://example.com/${d.id}`, updated_on: '2026-11-03' }
        : d,
    );
    expect(legalSchema.safeParse({ docs }).success).toBe(true);
  });

  it.each([
    [
      'a document twice',
      { docs: [LEGAL_DEFAULTS.docs[0], LEGAL_DEFAULTS.docs[0]] },
    ],
    [
      'a bad date',
      { docs: [{ ...LEGAL_DEFAULTS.docs[0], updated_on: '03/11/2026' }] },
    ],
    [
      'an unknown document',
      { docs: [{ ...LEGAL_DEFAULTS.docs[0], id: 'faq' }] },
    ],
  ])('rejects %s', (_label, payload) => {
    expect(legalSchema.safeParse(payload).success).toBe(false);
  });
});
