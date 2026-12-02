import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { ClockService } from '@/modules/clock/clock.service';
import { RemoteConfigService } from '@/modules/config/config.service';
import { Language } from '@/modules/game-setting/schemas/game-setting.schema';
import {
  fakeRedis,
  InMemoryConfigEntries,
  InMemoryConfigSnapshots,
} from '@/modules/config/testing/in-memory-config.repos';
import { popupItem } from '@/modules/config/testing/popup.fixture';
import type { PopupItem } from '@/modules/config/keys/popups.schema';
import {
  lastCooldownShown,
  LobbyPopupService,
  popupBlock,
} from './lobby-popup.service';
import type {
  PopupShownInput,
  PopupStateRow,
} from './repositories/lobby-popup-state.repository';

const USER = new Types.ObjectId().toHexString();
const H = 3_600_000;
/** Inside Season 1 (December 2026, Asia/Riyadh) of the default calendar. */
const DEC = {
  from: '2026-12-01T00:00:00.000Z',
  to: '2026-12-31T00:00:00.000Z',
};

/** Test double for LobbyPopupStateRepository (same replay/count rules). */
class InMemoryPopupStates {
  rows: PopupStateRow[] = [];

  findForUser(userId: string): Promise<PopupStateRow[]> {
    return Promise.resolve(
      this.rows.filter((r) => String(r.userId) === userId),
    );
  }

  findOne(userId: string, popupId: string): Promise<PopupStateRow | null> {
    return Promise.resolve(
      this.rows.find(
        (r) => String(r.userId) === userId && r.popupId === popupId,
      ) ?? null,
    );
  }

  async recordShown(input: PopupShownInput): Promise<PopupStateRow> {
    const row = await this.findOne(input.userId, input.popupId);
    if (!row) {
      const created: PopupStateRow = {
        _id: new Types.ObjectId(),
        userId: new Types.ObjectId(input.userId),
        popupId: input.popupId,
        lastShownAt: input.at,
        lastImpressionId: input.impressionId,
        dayKey: input.dayKey,
        dayCount: 1,
        windowFrom: input.windowFrom,
        windowCount: 1,
        createdAt: input.at,
        updatedAt: input.at,
      };
      this.rows.push(created);
      return created;
    }
    if (row.lastImpressionId === input.impressionId) return row;
    row.dayCount = row.dayKey === input.dayKey ? row.dayCount + 1 : 1;
    row.windowCount =
      row.windowFrom.getTime() === input.windowFrom.getTime()
        ? row.windowCount + 1
        : 1;
    Object.assign(row, {
      lastShownAt: input.at,
      lastImpressionId: input.impressionId,
      dayKey: input.dayKey,
      windowFrom: input.windowFrom,
      updatedAt: input.at,
    });
    return row;
  }
}

const state = (over: Partial<PopupStateRow> = {}): PopupStateRow => ({
  _id: new Types.ObjectId(),
  userId: new Types.ObjectId(USER),
  popupId: 'POP-001',
  lastShownAt: new Date('2026-12-10T09:00:00.000Z'),
  lastImpressionId: 'x',
  dayKey: '2026-12-10',
  dayCount: 1,
  windowFrom: new Date('2026-01-01T00:00:00.000Z'),
  windowCount: 1,
  createdAt: new Date(),
  updatedAt: new Date(),
  ...over,
});

describe('popupBlock (M05 cooldown, caps, Match 15)', () => {
  const now = new Date('2026-12-10T12:00:00.000Z');
  const ctx = { now, dayKey: '2026-12-10', completedMatches: 20 };

  it('serves a popup never shown to this Captain', () => {
    expect(popupBlock(popupItem(), undefined, ctx)).toBeNull();
  });

  it('Ashish row 14: one global cooldown after any offer / drop popup; Battle Pass exempt; per-popup cooldown_h ignored', () => {
    const offer = popupItem({
      id: 'POP-002',
      target: { kind: 'offer', ref: 'BND-001' },
      cooldown_h: 0,
    });
    const drop = popupItem({
      id: 'POP-003',
      target: { kind: 'drop', ref: 'DRP-001' },
    });
    const bp = popupItem({
      id: 'POP-004',
      target: { kind: 'battle_pass', ref: null },
    });
    // A drop was shown 3 h ago: the offer waits (its own cooldown_h 0 is ignored).
    const rows = [
      state({
        popupId: 'POP-003',
        lastShownAt: new Date(now.getTime() - 3 * H),
      }),
    ];
    const last = lastCooldownShown(rows, [offer, drop, bp]);
    const cool = { ...ctx, cooldownH: 24, lastCooldownShownAt: last };
    expect(popupBlock(offer, undefined, cool)).toBe('cooldown');
    expect(popupBlock(bp, undefined, cool)).toBeNull();
    // 24 h after the drop the offer is back.
    expect(
      popupBlock(offer, undefined, {
        ...cool,
        now: new Date(now.getTime() + 21 * H),
      }),
    ).toBeNull();
    // A Battle Pass popup shown does not start the cooldown.
    const bpRows = [state({ popupId: 'POP-004' })];
    expect(lastCooldownShown(bpRows, [offer, drop, bp])).toBeNull();
    // A shown popup no longer in the config still counts.
    expect(lastCooldownShown([state({ popupId: 'POP-099' })], [offer])).toEqual(
      state().lastShownAt,
    );
  });

  it('Ashish row 16: event and screen popups are held by the global cooldown too, and start it', () => {
    const offer = popupItem({
      id: 'POP-002',
      target: { kind: 'offer', ref: 'BND-001' },
    });
    const event = popupItem({
      id: 'POP-005',
      target: { kind: 'event', ref: 'EV-001' },
    });
    const screen = popupItem({
      id: 'POP-006',
      target: { kind: 'screen', ref: 'garage' },
    });
    const bp = popupItem({
      id: 'POP-004',
      target: { kind: 'battle_pass', ref: null },
    });
    const items = [offer, event, screen, bp];
    // A screen popup shown 2 h ago starts the cooldown for every popup...
    const last = lastCooldownShown(
      [
        state({
          popupId: 'POP-006',
          lastShownAt: new Date(now.getTime() - 2 * H),
        }),
      ],
      items,
    );
    const cool = { ...ctx, cooldownH: 24, lastCooldownShownAt: last };
    for (const item of [offer, event, screen]) {
      expect(popupBlock(item, undefined, cool)).toBe('cooldown');
    }
    // ...but not for Battle Pass.
    expect(popupBlock(bp, undefined, cool)).toBeNull();
    // An event popup starts it too.
    expect(lastCooldownShown([state({ popupId: 'POP-005' })], items)).toEqual(
      state().lastShownAt,
    );
    // The caps still apply on top once the cooldown is over.
    const capped = popupItem({
      id: 'POP-007',
      target: { kind: 'event', ref: 'EV-002' },
      per_day: 1,
    });
    expect(popupBlock(capped, state({ dayCount: 1 }), ctx)).toBe('per_day');
  });

  it('applies the optional per-day and per-window caps', () => {
    const item = popupItem({ cooldown_h: 0, per_day: 2, per_window: 3 });
    expect(popupBlock(item, state({ dayCount: 2 }), ctx)).toBe('per_day');
    expect(
      popupBlock(item, state({ dayCount: 5, dayKey: '2026-12-09' }), ctx),
    ).toBeNull();
    expect(popupBlock(item, state({ windowCount: 3 }), ctx)).toBe('per_window');
    // A new window (the admin moved its start) counts from zero.
    expect(
      popupBlock(
        item,
        state({ windowCount: 3, windowFrom: new Date('2025-01-01') }),
        ctx,
      ),
    ).toBeNull();
  });

  it('keeps offer and drop popups back until Match 15; the Battle Pass is exempt (Onboarding R4)', () => {
    const early = { ...ctx, completedMatches: 14 };
    for (const kind of ['offer', 'drop'] as const) {
      const item = popupItem({ target: { kind, ref: 'BND-001' } });
      expect(popupBlock(item, undefined, early)).toBe('matches');
      expect(
        popupBlock(item, undefined, { ...ctx, completedMatches: 15 }),
      ).toBeNull();
    }
    const bp = popupItem({ target: { kind: 'battle_pass', ref: null } });
    expect(popupBlock(bp, undefined, early)).toBeNull();
  });
});

describe('LobbyPopupService', () => {
  let config: RemoteConfigService;
  let clock: ClockService;
  let states: InMemoryPopupStates;
  let service: LobbyPopupService;
  let completedMatches = 20;
  let now = new Date('2026-12-10T12:00:00.000Z');

  const setItems = async (items: PopupItem[]) => {
    const { version } = await config.getActive('popups', { fresh: true });
    await config.createDraft('popups', { max_per_session: 1, items });
    await config.activate('popups', version + 1);
  };

  beforeEach(async () => {
    clock = new ClockService();
    jest.spyOn(clock, 'now').mockImplementation(() => now);
    const redis = fakeRedis();
    config = new RemoteConfigService(
      new InMemoryConfigEntries() as never,
      new InMemoryConfigSnapshots() as never,
      redis.service as never,
      redis.client as never,
      { record: async () => undefined } as never,
      clock,
    );
    await config.onModuleInit();
    states = new InMemoryPopupStates();
    completedMatches = 20;
    now = new Date('2026-12-10T12:00:00.000Z');
    service = new LobbyPopupService(
      config,
      clock,
      {
        findLeanById: async () => ({ completedMatches }),
      } as never,
      states as never,
    );
    service.onModuleInit();
  });

  it('rejects a popup window that crosses a season boundary (ADM-07)', async () => {
    // Defaults: Season 1 = 2026-12, Season 2 starts 2027-01 (Asia/Riyadh).
    await expect(
      setItems([
        popupItem({
          window: {
            from: '2026-12-20T00:00:00.000Z',
            to: '2027-01-05T00:00:00.000Z',
          },
        }),
      ]),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      setItems([
        popupItem({
          window: {
            from: '2026-12-05T00:00:00.000Z',
            to: '2026-12-31T20:00:00.000Z',
          },
        }),
      ]),
    ).resolves.toBeUndefined();
  });

  it('serves eligible popups in priority order and records an impression once', async () => {
    const window = DEC;
    await setItems([
      popupItem({
        id: 'POP-001',
        priority: 2,
        window,
        target: { kind: 'offer', ref: 'BND-001' },
      }),
      popupItem({ id: 'POP-002', priority: 1, window, platforms: ['ios'] }),
      popupItem({
        id: 'POP-003',
        priority: 1,
        window,
        target: { kind: 'drop', ref: 'DRP-001' },
      }),
    ]);
    const client = { platform: 'android' as const, lang: Language.ENGLISH };

    const first = await service.eligible(USER, client);
    expect(first.data.max_per_session).toBe(1);
    expect(first.data.items.map((p) => p.id)).toEqual(['POP-003', 'POP-001']);

    const shown = await service.shown(USER, 'POP-003', 'imp-1');
    expect(shown.data).toEqual({
      id: 'POP-003',
      shown_at: now.toISOString(),
      cooldown_ends_at: new Date(now.getTime() + 24 * H).toISOString(),
      replay: false,
    });
    // Replay of the same impression: same answer, not counted again.
    const replay = await service.shown(USER, 'POP-003', 'imp-1');
    expect(replay.data).toMatchObject({
      shown_at: now.toISOString(),
      replay: true,
    });
    expect(states.rows[0].dayCount).toBe(1);

    // Row 14: a drop popup shown → the offer popup waits 24 h too.
    const after = await service.eligible(USER, client);
    expect(after.data.items.map((p) => p.id)).toEqual([]);
    await expect(
      service.shown(USER, 'POP-001', 'imp-2'),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      service.shown(USER, 'POP-003', 'imp-3'),
    ).rejects.toBeInstanceOf(ConflictException);

    // 24 h later both are back.
    now = new Date(now.getTime() + 24 * H);
    const nextDay = await service.eligible(USER, client);
    expect(nextDay.data.items.map((p) => p.id)).toEqual(['POP-003', 'POP-001']);
  });

  it('Ashish row 14: a Battle Pass popup still shows inside the cooldown; still 1 popup per session; the admin hours apply', async () => {
    await config.createDraft('popups', {
      max_per_session: 1,
      cooldown_h: 6,
      items: [
        popupItem({
          id: 'POP-001',
          window: DEC,
          target: { kind: 'offer', ref: 'BND-001' },
        }),
        popupItem({
          id: 'POP-002',
          window: DEC,
          target: { kind: 'battle_pass', ref: null },
        }),
      ],
    });
    const { version } = await config.getActive('popups', { fresh: true });
    await config.activate('popups', version + 1);
    const client = { lang: Language.ENGLISH };

    await service.shown(USER, 'POP-001', 'imp-1');
    const inside = await service.eligible(USER, client);
    expect(inside.data.max_per_session).toBe(1);
    expect(inside.data.items.map((p) => p.id)).toEqual(['POP-002']);
    const bp = await service.shown(USER, 'POP-002', 'imp-2');
    // No cooldown for the Battle Pass popup.
    expect(bp.data.cooldown_ends_at).toBe(bp.data.shown_at);

    // The global hours (6) decide, not the per-popup 24.
    now = new Date(now.getTime() + 6 * H);
    const later = await service.eligible(USER, client);
    expect(later.data.items.map((p) => p.id)).toContain('POP-001');
  });

  it('hides offer popups before Match 15', async () => {
    await setItems([
      popupItem({ window: DEC, target: { kind: 'offer', ref: 'BND-001' } }),
    ]);
    completedMatches = 3;
    const res = await service.eligible(USER, { lang: Language.ENGLISH });
    expect(res.data.items).toEqual([]);
    await expect(service.shown(USER, 'POP-001', 'imp-1')).rejects.toThrow(
      ConflictException,
    );
  });

  it('refuses a popup that is unknown (404) or not live (409)', async () => {
    await setItems([
      popupItem({
        window: {
          from: '2026-12-20T00:00:00.000Z',
          to: '2026-12-21T00:00:00.000Z',
        },
      }),
    ]);
    await expect(service.shown(USER, 'POP-999', 'imp-1')).rejects.toThrow(
      NotFoundException,
    );
    await expect(service.shown(USER, 'POP-001', 'imp-1')).rejects.toThrow(
      ConflictException,
    );
  });

  it('serves Arabic text when filled, English otherwise', async () => {
    await setItems([
      popupItem({
        window: DEC,
        title: { en: 'Cup', ar: 'كأس' },
        body: { en: 'B', ar: null },
      }),
    ]);
    const res = await service.eligible(USER, { lang: Language.ARABIC });
    expect(res.data.items[0]).toMatchObject({ title: 'كأس', body: 'B' });
  });
});

describe('BF34b #5 popup audience by segment (ADM-07 / ADM-27)', () => {
  const now = new Date('2026-12-10T12:00:00.000Z');
  async function build(members: Record<string, boolean>, withSegments = true) {
    const clock = new ClockService();
    jest.spyOn(clock, 'now').mockImplementation(() => now);
    const redis = fakeRedis();
    const config = new RemoteConfigService(
      new InMemoryConfigEntries() as never,
      new InMemoryConfigSnapshots() as never,
      redis.service as never,
      redis.client as never,
      { record: async () => undefined } as never,
      clock,
    );
    await config.onModuleInit();
    const segments = {
      isInSegment: jest.fn(async (id: string) => members[id] ?? false),
    };
    const service = new LobbyPopupService(
      config,
      clock,
      { findLeanById: async () => ({ completedMatches: 20 }) } as never,
      new InMemoryPopupStates() as never,
      withSegments ? (segments as never) : undefined,
    );
    service.onModuleInit();
    const { version } = await config.getActive('popups', { fresh: true });
    await config.createDraft('popups', {
      max_per_session: 1,
      items: [
        popupItem({ id: 'POP-001', window: DEC }),
        popupItem({ id: 'POP-002', window: DEC, audience: 'SG-01' }),
        popupItem({ id: 'POP-003', window: DEC, audience: 'SG-06' }),
      ],
    });
    await config.activate('popups', version + 1);
    return { service, config, segments };
  }

  it('accepts "all" or an available segment; refuses unknown or not-yet segments', async () => {
    const { config } = await build({});
    const draft = (audience: string) =>
      config.createDraft('popups', {
        max_per_session: 1,
        items: [popupItem({ window: DEC, audience: audience as never })],
      });
    await expect(draft('SG-03')).resolves.toBeDefined();
    await expect(draft('SG-04')).rejects.toBeInstanceOf(BadRequestException);
    await expect(draft('SG-99')).rejects.toBeInstanceOf(BadRequestException);
    await expect(draft('vip')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('serves a segment popup only to members; each segment checked once', async () => {
    const { service, segments } = await build({
      'SG-01': true,
      'SG-06': false,
    });
    const res = await service.eligible(USER, { lang: Language.ENGLISH });
    expect(res.data.items.map((i) => i.id).sort()).toEqual([
      'POP-001',
      'POP-002',
    ]);
    expect(segments.isInSegment).toHaveBeenCalledTimes(2);
    expect(segments.isInSegment).toHaveBeenCalledWith('SG-01', USER);

    await expect(service.shown(USER, 'POP-003', 'imp-1')).rejects.toMatchObject(
      {
        response: { code: 'POPUP_NOT_ELIGIBLE', reason: 'audience' },
      },
    );
    await expect(
      service.shown(USER, 'POP-002', 'imp-2'),
    ).resolves.toBeDefined();
  });

  it('no segment resolver: segment popups stay hidden', async () => {
    const { service } = await build({ 'SG-01': true }, false);
    const res = await service.eligible(USER, { lang: Language.ENGLISH });
    expect(res.data.items.map((i) => i.id)).toEqual(['POP-001']);
  });
});
