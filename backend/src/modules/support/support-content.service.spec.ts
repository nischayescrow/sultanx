import { SupportContentService } from './support-content.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import type { RemoteConfigService } from '../config/config.service';
import {
  GOOGLE_PLAY_SUBSCRIPTIONS_URL,
  HELP_CENTRE_DEFAULTS,
  helpCentreSchema,
} from '../config/keys/help-centre.schema';

/** BF85: the Help Centre view the game reads carries the link type and both URL pairs. */
describe('SupportContentService.help (BF85)', () => {
  const serve = (payload: unknown) =>
    new SupportContentService({
      getActive: () =>
        Promise.resolve({
          key: 'help_centre',
          version: 7,
          payload: helpCentreSchema.parse(payload),
        }),
    } as unknown as RemoteConfigService);

  type Stored = {
    topics: { articles: Record<string, unknown>[] }[];
    [k: string]: unknown;
  };
  const base = (): Stored =>
    JSON.parse(JSON.stringify(HELP_CENTRE_DEFAULTS)) as Stored;
  const articles = (cfg: Stored) => cfg.topics.flatMap((t) => t.articles);

  it('sends link_kind per article, the store_links mirror and the four URLs', async () => {
    const cfg = base();
    const byId = (id: string) => articles(cfg).find((a) => a.id === id)!;
    byId('store_refunds').link_kind = 'store_support';
    byId('cancel_circle_vault').link_kind = 'manage_subscriptions';
    cfg.store_support_urls = {
      google_play: 'https://support.google.com/googleplay',
      app_store: 'https://support.apple.com/billing',
    };
    cfg.store_subscription_urls = {
      google_play: GOOGLE_PLAY_SUBSCRIPTIONS_URL,
      app_store: 'https://apps.apple.com/account/subscriptions',
    };
    const { data } = await serve(cfg).help(Language.ENGLISH);
    const out = data.topics.flatMap((t) => t.articles);
    const row = (id: string) => out.find((a) => a.id === id)!;
    expect(data.version).toBe(7);
    expect(row('store_refunds')).toMatchObject({
      link_kind: 'store_support',
      store_links: true,
    });
    expect(row('cancel_circle_vault')).toMatchObject({
      link_kind: 'manage_subscriptions',
      store_links: false,
    });
    expect(row('link_google_apple')).toMatchObject({
      link_kind: 'none',
      store_links: false,
    });
    expect(data.store_support_urls).toEqual(cfg.store_support_urls);
    expect(data.store_subscription_urls).toEqual(cfg.store_subscription_urls);
  });

  it('a value saved before BF85 is served with Royal Gold as "Contact the store" and the Play subscription page', async () => {
    const old = base();
    for (const a of articles(old)) delete a.link_kind;
    delete old.store_subscription_urls;
    const { data } = await serve(old).help(Language.ENGLISH);
    const out = data.topics.flatMap((t) => t.articles);
    expect(out.find((a) => a.id === 'rg_not_arrived')).toMatchObject({
      link_kind: 'store_support',
      store_links: true,
    });
    expect(out.filter((a) => a.link_kind !== 'none')).toHaveLength(1);
    expect(data.store_subscription_urls).toEqual({
      google_play: GOOGLE_PLAY_SUBSCRIPTIONS_URL,
      app_store: null,
    });
  });
});
