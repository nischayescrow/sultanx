import { CONFIG_REGISTRY } from './registry';
import { HELP_CENTRE_DEFAULTS, helpCentreSchema } from './help-centre.schema';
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
