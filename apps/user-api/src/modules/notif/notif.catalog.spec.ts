import inboxEn from '@/i18n/en/inbox.json';
import { INBOX_TYPES, InboxRetention } from '@/modules/inbox/types/inbox.types';
import { NOTIF_CATALOG, findNt, isCapExempt, priorityBand } from './notif.catalog';
import { lintCopy, hasLintErrors } from './notif-linter';
import { NOTIF_CATEGORIES, NotifCategory } from './types/notif.types';

describe('NT catalogue (Notifications › Catalog, M07)', () => {
  it('has 41 types: NT-009 removed, NT-031 and NT-033 to NT-042 present, ids unique', () => {
    const ids = NOTIF_CATALOG.map((i) => i.id);
    expect(ids).toHaveLength(41);
    expect(new Set(ids).size).toBe(41);
    expect(ids).not.toContain('NT-009');
    for (const id of ['NT-018', 'NT-031', 'NT-033', 'NT-034', 'NT-035', 'NT-036', 'NT-037', 'NT-038', 'NT-039', 'NT-040', 'NT-041', 'NT-042']) {
      expect(ids).toContain(id);
    }
  });

  it('NT-035 / NT-036 are the Remind me pushes (Social, P1, Push only, GDD copy + deep links)', () => {
    expect(findNt('NT-035')).toMatchObject({
      name: 'Drop Day reminder',
      category: NotifCategory.SOCIAL,
      priority: 'P1',
      push: true,
      inbox: false,
      deeplink: 'plates/dropday',
      variables: ['count'],
      capExempt: false,
    });
    expect(findNt('NT-035')?.variants).toEqual([
      expect.objectContaining({
        title: 'Plate Drop Day is live',
        body: '{count} numbered plates are on sale for 72 h.',
        cta: 'View plates',
      }),
    ]);
    expect(findNt('NT-036')).toMatchObject({
      name: 'Crown auction reminder',
      category: NotifCategory.SOCIAL,
      priority: 'P1',
      push: true,
      inbox: false,
      deeplink: 'auction/{id}',
      variables: ['plate_number', 'hours', 'start_rg'],
    });
    expect(findNt('NT-036')?.variants).toEqual([
      expect.objectContaining({
        title: '{plate_number} auction is open',
        body: 'Bidding is open for {hours} h. Starting bid {start_rg} RG.',
        cta: 'Bid now',
      }),
    ]);
  });

  it('NT-037 / NT-038 are the moderation renames (GDD 2026-11-24: System, Inbox + push, P0, cap-exempt)', () => {
    expect(findNt('NT-037')).toMatchObject({
      name: 'Username changed by moderation',
      category: NotifCategory.SYSTEM,
      priority: 'P0',
      push: true,
      inbox: true,
      deeplink: 'garage/rename',
      variables: ['new_name', 'category'],
    });
    expect(findNt('NT-037')?.variants[0]).toMatchObject({
      title: 'Your Username was changed',
      body: 'Moderation changed your Username to {new_name} (reason: {category}). You can pick a new one with a Rename Card.',
      cta: 'Rename',
    });
    expect(findNt('NT-038')).toMatchObject({
      name: 'Crew name changed by moderation',
      category: NotifCategory.SYSTEM,
      priority: 'P0',
      push: true,
      inbox: true,
      deeplink: 'crew/settings',
      variables: ['category', 'crew_name'],
    });
    expect(findNt('NT-038')?.variants[0]).toMatchObject({
      title: 'Your crew name was changed',
      body: 'Moderation removed your crew name (reason: {category}). Your crew is now {crew_name}. Rename it once for free in Crew › Settings.',
      cta: 'Rename crew',
    });
    expect(isCapExempt('NT-037')).toBe(true);
    expect(isCapExempt('NT-038')).toBe(true);
  });

  it('BF73 · NT-040 / NT-041 are the late-void messages (System, Inbox only, GDD copy, "OK")', () => {
    expect(findNt('NT-040')).toMatchObject({
      name: 'Match not counted',
      category: NotifCategory.SYSTEM,
      channel: 'Inbox',
      push: false,
      inbox: true,
      priority: 'P0',
      deeplink: 'inbox',
      variables: [],
    });
    expect(findNt('NT-041')).toMatchObject({
      name: 'Match result corrected',
      category: NotifCategory.SYSTEM,
      channel: 'Inbox',
      push: false,
      inbox: true,
      priority: 'P1',
      deeplink: 'inbox',
      variables: [],
    });
    // The Inbox text and the catalog text are the same Copy rows.
    for (const [nt, type] of [['NT-040', 'match_voided'], ['NT-041', 'match_corrected']] as const) {
      const [copy] = findNt(nt)!.variants;
      expect({ title: copy.title, body: copy.body }).toEqual(inboxEn[type].default);
      expect(copy.cta).toBe('OK');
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
      ['NT-005', 'NT-008', 'NT-013', 'NT-015', 'NT-018', 'NT-019', 'NT-022', 'NT-026', 'NT-027', 'NT-028', 'NT-029', 'NT-030', 'NT-031', 'NT-034', 'NT-037', 'NT-038', 'NT-039', 'NT-040', 'NT-041', 'NT-042'],
    );
    const typed = new Set(Object.values(INBOX_TYPES).map((d) => d.nt));
    for (const nt of inboxNts) expect(typed).toContain(nt);
    const life = Object.values(INBOX_TYPES)
      .filter((d) => d.retention === InboxRetention.LIFE)
      .map((d) => d.nt);
    for (const nt of ['NT-030', 'NT-005', 'NT-018', 'NT-019', 'NT-031', 'NT-039', 'NT-040', 'NT-041']) {
      expect(life).toContain(nt);
    }
  });

  it('BF28 · Rules #7: the transactional class = NT-005, NT-018 Won / Refund, NT-029, NT-030, NT-037 to NT-041', () => {
    const transactional = NOTIF_CATALOG.filter((i) => i.capExempt).map((i) => i.id).sort();
    expect(transactional).toEqual(['NT-005', 'NT-029', 'NT-030', 'NT-037', 'NT-038', 'NT-039', 'NT-040', 'NT-041']);
    expect(findNt('NT-018')?.capExemptVariants).toEqual(['B', 'C']);
    expect(findNt('NT-039')).toMatchObject({
      name: 'Purchase refunded',
      category: NotifCategory.SYSTEM,
      channel: 'Inbox',
      push: false,
      inbox: true,
      priority: 'P0',
      deeplink: 'store/rg',
    });
    expect(findNt('NT-039')?.variants.map((v) => [v.variant, v.label, v.cta])).toEqual([
      ['A', null, 'View balance'],
      ['B', 'VIP refund', 'View VIP'],
    ]);
  });

  it('BF71 · NT-042 "Level reward arrived": Progression, Inbox only, P1, GDD copy, 90 days', () => {
    expect(findNt('NT-042')).toMatchObject({
      name: 'Level reward arrived',
      category: NotifCategory.PROGRESSION,
      push: false,
      inbox: true,
      priority: 'P1',
      deeplink: 'garage',
      variables: ['level', 'item_name'],
      capExempt: false,
    });
    expect(findNt('NT-042')?.variants).toEqual([
      {
        variant: 'A',
        label: null,
        title: 'Your Level {level} reward is here',
        body: '{item_name} is now in your Garage.',
        cta: 'Open Garage',
        tone: 'Warm, factual',
      },
    ]);
    expect(Object.values(INBOX_TYPES).find((d) => d.nt === 'NT-042')).toMatchObject({
      retention: InboxRetention.DAYS_90,
      deeplink: 'sultanx://garage',
    });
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

  it('BF29: NT-002/011/021/024/025/026 carry the Notifications › Copy rows (EN; keyed by NT + variant)', () => {
    const rows: Record<string, [string, string, string, string[]]> = {
      'NT-002': ['New contracts', '2 fresh daily missions are waiting.', 'Play', []],
      'NT-011': ['Last call', '{car_name} rests in the Archive in 48 h.', 'View', ['car_name']],
      'NT-021': ['Car Grab night', "Tonight's Drift Club stack: {car_name}.", 'Join', ['car_name']],
      'NT-024': ['Your garage misses you', 'Your Weekly Income is waiting, Captain.', 'Open', []],
      'NT-025': ["You're invited", '{name} wants you in {crew_or_friends}.', 'View', ['name', 'crew_or_friends']],
      'NT-026': ['Crew weekly', '{crew_name}: top drift {dp} by {name}.', 'Open', ['crew_name', 'dp', 'name']],
    };
    for (const [nt, [title, body, cta, vars]] of Object.entries(rows)) {
      const item = findNt(nt)!;
      expect(item.variants).toEqual([
        { variant: 'A', label: null, title, body, cta, tone: 'Neutral' },
      ]);
      expect(item.variables).toEqual(vars);
      // every {var} in the copy is a declared variable
      const used = [...`${title} ${body}`.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
      expect(used.every((v) => vars.includes(v))).toBe(true);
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
