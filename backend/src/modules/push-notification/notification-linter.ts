import { findCatalogItem } from './notification-catalog';

const VARIABLE = /\{([a-zA-Z_][a-zA-Z0-9_]*)\}/g;
const BANNED = /last chance|hurry|now or never/i;
/** Notifications R12: 'Royal Coins' or 'RC', never plain 'coins'. */
const COINS = /(?<!royal\s)\bcoins?\b/i;

export type LintIssue = {
  code: 'language' | 'variable' | 'urgency' | 'wording' | 'parity';
  message: string;
};

export type LintCopy = {
  ntId: string | null;
  titleEn: string;
  bodyEn: string;
  ctaEn: string | null;
  titleAr: string;
  bodyAr: string;
  ctaAr: string | null;
};

export const applyTemplateVariables = (
  text: string,
  values: Record<string, string>,
) =>
  text.replace(VARIABLE, (match, name: string) =>
    values[name] !== undefined && values[name] !== '' ? values[name] : match,
  );

export const lintCampaignCopy = (copy: LintCopy): LintIssue[] => {
  const issues: LintIssue[] = [];
  const english = `${copy.titleEn}\n${copy.bodyEn}\n${copy.ctaEn ?? ''}`;
  const arabic = `${copy.titleAr}\n${copy.bodyAr}\n${copy.ctaAr ?? ''}`;

  if (!copy.titleEn.trim() || !copy.bodyEn.trim()) {
    issues.push({
      code: 'language',
      message: 'English title and body are required',
    });
  }
  if (!copy.titleAr.trim() || !copy.bodyAr.trim()) {
    issues.push({
      code: 'language',
      message: 'Arabic title and body are required',
    });
  }

  const catalog = copy.ntId ? findCatalogItem(copy.ntId) : null;
  const allowed = new Set(catalog?.variables ?? []);
  const used = new Set<string>();
  for (const match of `${english}\n${arabic}`.matchAll(VARIABLE)) {
    used.add(match[1]);
  }

  for (const name of used) {
    if (catalog && !allowed.has(name)) {
      issues.push({
        code: 'variable',
        message: `Unknown variable {${name}}`,
      });
      continue;
    }
    issues.push({
      code: 'variable',
      message: `Fill {${name}} before approval`,
    });
  }

  if (!catalog?.expiring && (BANNED.test(english) || BANNED.test(arabic))) {
    issues.push({
      code: 'urgency',
      message:
        'Remove “last chance”, “hurry”, and “now or never” unless this notification is an auction, rental, showroom rotation, or season expiry',
    });
  }

  if (COINS.test(english)) {
    issues.push({
      code: 'wording',
      message: 'Say “Royal Coins” or “RC”, never “coins” (RC cannot be bought)',
    });
  }

  const variablesIn = (text: string) =>
    [...new Set([...text.matchAll(VARIABLE)].map((m) => m[1]))]
      .sort()
      .join(',');
  if (
    copy.titleAr.trim() &&
    copy.bodyAr.trim() &&
    variablesIn(english) !== variablesIn(arabic)
  ) {
    issues.push({
      code: 'parity',
      message: 'English and Arabic must use the same variables',
    });
  }

  return issues;
};
