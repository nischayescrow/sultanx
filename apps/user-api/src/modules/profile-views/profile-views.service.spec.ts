import { ProfileViewsService } from './profile-views.service';
import type { ViewDay, VipTerm } from './profile-views.rules';

const DAY = 86_400_000;
const NOW = new Date('2027-01-20T12:00:00Z');
const ago = (days: number) => new Date(NOW.getTime() - days * DAY);
const OWNER = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const VIEWER = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const OTHER = 'cccccccccccccccccccccccc';
const vip = (startDaysAgo = 60): VipTerm => ({
  startedAt: ago(startDaysAgo),
  expiresAt: ago(-10),
  entitled: true,
  void: false,
});

function setup(o: {
  terms?: VipTerm[];
  days?: ViewDay[];
  picks?: Record<string, boolean | null>;
  countries?: Record<string, string | null>;
  byMarket?: Record<string, boolean>;
  blocked?: string[];
  owner?: { userId: string; storeCountry: string | null } | null;
}) {
  const repo = {
    captainByPlayerId: jest.fn(async () =>
      o.owner === undefined ? { userId: OWNER, storeCountry: 'EG' } : o.owner,
    ),
    vipTerms: jest.fn(async () => o.terms ?? []),
    record: jest.fn(async () => true),
    listForOwner: jest.fn(async () => o.days ?? []),
    deleteOwnerRows: jest.fn(async () => 0),
    deleteByUserId: jest.fn(async () => undefined),
    viewerListPicks: jest.fn(
      async (ids: string[]) =>
        new Map(ids.map((id) => [id, o.picks?.[id] ?? null])),
    ),
    storeCountries: jest.fn(
      async (ids: string[]) =>
        new Map(ids.map((id) => [id, o.countries?.[id] ?? null])),
    ),
  };
  const clock = { now: () => NOW, dayKey: () => '2027-01-20' };
  const config = {
    get: jest.fn(async () => ({
      viewer_list_default: null,
      viewer_list_default_by_market: o.byMarket,
    })),
  };
  const cards = {
    cards: jest.fn(
      async (_v: string, ids: string[]) =>
        new Map(
          ids.map((id) => [
            id,
            { card: { player_id: `p-${id.slice(0, 3)}` }, raw: {} },
          ]),
        ),
    ),
  };
  const blocks = { listBlocked: jest.fn(async () => o.blocked ?? []) };
  const service = new ProfileViewsService(
    repo as never,
    clock as never,
    config as never,
    cards as never,
    blocks as never,
  );
  return { service, repo, cards };
}

describe('ProfileViewsService (BF24, SOC-05)', () => {
  describe('record', () => {
    it('logs a view of a VIP member on the Riyadh day', async () => {
      const { service, repo } = setup({ terms: [vip()] });
      await service.record(VIEWER, '1234567890', 'garage');
      expect(repo.record).toHaveBeenCalledWith(
        OWNER,
        VIEWER,
        '2027-01-20',
        'garage',
        NOW,
      );
    });

    it('nothing is kept for a non-member, a self view or an unknown Player ID (#16)', async () => {
      const a = setup({ terms: [] });
      await a.service.record(VIEWER, '1234567890', 'profile');
      expect(a.repo.record).not.toHaveBeenCalled();

      const b = setup({ terms: [vip()] });
      await b.service.record(OWNER, '1234567890', 'profile');
      expect(b.repo.record).not.toHaveBeenCalled();

      const c = setup({ terms: [vip()], owner: null });
      await c.service.record(VIEWER, '0000000000', 'profile');
      expect(c.repo.record).not.toHaveBeenCalled();
    });

    it('a viewer who opted out is not logged (#17), by pick or market default', async () => {
      const a = setup({ terms: [vip()], picks: { [VIEWER]: false } });
      await a.service.record(VIEWER, '1234567890', 'profile');
      expect(a.repo.record).not.toHaveBeenCalled();

      const b = setup({
        terms: [vip()],
        countries: { [VIEWER]: 'EG' },
        byMarket: { EG: false },
      });
      await b.service.record(VIEWER, '1234567890', 'profile');
      expect(b.repo.record).not.toHaveBeenCalled();

      const c = setup({
        terms: [vip()],
        picks: { [VIEWER]: true },
        countries: { [VIEWER]: 'EG' },
        byMarket: { EG: false },
      });
      await c.service.record(VIEWER, '1234567890', 'profile');
      expect(c.repo.record).toHaveBeenCalled();
    });
  });

  describe('viewers', () => {
    it('SOC-05b: never a member, empty', async () => {
      const { service, repo } = setup({ terms: [] });
      const v = await service.viewers(OWNER);
      expect(v).toMatchObject({
        state: 'not_member',
        totals: null,
        viewers: [],
      });
      expect(repo.listForOwner).not.toHaveBeenCalled();
    });

    it('SOC-05c: lapsed, the list from the membership is deleted (#18)', async () => {
      const { service, repo } = setup({
        terms: [{ ...vip(), expiresAt: ago(1), entitled: false }],
      });
      const v = await service.viewers(OWNER);
      expect(v.state).toBe('lapsed');
      expect(v.viewers).toEqual([]);
      expect(repo.deleteOwnerRows).toHaveBeenCalledWith(OWNER);
    });

    it('SOC-05a: counts, newest first, cards, totals; opted-out and blocked viewers hidden', async () => {
      const { service, repo, cards } = setup({
        terms: [vip(10)],
        days: [
          { viewerId: VIEWER, profile: true, garage: true, lastAt: ago(1) },
          { viewerId: VIEWER, profile: true, garage: false, lastAt: ago(3) },
          { viewerId: OTHER, profile: true, garage: false, lastAt: ago(0.1) },
          {
            viewerId: 'dddddddddddddddddddddddd',
            profile: true,
            garage: false,
            lastAt: ago(2),
          },
          {
            viewerId: 'eeeeeeeeeeeeeeeeeeeeeeee',
            profile: false,
            garage: true,
            lastAt: ago(2),
          },
        ],
        picks: { dddddddddddddddddddddddd: false },
        blocked: ['eeeeeeeeeeeeeeeeeeeeeeee'],
      });
      const v = await service.viewers(OWNER);
      expect(v.state).toBe('member');
      expect(v.since).toBe(ago(10).toISOString());
      expect(repo.deleteOwnerRows).toHaveBeenCalledWith(OWNER, ago(10));
      expect(repo.listForOwner).toHaveBeenCalledWith(OWNER, ago(10));
      expect(v.viewers.map((r) => r.player.player_id)).toEqual([
        'p-ccc',
        'p-bbb',
      ]);
      expect(v.viewers[1]).toMatchObject({
        profile_views: 2,
        garage_views: 1,
        views: 3,
        what: 'both',
        last_at: ago(1).toISOString(),
      });
      expect(v.totals).toEqual({
        viewers: 2,
        profile_views: 3,
        garage_views: 1,
      });
      expect(cards.cards).toHaveBeenCalledWith(OWNER, [OTHER, VIEWER]);
    });

    it('a viewer whose account is gone has no card and is left out', async () => {
      const { service, cards } = setup({
        terms: [vip()],
        days: [
          { viewerId: VIEWER, profile: true, garage: false, lastAt: ago(1) },
        ],
      });
      cards.cards.mockResolvedValueOnce(new Map());
      const v = await service.viewers(OWNER);
      expect(v.viewers).toEqual([]);
    });
  });
});
