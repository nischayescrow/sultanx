import { HttpException } from '@nestjs/common';
import type { GameApiService } from '@/modules/game-api/game-api.service';
import type { UserService } from '@/modules/user/user.service';
import { GameConfigService } from './game-config.service';
import { assertRankStartFixed, rankStartIssues } from './rank-soft-reset';
import type { ConfigVersionView } from './types/game-config.types';

const AUTH = 'Bearer staff-token';
const call = { authorization: AUTH, reason: 'test' };

const version = (over: Partial<ConfigVersionView>): ConfigVersionView => ({
  key: 'flags',
  version: 2,
  status: 'draft',
  payload: { a: true },
  created_by: 'u1',
  created_at: '2026-10-22T08:00:00.000Z',
  activated_by: null,
  activated_at: null,
  retired_at: null,
  reason: 'test',
  approved_by: null,
  approved_at: null,
  approval_reason: null,
  approval_required: null,
  ...over,
});

function setup(versions: Record<number, ConfigVersionView> = {}) {
  const get = jest.fn(async (path: string, auth?: string) => {
    expect(auth).toBe(path === '/config/client' ? undefined : AUTH);
    if (path === '/config/admin') {
      return {
        data: [
          {
            key: 'flags',
            description: 'Client feature flags',
            editors: ['ADMIN', 'LIVE_OPS'],
            approval_rules: false,
            active_version: 1,
            drafts: 1,
          },
        ],
      };
    }
    const m = path.match(/\/versions\/(\d+)$/);
    if (m) return { data: versions[Number(m[1])] };
    if (path.endsWith('/history?limit=50')) {
      return { data: Object.values(versions), total: 1 };
    }
    if (path === '/config/client') {
      return {
        data: {
          seasons: {
            current_season_id: 1,
            list: [
              { id: 1, starts_at: '2026-11-30T21:00:00.000Z', ends_at: 'x' },
              { id: 2, starts_at: '2026-12-31T21:00:00.000Z', ends_at: 'y' },
            ],
          },
        },
      };
    }
    return { data: { active: version({ status: 'active', version: 1 }) } };
  });
  const post = jest.fn(async (path: string) => ({
    data: version({ key: 'flags', version: 3 }),
    path,
  }));
  const game = { get, post } as unknown as GameApiService;
  const users = {
    findBriefByIds: jest.fn(async () => [
      { id: 'u1', firstName: 'Bilkesh', lastName: '', playerId: '1' },
    ]),
  } as unknown as UserService;
  return { service: new GameConfigService(game, users), get, post };
}

describe('GameConfigService (admin → DriftGame T35)', () => {
  it('lists keys and history with staff names, forwarding the caller token', async () => {
    const { service } = setup({ 2: version({}) });
    const keys = await service.listKeys(call);
    expect(keys.data[0]).toMatchObject({
      key: 'flags',
      editors: ['ADMIN', 'LIVE_OPS'],
      activeVersion: 1,
      readOnly: false,
    });
    const detail = await service.getKey('flags', call);
    expect(detail.data.versions[0]).toMatchObject({
      version: 2,
      createdBy: 'Bilkesh',
      approvalRequired: null,
    });
  });

  it('BF68 B2: the history carries the live version a draft was made from (baseVersion), null when not stored', async () => {
    const { service } = setup({
      2: version({ base_version: 4 }),
      3: version({ version: 3 }),
    });
    const detail = await service.getKey('flags', call);
    expect(detail.data.versions.map((v) => v.baseVersion)).toEqual([4, null]);
  });

  it('drafts and approves through the game API', async () => {
    const { service, post } = setup();
    const draft = await service.createDraft('flags', { a: true }, call);
    expect(draft.data.version).toBe(3);
    expect(post).toHaveBeenCalledWith('/config/admin/flags/drafts', AUTH, {
      payload: { a: true },
      reason: 'test',
    });
    await service.approve('rank', 4, call);
    expect(post).toHaveBeenLastCalledWith(
      '/config/admin/rank/versions/4/approve',
      AUTH,
      { reason: 'test' },
    );
  });

  it('activates a draft, rolls back a retired version, skips the live one', async () => {
    const { service, post } = setup({
      2: version({ status: 'draft' }),
      1: version({ version: 1, status: 'retired' }),
      5: version({ version: 5, status: 'active' }),
    });
    await service.activate('flags', 2, call);
    expect(post).toHaveBeenLastCalledWith(
      '/config/admin/flags/versions/2/activate',
      AUTH,
      { reason: 'test' },
    );
    await service.activate('flags', 1, call);
    expect(post).toHaveBeenLastCalledWith(
      '/config/admin/flags/rollback',
      AUTH,
      {
        version: 1,
        reason: 'test',
      },
    );
    post.mockClear();
    await expect(service.activate('flags', 5, call)).resolves.toMatchObject({
      message: 'flags v5 is already live',
    });
    expect(post).not.toHaveBeenCalled();
  });

  it('BF68 B2: the live version the editor loaded goes to the game on draft, activate and rollback; none is left out', async () => {
    const { service, post } = setup({
      2: version({ status: 'draft' }),
      1: version({ version: 1, status: 'retired' }),
    });
    await service.createDraft('flags', { a: true }, call, 7);
    expect(post).toHaveBeenLastCalledWith('/config/admin/flags/drafts', AUTH, {
      payload: { a: true },
      reason: 'test',
      base_version: 7,
    });
    await service.activate('flags', 2, call, 7);
    expect(post).toHaveBeenLastCalledWith(
      '/config/admin/flags/versions/2/activate',
      AUTH,
      { reason: 'test', base_version: 7 },
    );
    await service.activate('flags', 1, call, 0);
    expect(post).toHaveBeenLastCalledWith(
      '/config/admin/flags/rollback',
      AUTH,
      {
        version: 1,
        reason: 'test',
        base_version: 0,
      },
    );
  });

  it('TC-866: refuses a moved rank start rank or sub-tier; a carry % change goes to the game (RA #21-22)', async () => {
    const gdd = {
      sultan_x: { rank: 'ameer', sub_tier: 3, carry_pct: 75 },
      malik: { rank: 'fursan', sub_tier: 3, carry_pct: 75 },
      ameer: { rank: 'saqr', sub_tier: 3, carry_pct: 75 },
      fursan: { rank: 'saqr', sub_tier: 2, carry_pct: 50 },
      saqr: { rank: 'saqr', sub_tier: 1, carry_pct: 25 },
      salik: { rank: 'salik', sub_tier: null, carry_pct: 0 },
    };
    const rank = (rows: Record<string, unknown> = {}) => ({
      streak_scope: 'session',
      soft_reset: { ...gdd, ...rows },
    });
    expect(rankStartIssues(rank())).toEqual([]);

    const { service, post } = setup({
      7: version({
        key: 'rank',
        version: 7,
        status: 'retired',
        payload: rank({ malik: { rank: 'ameer', sub_tier: 1, carry_pct: 75 } }),
      }),
    });

    // Carry % only (Fursan 50 → 40): forwarded; the game checks the rest.
    const carry = rank({
      fursan: { rank: 'saqr', sub_tier: 2, carry_pct: 40 },
    });
    await service.createDraft('rank', carry, call);
    expect(post).toHaveBeenLastCalledWith('/config/admin/rank/drafts', AUTH, {
      payload: carry,
      reason: 'test',
    });
    post.mockClear();

    // Start rank moved: 400 with the issue path, the game is never called.
    await expect(
      service.createDraft(
        'rank',
        rank({ malik: { rank: 'ameer', sub_tier: 3, carry_pct: 75 } }),
        call,
      ),
    ).rejects.toMatchObject({
      status: 400,
      response: {
        code: 'RANK_START_FIXED',
        issues: [expect.objectContaining({ path: 'soft_reset.malik.rank' })],
      },
    });
    // Sub-tier moved (Fursan → Saqr III), on validate too.
    await expect(
      service.validate(
        'rank',
        rank({ fursan: { rank: 'saqr', sub_tier: 3, carry_pct: 50 } }),
        call,
      ),
    ).rejects.toMatchObject({
      status: 400,
      response: {
        issues: [
          expect.objectContaining({ path: 'soft_reset.fursan.sub_tier' }),
        ],
      },
    });
    // Rolling back to a version with a moved start is refused as well.
    await expect(service.activate('rank', 7, call)).rejects.toMatchObject({
      status: 400,
    });
    expect(post).not.toHaveBeenCalled();

    // Other keys are not touched by the rank check.
    expect(() =>
      assertRankStartFixed('flags', rank({ malik: {} })),
    ).not.toThrow();
  });

  it('passes a game refusal through unchanged (e.g. 409 approval required)', async () => {
    const { service, post } = setup({ 2: version({}) });
    post.mockRejectedValueOnce(
      new HttpException({ code: 'CONFIG_APPROVAL_REQUIRED' }, 409),
    );
    await expect(service.activate('rank', 2, call)).rejects.toMatchObject({
      status: 409,
    });
  });

  it('reads the ADM-44 week list from the game with the caller token', async () => {
    const { service, get } = setup();
    get.mockResolvedValueOnce({
      data: [{ iso_week: '2026-W44', source: 'none' }],
    });
    const res = await service.dailyRewardWeeks(12, call);
    expect(get).toHaveBeenCalledWith('/reward/admin/weeks?count=12', AUTH);
    expect(res.data[0]).toMatchObject({ iso_week: '2026-W44', source: 'none' });
  });

  it('reads the ADM-33 exposures + SRM from the game with the caller token', async () => {
    const { service, get } = setup();
    get.mockResolvedValueOnce({
      data: { days: [], experiments: [{ exp_id: 'EX-036', srm: null }] },
    });
    const res = await service.abExposures(call);
    expect(get).toHaveBeenCalledWith('/analytics/admin/ab-exposures', AUTH);
    expect(res.data.experiments[0]).toMatchObject({ exp_id: 'EX-036' });
  });

  it('reads ADM-12 deals and forwards only the known check fields', async () => {
    const { service, get } = setup();
    get.mockResolvedValueOnce({ data: { onDeal: 1 } });
    await service.storeDeals(call);
    expect(get).toHaveBeenCalledWith('/store/admin/deals', AUTH);
    get.mockResolvedValueOnce({ data: { ok: true, checks: [] } });
    const res = await service.storeDealCheck(
      {
        item: 'UGL-005',
        instrument: 'daily_deal',
        pct: '25',
        day: '',
        evil: 'x',
      },
      call,
    );
    expect(get).toHaveBeenLastCalledWith(
      '/store/admin/deal-check?item=UGL-005&instrument=daily_deal&pct=25',
      AUTH,
    );
    expect(res.data.ok).toBe(true);
  });

  it('reads the ADM-13 retro and rests only the item ids (reason stays in the admin audit)', async () => {
    const { service, get, post } = setup();
    get.mockResolvedValueOnce({ data: { coveragePct: 96 } });
    await service.storeRetro(call);
    expect(get).toHaveBeenCalledWith('/store/admin/retro', AUTH);
    await service.storeRest(['RIM-005'], { ...call, reason: 'Friday retro' });
    expect(post).toHaveBeenLastCalledWith('/store/admin/archive', AUTH, {
      items: ['RIM-005'],
    });
  });

  it('reads the ADM-02 overview from the game with the caller token', async () => {
    const { service, get } = setup();
    get.mockResolvedValueOnce({
      data: { queues: [{ key: 'reports', open: 2 }] },
    });
    const res = await service.overview(call);
    expect(get).toHaveBeenCalledWith('/admin/overview', AUTH);
    expect(res.data.queues[0]).toMatchObject({ key: 'reports', open: 2 });
  });

  it('reads the ADM-50 leaderboard settings from the game with the caller token', async () => {
    const { service, get } = setup();
    get.mockResolvedValueOnce({
      data: { thresholds: [{ rank: 5, rxp: 200 }] },
    });
    const res = await service.leaderboardSettings(call);
    expect(get).toHaveBeenCalledWith('/leaderboard/admin/settings', AUTH);
    expect(res.data.thresholds[0]).toMatchObject({ rank: 5, rxp: 200 });
  });

  it('reads the ADM-40 item catalog from the game with the caller token', async () => {
    const { service, get } = setup();
    get.mockResolvedValueOnce({
      data: [{ itemCode: 'DEC-011', source: 'bp' }],
    });
    const res = await service.catalogItems(call);
    expect(get).toHaveBeenCalledWith('/catalog?includeHidden=true', AUTH);
    expect(res.data[0]).toMatchObject({ itemCode: 'DEC-011' });
  });

  it('returns the admin server clock as an ISO time', () => {
    const { service } = setup();
    jest.useFakeTimers().setSystemTime(new Date('2026-11-18T09:30:00.000Z'));
    try {
      expect(service.now()).toBe('2026-11-18T09:30:00.000Z');
    } finally {
      jest.useRealTimers();
    }
  });

  it('reads the next season start from the game client config', async () => {
    const { service } = setup();
    await expect(service.prosperityNextStart()).resolves.toBe(
      '2026-12-31T21:00:00.000Z',
    );
  });
});
