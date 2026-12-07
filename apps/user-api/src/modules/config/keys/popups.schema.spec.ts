import {
  byPopupPriority,
  popupFitsClient,
  popupLive,
  popupsSchema,
  POPUPS_DEFAULTS,
  upgradeStoredPopups,
} from './popups.schema';
import { CONFIG_REGISTRY } from './registry';
import { UserRole } from '@/modules/user/schemas/user.schema';
import { popupItem } from '../testing/popup.fixture';

const parse = (items: unknown[], extra: Record<string, unknown> = {}) =>
  popupsSchema.safeParse({ max_per_session: 1, items, ...extra });

const messages = (r: ReturnType<typeof parse>) =>
  r.success ? [] : r.error.issues.map((i) => i.message);

describe('popups config key (M05)', () => {
  it('is registered for LIVE_OPS with no approval and defaults to 1 per session, no items', () => {
    const def = CONFIG_REGISTRY.popups;
    expect(def.editors).toEqual([UserRole.LIVE_OPS]);
    expect('approval' in def).toBe(false);
    expect(POPUPS_DEFAULTS).toEqual({
      max_per_session: 1,
      cooldown_h: 24,
      items: [],
    });
    expect(popupsSchema.safeParse(POPUPS_DEFAULTS).success).toBe(true);
  });

  it('accepts a full popup; Arabic is optional and blank → null', () => {
    const r = parse([popupItem({ title: { en: 'Cup', ar: '  ' } })]);
    expect(r.success).toBe(true);
    expect(r.data?.items[0].title).toEqual({ en: 'Cup', ar: null });
  });

  it('needs window.from before window.to', () => {
    const r = parse([
      popupItem({
        window: {
          from: '2026-12-02T00:00:00.000Z',
          to: '2026-12-01T00:00:00.000Z',
        },
      }),
    ]);
    expect(messages(r)).toContain('window.from must be before window.to');
  });

  it('needs a target ref except for the Battle Pass', () => {
    expect(
      messages(parse([popupItem({ target: { kind: 'offer', ref: null } })])),
    ).toContain('target.ref is required for offer');
    expect(
      parse([popupItem({ target: { kind: 'battle_pass', ref: null } })])
        .success,
    ).toBe(true);
  });

  it('rejects duplicate and malformed ids', () => {
    expect(messages(parse([popupItem(), popupItem()]))).toContain(
      'duplicate popup id POP-001',
    );
    expect(parse([popupItem({ id: 'POP-1' })]).success).toBe(false);
  });

  it('keeps rewards out of popups (LC-R2) and rejects unknown fields', () => {
    expect(parse([{ ...popupItem(), rewards: { rc: 100 } }]).success).toBe(
      false,
    );
    expect(parse([], { rc: 5 }).success).toBe(false);
  });

  it('§102 #3: the global cap is 0 (off) or 1 (Lobby Config #21); a stored 2–5 reads as 1', () => {
    expect(parse([], { max_per_session: 0 }).success).toBe(true);
    expect(parse([], { max_per_session: 1 }).success).toBe(true);
    expect(parse([], { max_per_session: 2 }).success).toBe(false);
    expect(
      upgradeStoredPopups({ max_per_session: 3, cooldown_h: 24, items: [] }),
    ).toEqual({ max_per_session: 1, cooldown_h: 24, items: [] });
    const ok = { max_per_session: 0, cooldown_h: 12, items: [] };
    expect(upgradeStoredPopups(ok)).toBe(ok);
  });

  it('Ashish row 14: a config stored without the global cooldown reads as 24 h; per-popup cooldown_h still loads', () => {
    const old = { max_per_session: 1, items: [popupItem({ cooldown_h: 6 })] };
    const read = popupsSchema.safeParse(upgradeStoredPopups(old));
    expect(read.success).toBe(true);
    expect(read.success && read.data.cooldown_h).toBe(24);
    expect(read.success && read.data.items[0].cooldown_h).toBe(6);
    const { cooldown_h: _omit, ...rest } = popupItem();
    void _omit;
    const noItemCooldown = popupsSchema.safeParse({
      max_per_session: 1,
      items: [rest],
    });
    expect(noItemCooldown.success).toBe(true);
  });

  it('§102 #3: per-popup per_session stays readable and defaults to 1 when left out', () => {
    const { per_session: _omit, ...rest } = popupItem();
    void _omit;
    const out = popupsSchema.safeParse({ max_per_session: 1, items: [rest] });
    expect(out.success).toBe(true);
    expect(out.success && out.data.items[0].per_session).toBe(1);
    expect(parse([popupItem({ per_session: 3 })]).success).toBe(true);
  });

  it('needs at least one platform', () => {
    expect(parse([popupItem({ platforms: [] })]).success).toBe(false);
    expect(
      parse([popupItem({ platforms: ['android', 'android'] })]).success,
    ).toBe(false);
  });

  it('is live while enabled and inside [from, to)', () => {
    const item = popupItem({
      window: {
        from: '2026-12-01T00:00:00.000Z',
        to: '2026-12-02T00:00:00.000Z',
      },
    });
    expect(popupLive(item, new Date('2026-11-30T23:59:59.999Z'))).toBe(false);
    expect(popupLive(item, new Date('2026-12-01T00:00:00.000Z'))).toBe(true);
    expect(popupLive(item, new Date('2026-12-02T00:00:00.000Z'))).toBe(false);
    expect(
      popupLive({ ...item, enabled: false }, new Date('2026-12-01T12:00:00Z')),
    ).toBe(false);
  });

  it('filters by platform and minimum build (unknown build never sees a gated popup)', () => {
    const gated = popupItem({ platforms: ['ios'], min_build: 50 });
    expect(popupFitsClient(gated, { platform: 'android', build: 60 })).toBe(
      false,
    );
    expect(popupFitsClient(gated, { platform: 'ios', build: 49 })).toBe(false);
    expect(popupFitsClient(gated, { platform: 'ios', build: 50 })).toBe(true);
    expect(popupFitsClient(gated, { platform: 'ios' })).toBe(false);
    expect(popupFitsClient(popupItem(), {})).toBe(true);
  });

  it('orders by priority (1 first), then the earlier window start', () => {
    const late = popupItem({
      id: 'POP-002',
      window: {
        from: '2026-06-01T00:00:00.000Z',
        to: '2099-01-01T00:00:00.000Z',
      },
    });
    const items = [
      popupItem({ id: 'POP-003', priority: 2 }),
      late,
      popupItem(),
    ];
    expect(items.sort(byPopupPriority).map((p) => p.id)).toEqual([
      'POP-001',
      'POP-002',
      'POP-003',
    ]);
  });
});
