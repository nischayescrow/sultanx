import * as z from 'zod';
import { localizedText } from './localized-text';

/** SET-15a: the legal documents, in board order. */
export const LEGAL_DOC_IDS = [
  'terms',
  'privacy',
  'eula',
  'community',
  'purchases',
  'open_source',
] as const;
export type LegalDocId = (typeof LEGAL_DOC_IDS)[number];

const sectionSchema = z.strictObject({
  title: localizedText(120),
  /** null until counsel's text exists; the client shows its keyed placeholder. */
  body: localizedText(20000).nullable(),
});

const docSchema = z.strictObject({
  id: z.enum(LEGAL_DOC_IDS),
  title: localizedText(80),
  /** Hosted copy (store listings, sign-up links); null until published. */
  url: z.url().max(300).nullable(),
  /** "Updated [DATE]" on SET-15b; YYYY-MM-DD or null. */
  updated_on: z.iso.date().nullable(),
  sections: z.array(sectionSchema).max(40),
});

/**
 * `legal` key: SET-15 documents, their URLs and reader sections (Legal,
 * Customer Support; Module_Plan M13 "ToS/Privacy URLs from config"). Texts,
 * URLs and dates come from counsel, so every field starts null. ADMIN only,
 * reason required.
 */
export const legalSchema = z
  .strictObject({ docs: z.array(docSchema).min(1).max(LEGAL_DOC_IDS.length) })
  .superRefine((cfg, ctx) => {
    const ids = cfg.docs.map((d) => d.id);
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({ code: 'custom', message: 'one entry per document' });
    }
  });

export type LegalConfig = z.infer<typeof legalSchema>;

const en = (text: string) => ({ en: text, ar: null });
const doc = (id: LegalDocId, title: string, sections: string[] = []) => ({
  id,
  title: en(title),
  url: null,
  updated_on: null,
  sections: sections.map((s) => ({ title: en(s), body: null })),
});

export const LEGAL_DEFAULTS: LegalConfig = {
  docs: [
    doc('terms', 'Terms of Service', [
      'Accepting these terms',
      'Your account',
      'Royal Gold, Royal Coins and items',
      'Fair play',
      'Suspensions',
      'Liability',
      'Governing law',
      'Contact us',
    ]),
    doc('privacy', 'Privacy Policy'),
    doc('eula', 'End User Licence'),
    doc('community', 'Community Guidelines'),
    doc('purchases', 'Purchases & Virtual Items'),
    doc('open_source', 'Open Source Licences'),
  ],
};
