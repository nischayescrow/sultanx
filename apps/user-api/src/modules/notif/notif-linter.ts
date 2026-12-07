import { findNt, varsIn } from './notif.catalog';

/** "No fake urgency" banned phrases (Guardrails). */
const BANNED = /last chance|hurry|now or never/i;
/** Rules #12: 'Royal Coins' in full or 'RC', never plain 'coins'. */
const COINS = /(?<!royal\s)\bcoins?\b/i;

export type LintCode =
  | 'language'
  | 'variable'
  | 'unfilled'
  | 'urgency'
  | 'wording'
  | 'parity'
  | 'arabic_optional';

export interface LintIssue {
  code: LintCode;
  /** `error` blocks submit and approval; `info` is shown only. */
  level: 'error' | 'info';
  message: string;
}

export interface LintCopy {
  nt: string;
  title_en: string;
  body_en: string;
  cta_en?: string | null;
  title_ar?: string | null;
  body_ar?: string | null;
  cta_ar?: string | null;
}

/**
 * Copy linter for templates and campaigns (Admin Panel "Review & Approve":
 * fake-urgency lint, variable check, AR/EN parity). `values` = the
 * campaign's variable values; omit it for a template (variables stay open).
 */
export function lintCopy(
  copy: LintCopy,
  values?: Record<string, string>,
): LintIssue[] {
  const issues: LintIssue[] = [];
  const en = [copy.title_en, copy.body_en, copy.cta_en ?? ''].join('\n');
  const ar = [copy.title_ar ?? '', copy.body_ar ?? '', copy.cta_ar ?? ''].join(
    '\n',
  );
  const hasAr = !!(copy.title_ar?.trim() && copy.body_ar?.trim());
  const item = findNt(copy.nt);

  if (!copy.title_en.trim() || !copy.body_en.trim()) {
    issues.push({
      code: 'language',
      level: 'error',
      message: 'English title and body are required',
    });
  }
  if (!hasAr) {
    issues.push({
      code: 'arabic_optional',
      level: 'info',
      message: 'Arabic optional · English shown until filled',
    });
  }

  const allowed = new Set(item?.variables ?? []);
  // Deep-link ids (store/drop/{id}) are variables too.
  for (const v of varsIn(item?.deeplink ?? '')) allowed.add(v);
  for (const name of varsIn(`${en}\n${ar}`)) {
    if (!allowed.has(name)) {
      issues.push({
        code: 'variable',
        level: 'error',
        message: `Unknown variable {${name}} for ${copy.nt}`,
      });
    } else if (values && !values[name]?.trim()) {
      issues.push({
        code: 'unfilled',
        level: 'error',
        message: `Fill {${name}} before submitting`,
      });
    }
  }

  if (!item?.expiring && (BANNED.test(en) || BANNED.test(ar))) {
    issues.push({
      code: 'urgency',
      level: 'error',
      message:
        'Remove "last chance", "hurry" and "now or never": only real expiring states (auction, rental, car going to rest, season) may count down',
    });
  }
  if (COINS.test(en)) {
    issues.push({
      code: 'wording',
      level: 'error',
      message: 'Say "Royal Coins" or "RC", never "coins" (RC cannot be bought)',
    });
  }
  if (hasAr) {
    const a = varsIn(ar).sort().join(',');
    const e = varsIn(en).sort().join(',');
    if (a !== e) {
      issues.push({
        code: 'parity',
        level: 'error',
        message: 'English and Arabic must use the same variables',
      });
    }
  }
  return issues;
}

export const hasLintErrors = (issues: LintIssue[]) =>
  issues.some((i) => i.level === 'error');
