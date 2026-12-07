import { ChatFilterConfigKey } from '@/modules/config/keys/chat-filter.schema';

/** Arabic diacritics (tashkeel), superscript alef and tatweel. */
const AR_MARKS = /[ً-ٰٟـ]/g;

const CHAR_MAP: Record<string, string> = {
  // Arabic letter variants
  أ: 'ا',
  إ: 'ا',
  آ: 'ا',
  ٱ: 'ا',
  ى: 'ي',
  ئ: 'ي',
  ؤ: 'و',
  ة: 'ه',
  // Look-alike digits and symbols in Latin words
  '0': 'o',
  '1': 'i',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '7': 't',
  '@': 'a',
  $: 's',
  '!': 'i',
  '|': 'l',
};

/**
 * Words: letters, digits, @ and $; ! and | only between them ("sh!t").
 * Invisible format characters (\p{Cf}: zero-width space / joiners, BOM, soft
 * hyphen, direction marks) stay inside the word, so "fu<U+200B>ck" is one
 * word; `normaliseWord` then drops them like any other non-letter.
 */
const TOKEN =
  /[\p{L}\p{M}\p{N}\p{Cf}@$]+(?:[!|]+[\p{L}\p{M}\p{N}\p{Cf}@$]+)*/gu;

/** Gap allowed between single letters spelled apart ("f u c k", "f.u.c.k"). */
const SPELLED_GAP = /^[\s.\-_*,]{1,2}$/u;

/** Arabic prefixes tried off a word before the exact check (و, ال, يا, ب, ل). */
const AR_PREFIXES: readonly string[] = [
  'وال',
  'بال',
  'لل',
  'ال',
  'يا',
  'و',
  'ب',
  'ل',
];

/** Runs of 3+ of one letter → 2 ("fuuuck" → "fuuck"). */
function squeeze(word: string): string {
  return word.replace(/(.)\1{2,}/gu, '$1$1');
}

/** Every run of one letter → 1 ("fuuck" → "fuck"). */
function merge(word: string): string {
  return word.replace(/(.)\1+/gu, '$1');
}

/** Lowercase, Arabic marks and letter variants folded, look-alikes mapped. */
export function normaliseWord(raw: string): string {
  const folded = raw.normalize('NFKC').toLowerCase().replace(AR_MARKS, '');
  let out = '';
  for (const ch of folded) out += CHAR_MAP[ch] ?? ch;
  return out.replace(/[^\p{L}]/gu, '');
}

type Span = { start: number; end: number; word: string };

function tokens(text: string): Span[] {
  const out: Span[] = [];
  for (const match of text.matchAll(TOKEN)) {
    const start = match.index ?? 0;
    out.push({ start, end: start + match[0].length, word: match[0] });
  }
  return out;
}

/**
 * Chat System R9: the server-side filter, built from the `chat_filter` word
 * lists. Words that normalise to too few letters are skipped (an empty root
 * would sit inside every word).
 */
export class ChatWordFilter {
  private readonly exact: Set<string>;
  private readonly exactMerged: Set<string>;
  private readonly contains: string[];

  constructor(lists: ChatFilterConfigKey) {
    const noMerge = new Set(lists.no_merge.map(normaliseWord));
    this.exact = new Set(
      lists.exact.map(normaliseWord).filter((w) => w.length >= 2),
    );
    this.exactMerged = new Set(
      [...this.exact].filter((w) => !noMerge.has(w)).map(merge),
    );
    this.contains = lists.contains
      .map((w) => merge(normaliseWord(w)))
      .filter((w) => w.length >= 3);
  }

  /** True when one word (as typed) is on the block lists. */
  isBlockedWord(raw: string): boolean {
    const word = normaliseWord(raw);
    if (!word) return false;
    if (this.isExact(word)) return true;
    for (const prefix of AR_PREFIXES) {
      if (word.length > prefix.length + 1 && word.startsWith(prefix)) {
        if (this.isExact(word.slice(prefix.length))) return true;
      }
    }
    const merged = merge(word);
    return this.contains.some((root) => merged.includes(root));
  }

  /** True when the text holds a blocked word (Crew name and tag checks). */
  hasBlockedWord(text: string): boolean {
    return this.blockedSpans(text).length > 0;
  }

  /**
   * Applied before anyone else sees the message. Each blocked word becomes
   * one '*' per character.
   */
  filterChatText(text: string): { text: string; masked: boolean } {
    const spans = this.blockedSpans(text);
    if (spans.length === 0) return { text, masked: false };
    const chars = [...text];
    // Spans are UTF-16 offsets; map them to code point indexes.
    const offsets: number[] = [];
    let offset = 0;
    for (const ch of chars) {
      offsets.push(offset);
      offset += ch.length;
    }
    const hit = new Set<number>();
    for (const span of spans) {
      offsets.forEach((at, i) => {
        if (at >= span.start && at < span.end) hit.add(i);
      });
    }
    return {
      text: chars.map((ch, i) => (hit.has(i) ? '*' : ch)).join(''),
      masked: true,
    };
  }

  private isExact(word: string): boolean {
    return this.exact.has(squeeze(word)) || this.exactMerged.has(merge(word));
  }

  /**
   * Spans to mask: blocked words, and blocked words spelled letter by letter.
   * Two spelled letters ("ك س") match the exact list only; prefixes and
   * contains roots need 3+ letters, so short spaced letters in normal text
   * are not caught.
   */
  private blockedSpans(text: string): Span[] {
    const words = tokens(text);
    const hits = words.filter((t) => this.isBlockedWord(t.word));

    let run: Span[] = [];
    const flush = () => {
      const joined = run.map((t) => t.word).join('');
      const blocked =
        run.length >= 3
          ? this.isBlockedWord(joined)
          : run.length === 2 && this.isExact(normaliseWord(joined));
      if (blocked) hits.push(...run);
      run = [];
    };
    for (const t of words) {
      const single = [...normaliseWord(t.word)].length === 1;
      const prev = run[run.length - 1];
      const joined =
        prev !== undefined && SPELLED_GAP.test(text.slice(prev.end, t.start));
      if (!single) {
        flush();
      } else if (prev === undefined || joined) {
        run.push(t);
      } else {
        flush();
        run.push(t);
      }
    }
    flush();
    return hits;
  }
}

const compiled = new WeakMap<ChatFilterConfigKey, ChatWordFilter>();

/** The filter for one `chat_filter` payload, built once per payload. */
export function chatWordFilter(lists: ChatFilterConfigKey): ChatWordFilter {
  let filter = compiled.get(lists);
  if (!filter) {
    filter = new ChatWordFilter(lists);
    compiled.set(lists, filter);
  }
  return filter;
}
