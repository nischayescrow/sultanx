import { INBOX_TYPES, InboxRetention } from '@/modules/inbox/types/inbox.types';
import { NOTIF_CATALOG, findNt, isCapExempt, priorityBand } from './notif.catalog';
import { lintCopy, hasLintErrors } from './notif-linter';
import { NOTIF_CATEGORIES, NotifCategory } from './types/notif.types';

describe('NT catalogue (Notifications › Catalog, M07)', () => {
  it('has 33 types: NT-009 removed, NT-031/033/034 present, ids unique', () => {
    const ids = NOTIF_CATALOG.map((i) => i.id);
    expect(ids).toHaveLength(33);
    expect(new Set(ids).size).toBe(33);
    expect(ids).not.toContain('NT-009');
    for (const id of ['NT-018', 'NT-031', 'NT-033', 'NT-034']) {
      expect(ids).toContain(id);
    }
  });

  it('uses the 6 categories (System included)', () => {
    expect(NOTIF_CATEGORIES).toHaveLength(6);
    const used = new Set(NOTIF_CATALOG.map((i) => i.category));
    expect([...used].sort()).toEqual([...NOTIF_CATEGORIES].sort());
    expect(findNt('NT-017')?.category).toBe(NotifCategory.SOCIAL);
    expect(findNt('NT-020')?.category).toBe(NotifCategory.MONETIZATION);
  });

  it('NT-033 is the Monday payday push; NT-034 and NT-031 are Inbox only', () => {
    expect(findNt('NT-033')).toMatchObject({ push: true, inbox: false, category: NotifCategory.ECONOMY });
    expect(findNt('NT-034')).toMatchObject({ push: false, inbox: true });
    expect(findNt('NT-031')).toMatchObject({ push: false, inbox: true });
  });

  it('transactional: NT-005, NT-018 Won/Refund, NT-029, NT-030', () => {
    expect(isCapExempt('NT-005')).toBe(true);
    expect(isCapExempt('NT-018', 'A')).toBe(false); // closes in 1 hour
    expect(isCapExempt('NT-018', 'B')).toBe(true); // Won
    expect(isCapExempt('NT-018', 'C')).toBe(true); // Refund
    expect(isCapExempt('NT-010')).toBe(false);
    expect(priorityBand('NT-018', 'B')).toBe(0);
    expect(priorityBand('NT-010')).toBe(1);
    expect(priorityBand('NT-007')).toBe(2);
  });

  it('every Inbox NT has an Inbox type with the R19 retention', () => {
    const inboxNts = NOTIF_CATALOG.filter((i) => i.inbox).map((i) => i.id).sort();
    expect(inboxNts).toEqual(
      ['NT-005', 'NT-008', 'NT-013', 'NT-015', 'NT-018', 'NT-019', 'NT-022', 'NT-026', 'NT-027', 'NT-028', 'NT-029', 'NT-030', 'NT-031', 'NT-034'],
    );
    const typed = new Set(Object.values(INBOX_TYPES).map((d) => d.nt));
    for (const nt of inboxNts) expect(typed).toContain(nt);
    const life = Object.values(INBOX_TYPES)
      .filter((d) => d.retention === InboxRetention.LIFE)
      .map((d) => d.nt);
    for (const nt of ['NT-030', 'NT-005', 'NT-018', 'NT-019', 'NT-031']) {
      expect(life).toContain(nt);
    }
  });

  it('GDD copy passes the linter (no fake urgency, no "coins")', () => {
    for (const item of NOTIF_CATALOG) {
      for (const v of item.variants) {
        const issues = lintCopy({ nt: item.id, title_en: v.title, body_en: v.body, cta_en: v.cta });
        expect({ nt: item.id, v: v.variant, ok: !hasLintErrors(issues) }).toEqual({
          nt: item.id,
          v: v.variant,
          ok: true,
        });
      }
    }
  });
});

describe('copy linter', () => {
  it('flags urgency on non-expiring types, "coins", unknown and unfilled vars', () => {
    const codes = (c: Parameters<typeof lintCopy>[0], vals?: Record<string, string>) =>
      lintCopy(c, vals).filter((i) => i.level === 'error').map((i) => i.code);
    expect(codes({ nt: 'NT-010', title_en: 'Hurry!', body_en: 'Last chance' })).toContain('urgency');
    expect(codes({ nt: 'NT-017', title_en: 'Hurry', body_en: 'x' })).not.toContain('urgency');
    expect(codes({ nt: 'NT-010', title_en: 'Free coins', body_en: 'x' })).toContain('wording');
    expect(codes({ nt: 'NT-010', title_en: 'Royal Coins', body_en: 'x' })).not.toContain('wording');
    expect(codes({ nt: 'NT-010', title_en: '{nope}', body_en: 'x' })).toContain('variable');
    expect(codes({ nt: 'NT-010', title_en: '{drop_name} is live', body_en: 'x' }, {})).toContain('unfilled');
    expect(codes({ nt: 'NT-010', title_en: '{drop_name} is live', body_en: 'x' }, { drop_name: 'D' })).toEqual([]);
  });

  it('Arabic is optional; when present it must use the same variables', () => {
    const base = { nt: 'NT-010', title_en: '{drop_name} is live', body_en: 'x' };
    expect(lintCopy(base).map((i) => [i.code, i.level])).toContainEqual(['arabic_optional', 'info']);
    expect(
      lintCopy({ ...base, title_ar: 'عنوان', body_ar: 'نص' }).map((i) => i.code),
    ).toContain('parity');
  });
});
