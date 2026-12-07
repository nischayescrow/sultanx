import * as z from 'zod';

const MAX_WORDS = 5000;

/** A word as written: lowercase spelling, Arabic without diacritics. */
const word = (min: number) =>
  z.string().trim().min(min).max(40).regex(/\p{L}/u, 'expected a word');

const wordList = (min: number) =>
  z
    .array(word(min))
    .max(MAX_WORDS)
    .superRefine((words, ctx) => {
      const seen = new Set<string>();
      words.forEach((w, i) => {
        if (seen.has(w)) {
          ctx.addIssue({
            code: 'custom',
            path: [i],
            message: `${w} is listed twice`,
          });
        }
        seen.add(w);
      });
    });

/**
 * `chat_filter` key (Chat System R9: Arabic + English at launch): the word
 * lists of the server-side filter on Crew Chat, Crew Name and Crew Tag. The
 * defaults are a dev list; the production list comes from the content owner
 * (Ashish) and blocks the M11 release, not the build.
 */
export const chatFilterSchema = z
  .strictObject({
    /** A whole word only (short words that sit inside clean ones). */
    exact: wordList(2),
    /** Anywhere inside a word (unambiguous roots; 3+ letters). */
    contains: wordList(3),
    /**
     * Exact words that read as a clean word once repeated letters are merged
     * ('ass' → 'as', 'nigger' → 'niger'): matched only as spelled.
     */
    no_merge: wordList(2),
  })
  .superRefine((lists, ctx) => {
    const exact = new Set(lists.exact);
    lists.no_merge.forEach((w, i) => {
      if (!exact.has(w)) {
        ctx.addIssue({
          code: 'custom',
          path: ['no_merge', i],
          message: `${w} is not in exact`,
        });
      }
    });
  });

export type ChatFilterConfigKey = z.infer<typeof chatFilterSchema>;

export const CHAT_FILTER_DEFAULTS: ChatFilterConfigKey = {
  exact: [
    // English
    'ass',
    'cock',
    'dick',
    'fag',
    'faggot',
    'kys',
    'nigga',
    'nigger',
    'niggers',
    'prick',
    'pussy',
    'retard',
    'twat',
    // Arabic
    'كس',
    'كسمك',
    'زب',
    'زبي',
    'طيز',
    'نيك',
    'خول',
    'عرص',
    'خرا',
    'خره',
  ],
  contains: [
    // English
    'fuck',
    'shit',
    'cunt',
    'bitch',
    'bastard',
    'whore',
    'slut',
    'wanker',
    'asshole',
    // Arabic
    'شرموط',
    'منيوك',
    'متناك',
    'قحبه',
    'عاهره',
    'معرص',
    'ينيك',
    'نياك',
    'منيك',
  ],
  no_merge: ['ass', 'nigger', 'niggers'],
};
