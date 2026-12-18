import { Injectable } from '@nestjs/common';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { RemoteConfigService } from '../config/config.service';
import { pickText } from '../config/keys/localized-text';
import type { LegalDocId } from '../config/keys/legal.schema';
import type { HelpLinkKind } from '../config/keys/help-centre.schema';
import { TicketCategory } from './types/support.types';

export type HelpArticleView = {
  id: string;
  title: string;
  /** null: the client shows its keyed placeholder. */
  body: string | null;
  steps: string[];
  /** BF85: which link the article shows (none / "Contact the store" / "Manage subscriptions"). */
  link_kind: HelpLinkKind;
  /** Mirror of `link_kind === 'store_support'` for game builds from before BF85. */
  store_links: boolean;
};

type StoreUrls = { google_play: string | null; app_store: string | null };

export type HelpCentreView = {
  version: number;
  topics: { category: TicketCategory; articles: HelpArticleView[] }[];
  /** Rule 8 support pages ("Contact the store"). */
  store_support_urls: StoreUrls;
  /** BF85 subscription pages ("Manage subscriptions"). */
  store_subscription_urls: StoreUrls;
};

export type LegalDocView = {
  id: LegalDocId;
  title: string;
  url: string | null;
  updated_on: string | null;
  sections: { title: string; body: string | null }[];
};

/**
 * SET-15 legal documents and SET-16 Help Centre content, from the `legal`
 * and `help_centre` config keys, in the Captain's language. Public: APP-12
 * and the sign-in screens show them before a session exists.
 */
@Injectable()
export class SupportContentService {
  constructor(private readonly config: RemoteConfigService) {}

  async help(lang: Language): Promise<{ data: HelpCentreView }> {
    const entry = await this.config.getActive('help_centre');
    const cfg = entry.payload;
    return {
      data: {
        version: entry.version,
        topics: cfg.topics.map((t) => ({
          category: t.category,
          articles: t.articles.map((a) => ({
            id: a.id,
            title: pickText(a.title, lang),
            body: pickText(a.body, lang),
            steps: a.steps.map((s) => pickText(s, lang)),
            link_kind: a.link_kind,
            store_links: a.store_links,
          })),
        })),
        store_support_urls: cfg.store_support_urls,
        store_subscription_urls: cfg.store_subscription_urls,
      },
    };
  }

  async legal(
    lang: Language,
  ): Promise<{ data: { version: number; docs: LegalDocView[] } }> {
    const entry = await this.config.getActive('legal');
    return {
      data: {
        version: entry.version,
        docs: entry.payload.docs.map((d) => ({
          id: d.id,
          title: pickText(d.title, lang),
          url: d.url,
          updated_on: d.updated_on,
          sections: d.sections.map((s) => ({
            title: pickText(s.title, lang),
            body: pickText(s.body, lang),
          })),
        })),
      },
    };
  }
}
