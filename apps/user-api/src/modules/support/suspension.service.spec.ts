import { HttpException } from '@nestjs/common';
import { requestContext } from '@/common/request-context/request-context';
import { AdminAuditService } from '@/modules/admin-audit/admin-audit.service';
import { AdminAuditOutcome } from '@/modules/admin-audit/types/admin-audit.types';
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
  statusLine,
} from './suspension.service';
import {
  AppealDecision,
  NO_CASE_BAN_REASON,
  SupportLineState,
  SuspensionStatus,
  TicketAuthor,
  TicketStatus,
} from './types/support.types';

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
  const tickets = {
    nextNumber: jest.fn(),
    findAppealOf: jest.fn(),
    latestSuspendedReport: jest.fn(),
  };
  const users = {
    updateById: jest.fn(),
    findUserByPlayerId: jest.fn(),
    findPlayerByPlayerId: jest.fn(),
    findBlockState: jest.fn(),
    blockForSuspension: jest.fn(),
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

  describe('row 33 · the decision is filed under the Captain', () => {
    const audit = { record: jest.fn() };
    const withAudit = () =>
      new SuspensionService(
        repo as never,
        tickets as never,
        {
          ...users,
          // SX-73: read after the block, so the lookup that includes blocked accounts.
          getPlayerIdByUserId: jest.fn().mockResolvedValue('4829105736'),
        } as never,
        auth as never,
        reports as never,
        deletes as never,
        redis as never,
        clock as never,
        audit as never,
      );

    it('Suspend from a case: target player:<Player ID>', async () => {
      await withAudit().suspendFromCase(CASE, STAFF, { permanent: true });
      expect(audit.record).toHaveBeenCalledWith({
        target: 'player:4829105736',
      });
    });

    // BF68 AI-012 check: the whole call, with the real audit service. The row the
    // interceptor writes for POST report-cases/:caseId/suspend carries the Captain.
    it('the audit row written for the suspend call has target player:<Player ID>', async () => {
      const repoAudit = { insert: jest.fn().mockResolvedValue(undefined) };
      const auditSvc = new AdminAuditService(repoAudit as never);
      const draft = auditSvc.newDraft({
        actorId: STAFF,
        role: 'SUPPORT',
        route: '/support/admin/report-cases/:caseId/suspend',
        method: 'POST',
        params: { caseId: CASE },
        query: null,
        ip: '10.0.0.1',
      });
      const svcReal = new SuspensionService(
        repo as never,
        tickets as never,
        {
          ...users,
          // SX-73: read after the block, so the lookup that includes blocked accounts.
          getPlayerIdByUserId: jest.fn().mockResolvedValue('4829105736'),
        } as never,
        auth as never,
        reports as never,
        deletes as never,
        redis as never,
        clock as never,
        auditSvc as never,
      );
      await requestContext.run({ adminAudit: draft }, () =>
        svcReal.suspendFromCase(CASE, STAFF, { permanent: true }),
      );
      await auditSvc.commitDraft(draft, AdminAuditOutcome.OK);
      expect(repoAudit.insert).toHaveBeenCalledTimes(1);
      expect(repoAudit.insert.mock.calls[0][0]).toMatchObject({
        target: 'player:4829105736',
        route: '/support/admin/report-cases/:caseId/suspend',
      });
    });

    // BF68 AI-012 check: an account with no Player ID (or none found) leaves the row's target empty; the suspension itself still goes through.
    it.each([
      ['no Player ID on the account', { playerId: undefined }],
      ['an empty Player ID', { playerId: '' }],
      ['the account not found', null],
    ])(
      'Suspend from a case with %s: no Captain target, suspension done',
      async (_label, lean) => {
        const svcNoId = new SuspensionService(
          repo as never,
          tickets as never,
          {
            ...users,
            getPlayerIdByUserId: jest.fn().mockResolvedValue(lean ? (lean.playerId ?? null) : null),
          } as never,
          auth as never,
          reports as never,
          deletes as never,
          redis as never,
          clock as never,
          audit as never,
        );
        audit.record.mockClear();
        const res = await svcNoId.suspendFromCase(CASE, STAFF, {
          permanent: true,
        });
        expect(res.data).toMatchObject({ case_no: 'SX-BAN-30001' });
        expect(audit.record).not.toHaveBeenCalled();
      },
    );

    it('Block (ban): target player:<Player ID>; a refused ban files none', async () => {
      users.findPlayerByPlayerId.mockResolvedValue({
        _id: new Types.ObjectId(CAPTAIN),
      });
      users.blockForSuspension.mockResolvedValue(true);
      await withAudit().banPlayer('8355720697', STAFF, {
        reason: ReportReason.HARASSMENT,
      });
      expect(audit.record).toHaveBeenCalledWith({
        target: 'player:8355720697',
      });

      audit.record.mockClear();
      repo.active.mockResolvedValue(suspension());
      await expect(
        withAudit().banPlayer('8355720697', STAFF, {
          reason: ReportReason.HARASSMENT,
        }),
      ).rejects.toBeDefined();
      expect(audit.record).not.toHaveBeenCalled();
    });
  });

  describe('banPlayer (Users → Block, rule 17)', () => {
    const PLAYER_ID = '8355720697';
    beforeEach(() => {
      users.findPlayerByPlayerId.mockResolvedValue({
        _id: new Types.ObjectId(CAPTAIN),
      });
      users.blockForSuspension.mockResolvedValue(true);
    });

    it('a ban is a case with no end date and its reason; the account is blocked, the session ended', async () => {
      const res = await svc.banPlayer(PLAYER_ID, STAFF, {
        reason: ReportReason.HARASSMENT,
        note: ' block from Users ',
      });
      expect(repo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          caseNo: 'SX-BAN-30001',
          userId: CAPTAIN,
          reason: ReportReason.HARASSMENT,
          caseId: null,
          endsAt: null,
          durationDays: null,
          createdBy: STAFF,
          note: 'block from Users',
        }),
      );
      expect(users.blockForSuspension).toHaveBeenCalledWith(CAPTAIN);
      expect(auth.revokeSession).toHaveBeenCalledWith(CAPTAIN);
      expect(res.data).toMatchObject({
        ends_at: null,
        duration_days: null,
        can_appeal: true,
      });
    });

    it('gives an older block without a case its case', async () => {
      users.findBlockState.mockResolvedValue({
        accStatus: UserAccStatus.BLOCKED,
        bannedAt: new Date('2026-10-01T00:00:00Z'),
      });
      await svc.banPlayer(PLAYER_ID, STAFF, { reason: ReportReason.CHEATING });
      expect(repo.create).toHaveBeenCalledTimes(1);
      expect(users.blockForSuspension).toHaveBeenCalledWith(CAPTAIN);
    });

    it('refuses a Captain who is already suspended, an account being deleted, and a staff / unknown id', async () => {
      repo.active.mockResolvedValueOnce(suspension());
      expect(
        await codeOf(
          svc.banPlayer(PLAYER_ID, STAFF, { reason: ReportReason.CHEATING }),
        ),
      ).toBe(ALREADY_SUSPENDED);
      deletes.findOpenByUserId.mockResolvedValueOnce({
        status: DeleteAccReqStatus.DELETING,
      });
      expect(
        await codeOf(
          svc.banPlayer(PLAYER_ID, STAFF, { reason: ReportReason.CHEATING }),
        ),
      ).toBe(ACCOUNT_NOT_ACTIVE);
      users.findPlayerByPlayerId.mockResolvedValueOnce(null);
      expect(
        await codeOf(
          svc.banPlayer(PLAYER_ID, STAFF, { reason: ReportReason.CHEATING }),
        ),
      ).toBe('PLAYER_NOT_FOUND');
      expect(
        await codeOf(
          svc.banPlayer('abc', STAFF, { reason: ReportReason.CHEATING }),
        ),
      ).toBe('PLAYER_NOT_FOUND');
      expect(repo.create).not.toHaveBeenCalled();
      expect(users.blockForSuspension).not.toHaveBeenCalled();
    });

    it('account write fails → the case is removed again', async () => {
      users.blockForSuspension.mockRejectedValueOnce(new Error('users down'));
      await expect(
        svc.banPlayer(PLAYER_ID, STAFF, { reason: ReportReason.CHEATING }),
      ).rejects.toThrow('users down');
      expect(repo.deleteById).toHaveBeenCalledTimes(1);
      expect(users.updateById).not.toHaveBeenCalled();
      expect(auth.revokeSession).not.toHaveBeenCalled();
    });
  });

  describe('supportStatus (APP-12 status line, rules 18–19)', () => {
    const at = (min: number) => new Date(NOW.getTime() + min * 60000);
    const ticket = (over: Record<string, unknown> = {}) => ({
      _id: new Types.ObjectId(),
      ticketNo: 'SX-10001',
      status: TicketStatus.OPEN,
      decision: null,
      createdAt: at(1),
      messages: [
        { from: TicketAuthor.PLAYER, text: 'please check', at: at(1) },
      ],
      ...over,
    });
    const reply = (text: string, min: number) => ({
      from: TicketAuthor.SUPPORT,
      text,
      at: at(min),
    });

    it('nothing sent yet: no lines, Report a problem open', async () => {
      tickets.latestSuspendedReport.mockResolvedValue(null);
      expect(await svc.supportStatus(suspension() as never)).toEqual({
        appeal: null,
        ticket: null,
        can_report: true,
      });
    });

    it('Sent, then In review: one open ticket blocks a second (rule 18)', async () => {
      tickets.latestSuspendedReport.mockResolvedValueOnce(ticket());
      expect(await svc.supportStatus(suspension() as never)).toMatchObject({
        ticket: {
          ticket_no: 'SX-10001',
          state: SupportLineState.SENT,
          reply: null,
        },
        can_report: false,
      });
      tickets.latestSuspendedReport.mockResolvedValueOnce(
        ticket({ status: TicketStatus.IN_REVIEW }),
      );
      expect(
        (await svc.supportStatus(suspension() as never)).ticket?.state,
      ).toBe(SupportLineState.IN_REVIEW);
    });

    it('Reply + text from the latest Support message; resolved lets a new ticket in', async () => {
      tickets.latestSuspendedReport.mockResolvedValue(
        ticket({
          status: TicketStatus.RESOLVED,
          messages: [
            { from: TicketAuthor.PLAYER, text: 'please check', at: at(1) },
            reply('Looking into it.', 5),
            reply('We checked: the suspension stays.', 9),
          ],
        }),
      );
      const res = await svc.supportStatus(suspension() as never);
      expect(res.ticket).toEqual({
        ticket_no: 'SX-10001',
        state: SupportLineState.REPLY,
        reply: 'We checked: the suspension stays.',
        at: at(9).toISOString(),
      });
      expect(res.can_report).toBe(true);
    });

    it('the appeal line: Sent, Upheld, Reversed', async () => {
      const used = suspension({ appealTicketId: new Types.ObjectId() });
      tickets.latestSuspendedReport.mockResolvedValue(null);
      tickets.findAppealOf.mockResolvedValueOnce(
        ticket({ ticketNo: 'SX-BAN-30001' }),
      );
      expect((await svc.supportStatus(used as never)).appeal?.state).toBe(
        SupportLineState.SENT,
      );
      tickets.findAppealOf.mockResolvedValueOnce(
        ticket({
          ticketNo: 'SX-BAN-30001',
          status: TicketStatus.RESOLVED,
          decision: AppealDecision.UPHOLD,
          messages: [reply('The decision stands.', 20)],
        }),
      );
      expect((await svc.supportStatus(used as never)).appeal).toMatchObject({
        state: SupportLineState.UPHELD,
        reply: 'The decision stands.',
      });
      expect(
        statusLine(
          ticket({ decision: AppealDecision.REVERSE, messages: [] }) as never,
        ).state,
      ).toBe(SupportLineState.REVERSED);
    });
  });

  describe('signInRefusal (APP-12)', () => {
    it('is null for an account blocked for another reason (deletion)', async () => {
      expect(await svc.signInRefusal(CAPTAIN)).toBeNull();
    });

    it('carries the status feed with the APP-12 data', async () => {
      repo.active.mockResolvedValue(
        suspension({ endsAt: null, durationDays: null }),
      );
      tickets.latestSuspendedReport.mockResolvedValue(null);
      const res = await svc.signInRefusal(CAPTAIN);
      expect(res).toMatchObject({
        suspension: { ends_at: null, duration_days: null },
        support_status: { appeal: null, ticket: null, can_report: true },
      });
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

  describe('a ban with no case (rule 17, 2026-11-18)', () => {
    const BANNED_AT = new Date('2026-09-01T08:00:00Z');

    beforeEach(() => {
      // An older DriftGameAdmin block: BLOCKED with `bannedAt`, no case.
      users.findBlockState.mockResolvedValue({
        accStatus: UserAccStatus.BLOCKED,
        bannedAt: BANNED_AT,
      });
      users.blockForSuspension.mockResolvedValue(true);
      tickets.latestSuspendedReport.mockResolvedValue(null);
      repo.create.mockImplementation(async (a: Record<string, unknown>) =>
        suspension({ ...a, userId: new Types.ObjectId(CAPTAIN) }),
      );
    });

    it('is a permanent ban for "Terms of Service violation" with its own case, Appeal and Report a problem', async () => {
      const res = await svc.signInRefusal(CAPTAIN);
      expect(NO_CASE_BAN_REASON).toBe('other');
      expect(repo.create).toHaveBeenCalledWith({
        caseNo: 'SX-BAN-30001',
        userId: CAPTAIN,
        reason: NO_CASE_BAN_REASON,
        caseId: null,
        startsAt: BANNED_AT,
        endsAt: null,
        durationDays: null,
        createdBy: null,
        note: null,
      });
      // Clears the old ban marker, so a Reverse reinstates (rule 20).
      expect(users.blockForSuspension).toHaveBeenCalledWith(CAPTAIN);
      expect(res).toMatchObject({
        code: ACCOUNT_SUSPENDED,
        suspension: {
          reason: NO_CASE_BAN_REASON,
          case_no: 'SX-BAN-30001',
          ends_at: null,
          duration_days: null,
          can_appeal: true,
        },
        support_status: { appeal: null, ticket: null, can_report: true },
      });
      expect((res as { support_token: string }).support_token).toBeTruthy();
    });

    it('a block with no ban date starts now', async () => {
      users.findBlockState.mockResolvedValue({
        accStatus: UserAccStatus.BLOCKED,
        bannedAt: null,
      });
      await svc.signInRefusal(CAPTAIN);
      expect(repo.create).toHaveBeenCalledWith(
        expect.objectContaining({ startsAt: NOW, reason: NO_CASE_BAN_REASON }),
      );
    });

    it('staff, an account being deleted, an active or unknown account keep the plain refusal', async () => {
      users.findBlockState.mockResolvedValueOnce({
        accStatus: UserAccStatus.BLOCKED,
        bannedAt: BANNED_AT,
        role: 7,
      });
      expect(await svc.signInRefusal(CAPTAIN)).toBeNull();
      deletes.findOpenByUserId.mockResolvedValueOnce({
        status: DeleteAccReqStatus.DELETING,
      });
      expect(await svc.signInRefusal(CAPTAIN)).toBeNull();
      users.findBlockState.mockResolvedValueOnce({
        accStatus: UserAccStatus.ACTIVE,
        bannedAt: null,
      });
      expect(await svc.signInRefusal(CAPTAIN)).toBeNull();
      users.findBlockState.mockResolvedValueOnce(null);
      expect(await svc.signInRefusal(CAPTAIN)).toBeNull();
      expect(repo.create).not.toHaveBeenCalled();
      expect(users.blockForSuspension).not.toHaveBeenCalled();
    });

    it('a second sign-in at the same moment uses the case the first one made', async () => {
      const first = suspension({
        caseNo: 'SX-BAN-30007',
        reason: NO_CASE_BAN_REASON,
        caseId: null,
        endsAt: null,
        durationDays: null,
      });
      repo.active.mockResolvedValueOnce(null).mockResolvedValueOnce(first);
      repo.create.mockRejectedValueOnce(
        Object.assign(new Error('E11000'), { code: 11000 }),
      );
      const res = await svc.signInRefusal(CAPTAIN);
      expect(res).toMatchObject({
        suspension: { case_no: 'SX-BAN-30007', reason: NO_CASE_BAN_REASON },
      });
      expect(users.blockForSuspension).not.toHaveBeenCalled();
    });

    it('once it has its case, sign-in reads that case (no second one)', async () => {
      repo.active.mockResolvedValue(
        suspension({
          reason: NO_CASE_BAN_REASON,
          endsAt: null,
          durationDays: null,
        }),
      );
      const res = await svc.signInRefusal(CAPTAIN);
      expect(repo.create).not.toHaveBeenCalled();
      expect(res).toMatchObject({ suspension: { reason: NO_CASE_BAN_REASON } });
    });

    it('account write fails → the case is removed again and the next sign-in retries', async () => {
      users.blockForSuspension.mockRejectedValueOnce(new Error('users down'));
      expect(await svc.signInRefusal(CAPTAIN)).toBeNull();
      expect(repo.deleteById).toHaveBeenCalledTimes(1);
      expect(redis.set).not.toHaveBeenCalled();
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
