import { HttpException } from '@nestjs/common';
import { Types } from 'mongoose';
import { ReportReason } from '../player-report/schemas/player-report.schema';
import { UserAccStatus } from '../user/schemas/user.schema';
import { DeleteAccReqStatus } from '../delete-acc-req/schema/delete-acc-req.schema';
import {
  ACCOUNT_SUSPENDED,
  ACCOUNT_NOT_ACTIVE,
  ALREADY_SUSPENDED,
  SUPPORT_TOKEN_INVALID,
  SUPPORT_TOKEN_TTL_S,
  SuspensionService,
} from './suspension.service';
import { SuspensionStatus } from './types/support.types';

/** ADM-18b Suspend and the APP-12 sign-in gate (Customer Support rules 11–15). */
const STAFF = '507f1f77bcf86cd799439001';
const CAPTAIN = '507f1f77bcf86cd799439011';
const CASE = '507f1f77bcf86cd7994390cc';
const NOW = new Date('2026-11-03T10:00:00Z');
const DAY = 24 * 60 * 60 * 1000;

const codeOf = async (p: Promise<unknown>) =>
  p.then(
    () => undefined,
    (e: unknown) =>
      e instanceof HttpException
        ? (e.getResponse() as { code?: string }).code
        : 'not-http',
  );

const suspension = (over: Record<string, unknown> = {}) => ({
  _id: new Types.ObjectId(),
  caseNo: 'SX-BAN-30001',
  userId: new Types.ObjectId(CAPTAIN),
  reason: ReportReason.CHEATING,
  caseId: new Types.ObjectId(CASE),
  startsAt: NOW,
  endsAt: new Date(NOW.getTime() + 7 * DAY),
  durationDays: 7,
  status: SuspensionStatus.ACTIVE,
  appealTicketId: null,
  ...over,
});

describe('SuspensionService', () => {
  const repo = {
    create: jest.fn(),
    active: jest.fn(),
    findById: jest.fn(),
    history: jest.fn(),
    close: jest.fn(),
    claimAppeal: jest.fn(),
    due: jest.fn(),
    deleteById: jest.fn(),
  };
  const tickets = { nextNumber: jest.fn(), findAppealOf: jest.fn() };
  const users = {
    updateById: jest.fn(),
    findUserByPlayerId: jest.fn(),
    findPlayerByPlayerId: jest.fn(),
    findBlockState: jest.fn(),
  };
  const auth = { revokeSession: jest.fn() };
  const reports = { openCase: jest.fn(), closeAsSuspended: jest.fn() };
  const deletes = { findOpenByUserId: jest.fn() };
  const store = new Map<string, string>();
  const redis = {
    set: jest.fn(async (k: string, v: unknown) => {
      store.set(k, JSON.stringify(v));
      return 'OK';
    }),
    get: jest.fn(async (k: string) => store.get(k) ?? null),
  };
  const clock = { now: () => NOW };
  let svc: SuspensionService;

  beforeEach(() => {
    jest.clearAllMocks();
    store.clear();
    svc = new SuspensionService(
      repo as never,
      tickets as never,
      users as never,
      auth as never,
      reports as never,
      deletes as never,
      redis as never,
      clock as never,
    );
    reports.openCase.mockResolvedValue({
      reportedId: CAPTAIN,
      reason: ReportReason.CHEATING,
    });
    tickets.nextNumber.mockResolvedValue(30001);
    repo.active.mockResolvedValue(null);
    repo.create.mockImplementation(async (a: Record<string, unknown>) =>
      suspension({
        endsAt: a.endsAt,
        durationDays: a.durationDays,
        caseNo: a.caseNo,
      }),
    );
    deletes.findOpenByUserId.mockResolvedValue(null);
    // An ordinary player, not banned in DriftGameAdmin.
    users.findBlockState.mockResolvedValue({
      accStatus: UserAccStatus.ACTIVE,
      bannedAt: null,
    });
    // `lift` re-reads its row: still active unless a test says otherwise.
    repo.findById.mockImplementation(async (id: Types.ObjectId) =>
      suspension({ _id: id }),
    );
  });

  describe('suspendFromCase (ADM-18b Suspend)', () => {
    it('closes the case, blocks the account, ends its session', async () => {
      const res = await svc.suspendFromCase(CASE, STAFF, {
        permanent: false,
        duration_days: 7,
        note: ' aimbot ',
      });
      expect(reports.closeAsSuspended).toHaveBeenCalledWith(
        CASE,
        STAFF,
        'aimbot',
      );
      expect(repo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          caseNo: 'SX-BAN-30001',
          userId: CAPTAIN,
          reason: ReportReason.CHEATING,
          endsAt: new Date(NOW.getTime() + 7 * DAY),
          durationDays: 7,
        }),
      );
      expect(users.updateById).toHaveBeenCalledWith(
        CAPTAIN,
        expect.objectContaining({ accStatus: UserAccStatus.BLOCKED }),
      );
      expect(auth.revokeSession).toHaveBeenCalledWith(CAPTAIN);
      expect(res.data).toMatchObject({
        case_no: 'SX-BAN-30001',
        duration_days: 7,
        can_appeal: true,
        appeal: null,
      });
    });

    it('a permanent suspension has no end', async () => {
      await svc.suspendFromCase(CASE, STAFF, { permanent: true });
      expect(repo.create).toHaveBeenCalledWith(
        expect.objectContaining({ endsAt: null, durationDays: null }),
      );
    });

    it('creates the suspension before it blocks the account and closes the case', async () => {
      await svc.suspendFromCase(CASE, STAFF, { permanent: true });
      const created = repo.create.mock.invocationCallOrder[0];
      expect(users.updateById.mock.invocationCallOrder[0]).toBeGreaterThan(
        created,
      );
      expect(
        reports.closeAsSuspended.mock.invocationCallOrder[0],
      ).toBeGreaterThan(users.updateById.mock.invocationCallOrder[0]);
    });

    it.each([
      ['banned in DriftGameAdmin', { accStatus: 0, bannedAt: NOW }],
      ['blocked (deletion)', { accStatus: 0, bannedAt: null }],
      ['a staff account', { accStatus: 1, bannedAt: null, role: 7 }],
      ['gone', null],
    ])(
      'refuses an account that is %s, writing nothing',
      async (_label, state) => {
        users.findBlockState.mockResolvedValue(state);
        expect(
          await codeOf(svc.suspendFromCase(CASE, STAFF, { permanent: true })),
        ).toBe(ACCOUNT_NOT_ACTIVE);
        expect(repo.create).not.toHaveBeenCalled();
        expect(users.updateById).not.toHaveBeenCalled();
        expect(reports.closeAsSuspended).not.toHaveBeenCalled();
      },
    );

    it('case closed meanwhile → the suspension and the block are undone', async () => {
      reports.closeAsSuspended.mockRejectedValueOnce(new Error('closed'));
      await expect(
        svc.suspendFromCase(CASE, STAFF, { permanent: true }),
      ).rejects.toThrow('closed');
      expect(repo.deleteById).toHaveBeenCalledTimes(1);
      expect(users.updateById).toHaveBeenLastCalledWith(CAPTAIN, {
        accStatus: UserAccStatus.ACTIVE,
      });
    });

    it('account write fails → the suspension is removed, the case stays open', async () => {
      users.updateById.mockRejectedValueOnce(new Error('users down'));
      await expect(
        svc.suspendFromCase(CASE, STAFF, { permanent: true }),
      ).rejects.toThrow('users down');
      expect(repo.deleteById).toHaveBeenCalledTimes(1);
      expect(reports.closeAsSuspended).not.toHaveBeenCalled();
      expect(users.updateById).toHaveBeenCalledTimes(1);
    });

    it('refuses an account that is already suspended, leaving the case open', async () => {
      repo.active.mockResolvedValue(suspension());
      expect(
        await codeOf(svc.suspendFromCase(CASE, STAFF, { permanent: true })),
      ).toBe(ALREADY_SUSPENDED);
      expect(reports.closeAsSuspended).not.toHaveBeenCalled();
      expect(users.updateById).not.toHaveBeenCalled();
    });
  });

  describe('signInRefusal (APP-12)', () => {
    it('is null for an account blocked for another reason (deletion)', async () => {
      expect(await svc.signInRefusal(CAPTAIN)).toBeNull();
    });

    it('returns reason, length, case and a support token while suspended', async () => {
      repo.active.mockResolvedValue(suspension());
      const res = await svc.signInRefusal(CAPTAIN);
      expect(res).toMatchObject({
        code: ACCOUNT_SUSPENDED,
        suspension: {
          reason: ReportReason.CHEATING,
          duration_days: 7,
          case_no: 'SX-BAN-30001',
          can_appeal: true,
        },
      });
      const token = (res as { support_token: string }).support_token;
      expect(token.length).toBeGreaterThanOrEqual(32);
      expect(redis.set).toHaveBeenCalledWith(
        expect.stringMatching(/^support_token:[0-9a-f]{64}$/),
        CAPTAIN,
        SUPPORT_TOKEN_TTL_S,
      );
      // The raw token is never the Redis key.
      expect([...store.keys()].some((k) => k.includes(token))).toBe(false);
    });

    it('lifts a temporary suspension that ran out and lets sign-in go on', async () => {
      const row = suspension({ endsAt: new Date(NOW.getTime() - 1) });
      repo.active.mockResolvedValue(row);
      repo.close.mockResolvedValue({ ...row, status: SuspensionStatus.ENDED });
      expect(await svc.signInRefusal(CAPTAIN)).toBe('lifted');
      expect(repo.close).toHaveBeenCalledWith(
        row._id,
        SuspensionStatus.ENDED,
        NOW,
      );
      expect(users.updateById).toHaveBeenCalledWith(CAPTAIN, {
        accStatus: UserAccStatus.ACTIVE,
      });
    });

    it('a permanent suspension never runs out', async () => {
      repo.active.mockResolvedValue(
        suspension({ endsAt: null, durationDays: null }),
      );
      const res = await svc.signInRefusal(CAPTAIN);
      expect(res).toMatchObject({
        suspension: { ends_at: null, duration_days: null },
      });
    });

    it('shows the appeal once it is used (rule 15)', async () => {
      const ticketId = new Types.ObjectId();
      repo.active.mockResolvedValue(suspension({ appealTicketId: ticketId }));
      tickets.findAppealOf.mockResolvedValue({
        ticketNo: 'SX-BAN-30001',
        status: 'in_review',
      });
      const res = await svc.signInRefusal(CAPTAIN);
      expect(res).toMatchObject({
        suspension: {
          can_appeal: false,
          appeal: { ticket_no: 'SX-BAN-30001', status: 'in_review' },
        },
      });
    });
  });

  describe('fromToken', () => {
    it('maps a live token to the suspended Captain', async () => {
      repo.active.mockResolvedValue(suspension());
      const refusal = (await svc.signInRefusal(CAPTAIN)) as {
        support_token: string;
      };
      const res = await svc.fromToken(refusal.support_token);
      expect(res.userId).toBe(CAPTAIN);
    });

    it.each([
      ['no token', undefined],
      ['an unknown token', 'nope'],
    ])('refuses %s', async (_label, token) => {
      expect(await codeOf(svc.fromToken(token))).toBe(SUPPORT_TOKEN_INVALID);
    });

    it('refuses once the suspension is over', async () => {
      repo.active.mockResolvedValueOnce(suspension());
      const refusal = (await svc.signInRefusal(CAPTAIN)) as {
        support_token: string;
      };
      repo.active.mockResolvedValue(null);
      expect(await codeOf(svc.fromToken(refusal.support_token))).toBe(
        SUPPORT_TOKEN_INVALID,
      );
    });
  });

  describe('lift', () => {
    it('keeps an account whose purge is under way blocked', async () => {
      const row = suspension();
      repo.close.mockResolvedValue({
        ...row,
        status: SuspensionStatus.REVERSED,
      });
      deletes.findOpenByUserId.mockResolvedValue({
        status: DeleteAccReqStatus.DELETING,
      });
      expect(await svc.lift(row as never, SuspensionStatus.REVERSED)).toBe(
        false,
      );
      expect(users.updateById).not.toHaveBeenCalled();
    });

    it('does nothing when the suspension already ended', async () => {
      repo.findById.mockResolvedValue(
        suspension({ status: SuspensionStatus.ENDED }),
      );
      expect(
        await svc.lift(suspension() as never, SuspensionStatus.ENDED),
      ).toBe(false);
      expect(users.updateById).not.toHaveBeenCalled();
      expect(repo.close).not.toHaveBeenCalled();
    });

    it.each([
      ['banned in DriftGameAdmin meanwhile', { accStatus: 0, bannedAt: NOW }],
      ['a staff account', { accStatus: 0, bannedAt: null, role: 1 }],
    ])(
      'an account %s stays blocked; the suspension still ends',
      async (_label, state) => {
        const row = suspension();
        users.findBlockState.mockResolvedValue(state);
        repo.close.mockResolvedValue({
          ...row,
          status: SuspensionStatus.ENDED,
        });
        expect(await svc.lift(row as never, SuspensionStatus.ENDED)).toBe(
          false,
        );
        expect(users.updateById).not.toHaveBeenCalled();
        expect(repo.close).toHaveBeenCalledWith(
          row._id,
          SuspensionStatus.ENDED,
          NOW,
        );
      },
    );

    it('a banned account is not let in at sign-in when its suspension ran out', async () => {
      const row = suspension({ endsAt: new Date(NOW.getTime() - 1) });
      repo.active.mockResolvedValue(row);
      repo.close.mockResolvedValue({ ...row, status: SuspensionStatus.ENDED });
      users.findBlockState.mockResolvedValue({
        accStatus: UserAccStatus.BLOCKED,
        bannedAt: NOW,
      });
      expect(await svc.signInRefusal(CAPTAIN)).toBeNull();
      expect(users.updateById).not.toHaveBeenCalled();
    });

    it('writes the account before closing the suspension (a failure retries)', async () => {
      const row = suspension();
      users.updateById.mockRejectedValueOnce(new Error('users down'));
      await expect(
        svc.lift(row as never, SuspensionStatus.ENDED),
      ).rejects.toThrow('users down');
      expect(repo.close).not.toHaveBeenCalled();
    });

    it('history finds a Captain who is suspended right now (ADM-17b)', async () => {
      users.findPlayerByPlayerId.mockResolvedValue({
        _id: new Types.ObjectId(CAPTAIN),
        firstName: 'Ali',
      });
      repo.history.mockResolvedValue([suspension()]);
      const res = await svc.historyOfPlayer('1000000001');
      expect(users.findPlayerByPlayerId).toHaveBeenCalled();
      expect(users.findUserByPlayerId).not.toHaveBeenCalled();
      expect(res.data.suspensions).toHaveLength(1);
    });

    it('liftDue ends every suspension past its length', async () => {
      const a = suspension();
      const b = suspension({ userId: new Types.ObjectId() });
      repo.due.mockResolvedValue([a, b]);
      repo.close.mockImplementation(async () => ({}));
      expect(await svc.liftDue()).toBe(2);
      expect(users.updateById).toHaveBeenCalledTimes(2);
    });
  });
});
