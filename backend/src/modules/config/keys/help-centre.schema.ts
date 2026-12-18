import * as z from 'zod';
import { TicketCategory } from '@/modules/support/types/support.types';
import { localizedText } from './localized-text';

const articleId = z.string().regex(/^[a-z0-9_]{1,40}$/);

/**
 * BF85 (Customer Support Open Items 1, Ashish 2026-12-18): the one link an
 * article may carry. `store_support` is the "Contact the store" button
 * (Refunds from the store; Apple or Google support by platform);
 * `manage_subscriptions` is the "Manage subscriptions" link (Vault / VIP
 * cancel; the store's subscription page). No article has both.
 */
export const HELP_LINK_KINDS = [
  'none',
  'store_support',
  'manage_subscriptions',
] as const;
export type HelpLinkKind = (typeof HELP_LINK_KINDS)[number];

const articleSchema = z
  .strictObject({
    id: articleId,
    title: localizedText(120),
    /** null until the article text exists; the client shows its keyed placeholder. */
    body: localizedText(4000).nullable(),
    /** Numbered steps (SET-16b); empty when the article is prose only. */
    steps: z.array(localizedText(300)).max(10),
    /**
     * Before BF85 the only switch: true = the store support button (rule 8).
     * Still accepted, and still sent to the game (true only for
     * `store_support`) so a game build from before BF85 keeps its button.
     */
    store_links: z.boolean().optional(),
    /** BF85 link type. Missing = taken from `store_links` (true = store_support). */
    link_kind: z.enum(HELP_LINK_KINDS).optional(),
  })
  .transform((a) => {
    const link_kind: HelpLinkKind =
      a.link_kind ?? (a.store_links ? 'store_support' : 'none');
    return { ...a, link_kind, store_links: link_kind === 'store_support' };
  });

const storeUrlPair = z.strictObject({
  google_play: z.url().max(300).nullable(),
  app_store: z.url().max(300).nullable(),
});

/** The Play page that lists a Captain's subscriptions (the Store's Manage button builds the same page with the SKU). */
export const GOOGLE_PLAY_SUBSCRIPTIONS_URL =
  'https://play.google.com/store/account/subscriptions';

const topicSchema = z.strictObject({
  category: z.enum(TicketCategory),
  articles: z.array(articleSchema).max(30),
});

/**
 * `help_centre` key: the SET-16a/b Help Centre (Customer Support rules 3, 4,
 * 8). One topic per ticket category, in GDD order. Article titles are the UI
 * 2 board's; bodies are null until Ashish supplies the texts. ADMIN only.
 */
export const helpCentreSchema = z
  .strictObject({
    topics: z
      .array(topicSchema)
      .min(1)
      .max(Object.values(TicketCategory).length),
    /** Rule 8 store support pages; null = the button is hidden. */
    store_support_urls: storeUrlPair,
    /**
     * BF85 store subscription pages for `manage_subscriptions`; null = the
     * link is hidden on that platform. A payload saved before BF85 has none:
     * it reads as the Play page and no Apple page.
     */
    store_subscription_urls: storeUrlPair.default({
      google_play: GOOGLE_PLAY_SUBSCRIPTIONS_URL,
      app_store: null,
    }),
  })
  .superRefine((cfg, ctx) => {
    const cats = cfg.topics.map((t) => t.category);
    if (new Set(cats).size !== cats.length) {
      ctx.addIssue({ code: 'custom', message: 'one topic per category' });
    }
    const ids = cfg.topics.flatMap((t) => t.articles.map((a) => a.id));
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({ code: 'custom', message: 'article ids must be unique' });
    }
  });

export type HelpCentreConfig = z.infer<typeof helpCentreSchema>;

const en = (text: string) => ({ en: text, ar: null });
const title = (id: string, text: string) => ({
  id,
  title: en(text),
  body: null,
  steps: [],
  store_links: false,
  link_kind: 'none' as const,
});

export const HELP_CENTRE_DEFAULTS: HelpCentreConfig = {
  topics: [
    {
      category: TicketCategory.ACCOUNT,
      articles: [
        title('link_google_apple', 'Link Google and Apple'),
        title('change_username', 'Change your Username'),
        title('guest_new_phone', 'Guest progress after changing phone'),
        title('delete_account', 'Delete your account'),
      ],
    },
    {
      category: TicketCategory.PURCHASES,
      articles: [
        {
          id: 'rg_not_arrived',
          title: en("My Royal Gold purchase didn't arrive"),
          body: null,
          steps: [
            en('Check you are signed in with the account you paid with.'),
            en('Open your Inbox. A receipt means the Royal Gold was added.'),
            en('No receipt after a few minutes? Send us a ticket.'),
            en('Billing dispute: contact the store you paid in.'),
          ],
          store_links: true,
          link_kind: 'store_support',
        },
        title('cancel_circle_vault', 'Cancel Sultan’s VIP Circle or a Vault'),
        title('rental_lease_ended', 'A rental or plate lease ended'),
        title('store_refunds', 'Refunds from Google Play or the App Store'),
      ],
    },
    {
      category: TicketCategory.GAMEPLAY,
      articles: [
        title('drift_duel_scoring', 'How Drift Duel scoring works'),
        title('elimination_cuts', 'Elimination cuts'),
        title('drift_club_challenges', 'Drift Club challenges'),
        title('custom_rooms', 'Custom Rooms'),
      ],
    },
    {
      category: TicketCategory.PROGRESSION,
      articles: [
        title('rank_rxp', 'Rank and RXP'),
        title('level_lxp', 'Level and LXP'),
        title('battle_pass_bpxp', 'Battle Pass and BPXP'),
        title('mission_reset', 'When missions reset'),
      ],
    },
    {
      category: TicketCategory.BANS_REPORTS,
      articles: [
        title('report_captain', 'Report a Captain'),
        title('appeal_suspension', 'Appeal a suspension'),
        title('unblock_captain', 'Unblock a Captain'),
      ],
    },
    {
      category: TicketCategory.TECHNICAL,
      articles: [
        title('lag_disconnects', 'Lag or disconnects'),
        title('update_game', 'Update the game'),
        title('graphics_quality', 'Change graphics quality'),
      ],
    },
  ],
  store_support_urls: {
    google_play: 'https://support.google.com/googleplay',
    app_store: null,
  },
  store_subscription_urls: {
    google_play: GOOGLE_PLAY_SUBSCRIPTIONS_URL,
    app_store: null,
  },
};
