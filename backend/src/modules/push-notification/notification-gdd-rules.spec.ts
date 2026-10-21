import {
  findCatalogItem,
  isCapExempt,
  NOTIFICATION_CATALOG,
} from './notification-catalog';
import { lintCampaignCopy, type LintCopy } from './notification-linter';

const copy = (over: Partial<LintCopy>): LintCopy => ({
  ntId: 'NT-010',
  titleEn: '{drop_name} is live',
  bodyEn: "Tonight's drop just landed in the Showroom.",
  ctaEn: 'See the Drop',
  titleAr: '{drop_name} متاح الآن',
  bodyAr: 'وصل إصدار الليلة إلى صالة العرض.',
  ctaAr: 'شاهد الإصدار',
  ...over,
});

describe('notification catalog (GDD Notifications › Catalog, Copy)', () => {
  it('matches the GDD list: NT-033/034 added, NT-009 gone', () => {
    const ids = NOTIFICATION_CATALOG.map((item) => item.id);
    expect(ids).toContain('NT-033');
    expect(ids).toContain('NT-034');
    expect(ids).not.toContain('NT-009');
    expect(findCatalogItem('NT-001')?.name).toBe('Daily Reward unclaimed');
  });

  it('treats only NT-018 win and refund as transactional (Guardrails)', () => {
    const labels = findCatalogItem('NT-018')?.references ?? {};
    const keyOf = (label: string) =>
      Object.entries(labels).find(([, ref]) => ref?.label === label)?.[0];
    expect(isCapExempt('NT-018', keyOf('Won'))).toBe(true);
    expect(isCapExempt('NT-018', keyOf('Refund'))).toBe(true);
    expect(isCapExempt('NT-018', keyOf('Ending'))).toBe(false);
    expect(isCapExempt('NT-005', 'A')).toBe(true);
    expect(isCapExempt('NT-010', 'A')).toBe(false);
  });
});

describe('copy linter', () => {
  it('passes clean bilingual copy once variables are filled', () => {
    expect(
      lintCampaignCopy(
        copy({
          titleEn: 'Desert Crown is live',
          titleAr: 'Desert Crown متاح الآن',
        }),
      ),
    ).toEqual([]);
  });

  it("rejects 'coins' but allows Royal Coins and RC (R12)", () => {
    const codes = (bodyEn: string) =>
      lintCampaignCopy(copy({ bodyEn })).map((issue) => issue.code);
    expect(codes('Earn 50 coins tonight.')).toContain('wording');
    expect(codes('Earn 50 Royal Coins tonight.')).not.toContain('wording');
    expect(codes('Earn 50 RC tonight.')).not.toContain('wording');
  });

  it('needs the same variables in English and Arabic', () => {
    const issues = lintCampaignCopy(copy({ titleAr: 'متاح الآن' }));
    expect(issues.map((issue) => issue.code)).toContain('parity');
  });
});
