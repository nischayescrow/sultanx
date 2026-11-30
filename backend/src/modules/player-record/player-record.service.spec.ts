import { HttpException } from '@nestjs/common';
import { PlayerRecordService } from './player-record.service';
import { DevicePlatform, UserAccStatus } from '../user/schemas/user.schema';

/** BF34a #10 + NEW-9 · ADM-17a/17b Player record. */
const USER = '507f1f77bcf86cd799439011';
const NOW = new Date('2026-11-30T10:00:00Z');
const CREATED = new Date('2026-10-01T09:00:00Z');
const SEEN = new Date('2026-11-29T21:00:00Z');

function query<T>(result: T) {
  const q = {
    sort: jest.fn(() => q),
    limit: jest.fn(() => q),
    lean: jest.fn(() => q),
    exec: jest.fn(async () => result),
  };
  return q;
}

describe('PlayerRecordService', () => {
  const users = { findPlayerByPlayerId: jest.fn(), nameHistory: jest.fn() };
  const providers = { findByUserId: jest.fn() };
  const wallet = {
    getBalances: jest.fn(),
    getFortune: jest.fn(),
    getLedger: jest.fn(),
  };
  const renameCards = { count: jest.fn() };
  const settings = { viewerListStatus: jest.fn() };
  const reports = { playerSummary: jest.fn() };
  const purchases = { countDocuments: jest.fn() };
  const reviewFlags = { findOne: jest.fn() };
  const subscriptions = { find: jest.fn() };
  const sessions = { findOne: jest.fn() };
  const devices = { findOne: jest.fn() };
  let svc: PlayerRecordService;

  beforeEach(() => {
    jest.clearAllMocks();
    svc = new PlayerRecordService(
      users as never,
      providers as never,
      wallet as never,
      renameCards as never,
      settings as never,
      reports as never,
      { now: () => NOW } as never,
      purchases as never,
      reviewFlags as never,
      subscriptions as never,
      sessions as never,
      devices as never,
    );
    users.findPlayerByPlayerId.mockResolvedValue({
      _id: USER,
      playerId: '4829105736',
      firstName: 'ZainDrift',
      accStatus: UserAccStatus.ACTIVE,
      isTestAccount: false,
      createdAt: CREATED,
      primaryPlatform: DevicePlatform.ANDROID,
    });
    users.nameHistory.mockResolvedValue([
      { name: 'OldName', changedAt: SEEN, kind: 'rename' },
    ]);
    providers.findByUserId.mockResolvedValue([
      { authType: 0, status: 0 },
      { authType: 3, status: 1 },
    ]);
    wallet.getBalances.mockResolvedValue({
      data: { totalRc: 900, totalRg: 40, totalCoins: 0, totalTickets: 0 },
    });
    wallet.getFortune.mockResolvedValue(12000);
    wallet.getLedger.mockResolvedValue({
      data: [{ id: 'l1' }],
      nextCursor: 'c2',
    });
    renameCards.count.mockResolvedValue(1);
    settings.viewerListStatus.mockResolvedValue({
      appear_in_viewer_lists: true,
      source: 'config_default',
    });
    reports.playerSummary.mockResolvedValue({ open_cases: 0, recent: [] });
    purchases.countDocuments.mockResolvedValue(2);
    reviewFlags.findOne.mockReturnValue(
      query({
        status: 'open',
        reason: 'refunds_90d',
        refunds90d: 2,
        flaggedAt: SEEN,
        lastRefundAt: SEEN,
      }),
    );
    subscriptions.find.mockReturnValue(
      query([
        {
          kind: 'vip',
          productId: 'vip_monthly',
          state: 'active',
          startedAt: CREATED,
          expiresAt: NOW,
          autoRenewing: true,
        },
      ]),
    );
    sessions.findOne.mockReturnValue(query({ lastSeenAt: SEEN }));
    devices.findOne.mockReturnValue(query(null));
  });

  it('builds the ADM-17b record', async () => {
    const { data } = await svc.record('4829105736', { limit: 20 });
    expect(data.player).toEqual({
      player_id: '4829105736',
      username: 'ZainDrift',
      account_status: 'active',
      banned_at: null,
      is_test_account: false,
      created_at: CREATED.toISOString(),
      platform: 'android',
    });
    expect(data.sign_in).toEqual({ methods: ['google'] });
    expect(data.activity).toEqual({
      last_seen_at: SEEN.toISOString(),
      app_version: null,
      app_platform: null,
      app_version_seen_at: null,
      missing: ['app_version'],
    });
    expect(data.wallet).toEqual({
      balances: { rc: 900, rg: 40 },
      fortune: 12000,
      ledger: { data: [{ id: 'l1' }], next_cursor: 'c2' },
    });
    expect(wallet.getLedger).toHaveBeenCalledWith(USER, { limit: 20 });
    expect(data.refunds).toEqual({
      window_days: 90,
      rg_refunds: 2,
      review: {
        state: 'open',
        reason: 'refunds_90d',
        refunds_90d: 2,
        flagged_at: SEEN.toISOString(),
        last_refund_at: SEEN.toISOString(),
      },
    });
    const [refundFilter] = purchases.countDocuments.mock.calls[0];
    expect(refundFilter.status).toBe('refunded');
    expect(refundFilter.refundedAt.$gte).toEqual(
      new Date(NOW.getTime() - 90 * 24 * 60 * 60 * 1000),
    );
    expect(data.name_history).toEqual([
      { name: 'OldName', changed_at: SEEN.toISOString(), kind: 'rename' },
    ]);
    expect(data.rename_cards).toBe(1);
    expect(data.subscriptions).toEqual([
      {
        kind: 'vip',
        product_id: 'vip_monthly',
        state: 'active',
        started_at: CREATED.toISOString(),
        expires_at: NOW.toISOString(),
        auto_renewing: true,
      },
    ]);
    expect(data.privacy).toEqual({
      appear_in_viewer_lists: true,
      source: 'config_default',
    });
  });

  it('asks only for sign-in type and status, never provider ids or metaData', async () => {
    await svc.record('4829105736', {});
    expect(providers.findByUserId).toHaveBeenCalledWith(USER, {
      authType: 1,
      status: 1,
    });
    const [, subProjection] = subscriptions.find.mock.calls[0];
    expect(Object.keys(subProjection)).not.toContain('purchaseToken');
  });

  it('404 PLAYER_NOT_FOUND for unknown or malformed ids', async () => {
    users.findPlayerByPlayerId.mockResolvedValueOnce(null);
    for (const id of ['4829105736', '12']) {
      const err = await svc.record(id, {}).catch((e: unknown) => e);
      expect((err as HttpException).getStatus()).toBe(404);
    }
  });

  it('summary: one row per known Player ID, unknown ones left out', async () => {
    users.findPlayerByPlayerId.mockImplementation(async (id: string) =>
      id === '4829105736'
        ? {
            _id: USER,
            playerId: id,
            firstName: 'ZainDrift',
            accStatus: UserAccStatus.BLOCKED,
            createdAt: CREATED,
          }
        : null,
    );
    devices.findOne.mockReturnValue(
      query({ appVersion: '1.0.3', platform: 'android', lastSeenAt: SEEN }),
    );
    const { data } = await svc.summary([
      '4829105736',
      '4829105736',
      '9999999999',
    ]);
    expect(data).toEqual([
      {
        player_id: '4829105736',
        username: 'ZainDrift',
        account_status: 'blocked',
        created_at: CREATED.toISOString(),
        sign_in: ['google'],
        last_seen_at: SEEN.toISOString(),
        app_version: '1.0.3',
      },
    ]);
    expect(users.findPlayerByPlayerId).toHaveBeenCalledTimes(2);
  });
});
