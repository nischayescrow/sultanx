import { HttpException } from '@nestjs/common';
import { Types } from 'mongoose';
import { ReportReason } from '../player-report/schemas/player-report.schema';
import { InboxMessageType } from '../inbox/types/inbox.types';
import {
  APPEAL_USE_DECISION,
  APPEAL_USED,
  BAD_ATTACHMENT,
  clip,
  decodeScreenshot,
  NOT_AN_APPEAL,
  SupportService,
  TICKET_OPEN,
  TICKET_RESOLVED,
} from './support.service';
import {
  AppealDecision,
  AttachmentKind,
  SuspensionStatus,
  TicketAuthor,
  TicketCategory,
  TicketSla,
  TicketSource,
  TicketStatus,
} from './types/support.types';

/** Customer Support rules 5–7, 12–15 and NT-029 (M13). */
const CAPTAIN = '507f1f77bcf86cd799439011';
const STAFF = '507f1f77bcf86cd799439001';
const NOW = new Date('2026-11-03T10:00:00Z');
const HOUR = 60 * 60 * 1000;
const DEVICE = { device: 'Pixel 8', os: 'Android 15', app_version: '1.0.0' };
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]).toString(
  'base64',
);
const PNG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0]).toString(
  'base64',
);

const codeOf = async (p: Promise<unknown>) =>
  p.then(
    () => undefined,
    (e: unknown) =>
      e instanceof HttpException
        ? (e.getResponse() as { code?: string }).code
        : 'not-http',
  );

describe('clip / decodeScreenshot', () => {
  it('clip keeps the first line and cuts with an ellipsis', () => {
    expect(clip('  Pack not added \nmore', 60)).toBe('Pack not added');
    const long = 'x'.repeat(80);
    expect(clip(long, 60)).toHaveLength(60);
    expect(clip(long, 60).endsWith('…')).toBe(true);
  });

  it('accepts a JPEG or PNG whose bytes match the declared type', () => {
    expect(decodeScreenshot(JPEG, 'image/jpeg').mime).toBe('image/jpeg');
    expect(decodeScreenshot(PNG, 'image/png').data.length).toBe(9);
  });

  it.each([
    ['PNG bytes declared as JPEG', PNG, 'image/jpeg'],
    ['no type', JPEG, undefined],
    ['not an image', Buffer.from('hello').toString('base64'), 'image/png'],
    [
      'over 140 KB',
      Buffer.concat([
        Buffer.from([0xff, 0xd8]),
        Buffer.alloc(141 * 1024),
      ]).toString('base64'),
      'image/jpeg',
    ],
  ])('refuses %s', (_label, b64, mime) => {
    let code: string | undefined;
    try {
      decodeScreenshot(b64, mime);
    } catch (e) {
      code = ((e as HttpException).getResponse() as { code: string }).code;
    }
    expect(code).toBe(BAD_ATTACHMENT);
  });
});

describe('SupportService', () => {
  const created: Record<string, unknown>[] = [];
  const repo = {
    nextNumber: jest.fn(),
    createTicket: jest.fn(async (t: Record<string, unknown>) => {
      const row = {
        _id: new Types.ObjectId(),
        status: TicketStatus.OPEN,
        decision: null,
        createdAt: NOW,
        updatedAt: NOW,
        ...t,
      };
      created.push(row);
      return row;
    }),
    saveAttachment: jest.fn(),
    findByNo: jest.fn(),
    findOwned: jest.fn(),
    latestSuspendedReport: jest.fn(),
    listOwned: jest.fn(),
    list: jest.fn(),
    kpis: jest.fn(),
    addReply: jest.fn(),
    attachmentMeta: jest.fn(),
    attachment: jest.fn(),
  };
  const suspensions = {
    fromToken: jest.fn(),
    view: jest.fn(),
    supportStatus: jest.fn(),
    claimAppeal: jest.fn(),
    byId: jest.fn(),
    lift: jest.fn(),
  };
  const users = {
    getProfilesByMongoUserId: jest.fn(),
    findStaffNames: jest.fn(),
    getPlayerIdByUserId: jest.fn(async () => '4829105736'),
  };
  const audit = { record: jest.fn(async () => undefined) };
  const notif = { writeInbox: jest.fn(), push: jest.fn() };
  const reports = { caseSummary: jest.fn() };
  const clock = { now: () => NOW };
  const vip = { isActive: jest.fn() };
  let svc: SupportService;

  const suspension = {
    _id: new Types.ObjectId(),
    caseNo: 'SX-BAN-30001',
    userId: new Types.ObjectId(CAPTAIN),
    reason: ReportReason.CHEATING,
    caseId: null,
    endsAt: new Date(NOW.getTime() + 7 * 24 * HOUR),
    durationDays: 7,
    status: SuspensionStatus.ACTIVE,
    appealTicketId: null as Types.ObjectId | null,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    created.length = 0;
    svc = new SupportService(
      repo as never,
      suspensions as never,
      users as never,
      notif as never,
      reports as never,
      clock as never,
      vip as never,
      audit as never,
    );
    vip.isActive.mockResolvedValue(false);
    repo.nextNumber.mockResolvedValue(10001);
    users.getProfilesByMongoUserId.mockResolvedValue(
      new Map([[CAPTAIN, { id: '4829105736', first_name: 'ZainDrift' }]]),
    );
    repo.attachmentMeta.mockResolvedValue([]);
    users.findStaffNames.mockResolvedValue(new Map());
    suspensions.fromToken.mockResolvedValue({
      userId: CAPTAIN,
      suspension: { ...suspension },
    });
    suspensions.view.mockResolvedValue({ case_no: 'SX-BAN-30001' });
    suspensions.byId.mockResolvedValue({ ...suspension });
    repo.latestSuspendedReport.mockResolvedValue(null);
  });

  describe('create (SET-16c, SET-18)', () => {
    it('a purchases ticket is a 24 h payment ticket with its context', async () => {
      const res = await svc.create(CAPTAIN, {
        category: TicketCategory.PURCHASES,
        source: TicketSource.REPORT_PURCHASE,
        description: 'Royal Gold pack not added\nOrder from yesterday',
        order_id: 'GPA.1234-5678',
        item: '500 Royal Gold',
        device: DEVICE,
      });
      expect(created[0]).toMatchObject({
        ticketNo: 'SX-10001',
        category: TicketCategory.PURCHASES,
        source: TicketSource.REPORT_PURCHASE,
        sla: TicketSla.PAYMENT,
        slaHours: 24,
        dueAt: new Date(NOW.getTime() + 24 * HOUR),
        title: 'Royal Gold pack not added',
        context: {
          matchId: null,
          orderId: 'GPA.1234-5678',
          item: '500 Royal Gold',
        },
        device: { device: 'Pixel 8', os: 'Android 15', appVersion: '1.0.0' },
      });
      expect(res.data).toMatchObject({
        ticket_no: 'SX-10001',
        status: TicketStatus.OPEN,
        sla_hours: 24,
        messages: [{ from: TicketAuthor.PLAYER }],
      });
    });

    it('other categories get the 48 h standard target', async () => {
      await svc.create(CAPTAIN, {
        category: TicketCategory.TECHNICAL,
        description: 'Lag in Elimination',
        device: DEVICE,
      });
      expect(created[0]).toMatchObject({
        source: TicketSource.HELP,
        sla: TicketSla.STANDARD,
        slaHours: 48,
      });
    });

    it('§63: a VIP Captain gets the 24 h VIP priority target', async () => {
      vip.isActive.mockResolvedValue(true);
      await svc.create(CAPTAIN, {
        category: TicketCategory.TECHNICAL,
        description: 'Lag in Elimination',
        device: DEVICE,
      });
      expect(vip.isActive).toHaveBeenCalledWith(CAPTAIN);
      expect(created[0]).toMatchObject({
        sla: TicketSla.VIP,
        slaHours: 24,
        dueAt: new Date(NOW.getTime() + 24 * HOUR),
      });
    });

    it('§63: a VIP purchases ticket stays a payment ticket (both 24 h)', async () => {
      vip.isActive.mockResolvedValue(true);
      await svc.create(CAPTAIN, {
        category: TicketCategory.PURCHASES,
        description: 'Royal Gold pack not added',
        device: DEVICE,
      });
      expect(created[0]).toMatchObject({
        sla: TicketSla.PAYMENT,
        slaHours: 24,
      });
    });

    it('stores the screenshot and the client log apart from the ticket', async () => {
      await svc.create(CAPTAIN, {
        category: TicketCategory.GAMEPLAY,
        source: TicketSource.REPORT_MATCH,
        match_id: 'm_123',
        description: 'Match reward missing',
        device: DEVICE,
        screenshot: JPEG,
        screenshot_mime: 'image/jpeg',
        log: '[12:00] settle timeout',
      });
      const kinds = repo.saveAttachment.mock.calls.map(
        (c: [{ kind: AttachmentKind }]) => c[0].kind,
      );
      expect(kinds).toEqual([AttachmentKind.SCREENSHOT, AttachmentKind.LOG]);
    });

    it('a bad screenshot creates no ticket', async () => {
      expect(
        await codeOf(
          svc.create(CAPTAIN, {
            category: TicketCategory.ACCOUNT,
            description: 'x',
            device: DEVICE,
            screenshot: PNG,
            screenshot_mime: 'image/jpeg',
          }),
        ),
      ).toBe(BAD_ATTACHMENT);
      expect(repo.createTicket).not.toHaveBeenCalled();
    });
  });

  describe('appeal (SET-17, rules 12 and 15)', () => {
    it('opens a Ban Appeal ticket numbered as the suspension case', async () => {
      await svc.appeal('token', {
        description: 'I did not cheat',
        device: DEVICE,
      });
      expect(created[0]).toMatchObject({
        ticketNo: 'SX-BAN-30001',
        category: TicketCategory.BANS_REPORTS,
        source: TicketSource.APPEAL,
        sla: TicketSla.BAN_APPEAL,
        slaHours: 48,
        suspensionId: suspension._id,
      });
      expect(suspensions.claimAppeal).toHaveBeenCalledWith(
        suspension._id,
        (created[0] as { _id: Types.ObjectId })._id,
      );
    });

    it('refuses a second appeal on the same suspension', async () => {
      suspensions.fromToken.mockResolvedValue({
        userId: CAPTAIN,
        suspension: { ...suspension, appealTicketId: new Types.ObjectId() },
      });
      expect(
        await codeOf(
          svc.appeal('token', { description: 'again', device: DEVICE }),
        ),
      ).toBe(APPEAL_USED);
      expect(repo.createTicket).not.toHaveBeenCalled();
    });

    it('a lost race on the appeal number is also APPEAL_USED', async () => {
      repo.createTicket.mockRejectedValueOnce({ code: 11000 });
      expect(
        await codeOf(svc.appeal('token', { description: 'x', device: DEVICE })),
      ).toBe(APPEAL_USED);
    });

    it('Report a Problem from APP-12 is a normal ticket on the suspension', async () => {
      await svc.reportSuspended('token', {
        description: 'Wrong ban',
        device: DEVICE,
      });
      expect(created[0]).toMatchObject({
        ticketNo: 'SX-10001',
        source: TicketSource.REPORT_SUSPENDED,
        category: TicketCategory.BANS_REPORTS,
        sla: TicketSla.STANDARD,
        suspensionId: suspension._id,
      });
    });

    it('one open APP-12 ticket at a time; a new one once it is resolved (rule 18)', async () => {
      repo.latestSuspendedReport.mockResolvedValueOnce({
        ticketNo: 'SX-10000',
        status: TicketStatus.IN_REVIEW,
      });
      expect(
        await codeOf(
          svc.reportSuspended('token', {
            description: 'again',
            device: DEVICE,
          }),
        ),
      ).toBe(TICKET_OPEN);
      expect(repo.createTicket).not.toHaveBeenCalled();
      expect(repo.latestSuspendedReport).toHaveBeenCalledWith(suspension._id);

      repo.latestSuspendedReport.mockResolvedValueOnce({
        ticketNo: 'SX-10000',
        status: TicketStatus.RESOLVED,
      });
      await svc.reportSuspended('token', {
        description: 'new evidence',
        device: DEVICE,
      });
      expect(repo.createTicket).toHaveBeenCalledTimes(1);
    });

    it('GET /support/suspension carries the status feed (rule 19)', async () => {
      const status = { appeal: null, ticket: null, can_report: true };
      suspensions.supportStatus.mockResolvedValue(status);
      repo.listOwned.mockResolvedValue([]);
      const res = await svc.suspendedState('token');
      expect(res.data.support_status).toBe(status);
      expect(suspensions.supportStatus).toHaveBeenCalledWith(
        expect.objectContaining({ caseNo: 'SX-BAN-30001' }),
      );
    });
  });

  describe('reply (ADM-21b → Inbox + NT-029)', () => {
    const ticketRow = (over: Record<string, unknown> = {}) => ({
      _id: new Types.ObjectId(),
      ticketNo: 'SX-10483',
      userId: new Types.ObjectId(CAPTAIN),
      category: TicketCategory.PURCHASES,
      source: TicketSource.HELP,
      status: TicketStatus.IN_REVIEW,
      sla: TicketSla.PAYMENT,
      slaHours: 24,
      dueAt: new Date(NOW.getTime() + HOUR),
      title: 'Royal Gold pack not added',
      description: 'Royal Gold pack not added',
      device: { device: 'Pixel 8', os: 'Android 15', appVersion: '1.0.0' },
      context: { matchId: null, orderId: null, item: null },
      suspensionId: null,
      messages: [
        { from: TicketAuthor.PLAYER, text: 'x', staffId: null, at: NOW },
        {
          from: TicketAuthor.SUPPORT,
          text: 'reply',
          staffId: new Types.ObjectId(STAFF),
          at: NOW,
        },
      ],
      createdAt: NOW,
      updatedAt: NOW,
      ...over,
    });

    it('writes the SUPPORT_REPLY Inbox row and the NT-029 push (preview ≤ 60)', async () => {
      repo.addReply.mockResolvedValue(ticketRow());
      const text = `We added your Royal Gold. ${'Thanks for waiting. '.repeat(5)}`;
      await svc.reply('SX-10483', STAFF, {
        text,
        status: TicketStatus.RESOLVED,
      });
      expect(repo.addReply).toHaveBeenCalledWith(
        expect.objectContaining({
          ticketNo: 'SX-10483',
          status: TicketStatus.RESOLVED,
          message: expect.objectContaining({ from: TicketAuthor.SUPPORT }),
        }),
      );
      expect(notif.writeInbox).toHaveBeenCalledWith({
        userId: CAPTAIN,
        type: InboxMessageType.SUPPORT_REPLY,
        sourceRef: 'ticket:SX-10483:2',
        vars: { ticket_no: 'SX-10483' },
        text: { en: text.trim(), ar: null },
        deeplink: 'sultanx://support/ticket/SX-10483',
      });
      const push = notif.push.mock.calls[0][0] as {
        nt: string;
        vars: { reply_preview: string; ticket_no: string; id: string };
      };
      expect(push.nt).toBe('NT-029');
      expect(push.vars.ticket_no).toBe('SX-10483');
      expect(push.vars.id).toBe('SX-10483');
      expect(push.vars.reply_preview.length).toBeLessThanOrEqual(60);
    });

    it('a resolved ticket takes no more replies', async () => {
      repo.addReply.mockResolvedValue(null);
      repo.findByNo.mockResolvedValue(
        ticketRow({ status: TicketStatus.RESOLVED }),
      );
      expect(
        await codeOf(
          svc.reply('SX-10483', STAFF, {
            text: 'x',
            status: TicketStatus.RESOLVED,
          }),
        ),
      ).toBe(TICKET_RESOLVED);
      expect(notif.writeInbox).not.toHaveBeenCalled();
    });

    it('a plain reply on an appeal is refused; only Uphold / Reverse close it', async () => {
      repo.findByNo.mockResolvedValueOnce(
        ticketRow({ source: TicketSource.APPEAL }),
      );
      expect(
        await codeOf(
          svc.reply('SX-BAN-30001', STAFF, {
            text: 'closing',
            status: TicketStatus.RESOLVED,
          }),
        ),
      ).toBe(APPEAL_USE_DECISION);
      expect(repo.addReply).not.toHaveBeenCalled();
    });

    it('names the staff member who replied', async () => {
      repo.addReply.mockResolvedValue(ticketRow());
      users.findStaffNames.mockResolvedValueOnce(new Map([[STAFF, 'Sara']]));
      const res = await svc.reply('SX-10483', STAFF, {
        text: 'ok',
        status: TicketStatus.IN_REVIEW,
      });
      expect(res.data.messages[1].staff).toEqual({
        player_id: null,
        username: 'Sara',
      });
    });

    it('a failed push never fails the reply', async () => {
      repo.addReply.mockResolvedValue(ticketRow());
      notif.push.mockRejectedValueOnce(new Error('fcm down'));
      await expect(
        svc.reply('SX-10483', STAFF, {
          text: 'ok',
          status: TicketStatus.IN_REVIEW,
        }),
      ).resolves.toBeDefined();
    });

    describe('decideAppeal (ADM-20, rule 14)', () => {
      const appeal = () =>
        ticketRow({
          ticketNo: 'SX-BAN-30001',
          source: TicketSource.APPEAL,
          status: TicketStatus.OPEN,
          suspensionId: suspension._id,
        });

      it('Reverse reinstates the account and resolves the appeal', async () => {
        repo.findByNo.mockResolvedValue(appeal());
        repo.addReply.mockResolvedValue({
          ...appeal(),
          status: TicketStatus.RESOLVED,
        });
        await svc.decideAppeal('SX-BAN-30001', STAFF, {
          decision: AppealDecision.REVERSE,
          text: 'Reinstated.',
        });
        expect(suspensions.lift).toHaveBeenCalledWith(
          expect.objectContaining({ _id: suspension._id }),
          SuspensionStatus.REVERSED,
        );
        expect(repo.addReply).toHaveBeenCalledWith(
          expect.objectContaining({
            status: TicketStatus.RESOLVED,
            decision: AppealDecision.REVERSE,
          }),
        );
        expect(notif.writeInbox).toHaveBeenCalled();
      });

      it('Uphold keeps the suspension', async () => {
        repo.findByNo.mockResolvedValue(appeal());
        repo.addReply.mockResolvedValue({
          ...appeal(),
          status: TicketStatus.RESOLVED,
        });
        await svc.decideAppeal('SX-BAN-30001', STAFF, {
          decision: AppealDecision.UPHOLD,
          text: 'Upheld.',
        });
        expect(suspensions.lift).not.toHaveBeenCalled();
      });

      it('row 43: Uphold and Reverse are filed under the Captain (player:<Player ID>)', async () => {
        for (const decision of [
          AppealDecision.UPHOLD,
          AppealDecision.REVERSE,
        ]) {
          audit.record.mockClear();
          repo.findByNo.mockResolvedValue(appeal());
          repo.addReply.mockResolvedValue({
            ...appeal(),
            status: TicketStatus.RESOLVED,
          });
          await svc.decideAppeal('SX-BAN-30001', STAFF, {
            decision,
            text: 'Done.',
          });
          expect(users.getPlayerIdByUserId).toHaveBeenCalledWith(CAPTAIN);
          expect(audit.record).toHaveBeenCalledWith({
            target: 'player:4829105736',
          });
        }
      });

      it('refuses a ticket that is not an appeal', async () => {
        repo.findByNo.mockResolvedValue(ticketRow());
        expect(
          await codeOf(
            svc.decideAppeal('SX-10483', STAFF, {
              decision: AppealDecision.REVERSE,
              text: 'x',
            }),
          ),
        ).toBe(NOT_AN_APPEAL);
      });

      it('refuses a decided appeal', async () => {
        repo.findByNo.mockResolvedValue({
          ...appeal(),
          status: TicketStatus.RESOLVED,
        });
        expect(
          await codeOf(
            svc.decideAppeal('SX-BAN-30001', STAFF, {
              decision: AppealDecision.REVERSE,
              text: 'x',
            }),
          ),
        ).toBe(TICKET_RESOLVED);
        expect(suspensions.lift).not.toHaveBeenCalled();
      });
    });
  });

  it('adminList marks open tickets past due as over SLA', async () => {
    repo.list.mockResolvedValue({
      rows: [
        {
          _id: new Types.ObjectId(),
          ticketNo: 'SX-10001',
          userId: new Types.ObjectId(CAPTAIN),
          title: 't',
          category: TicketCategory.TECHNICAL,
          source: TicketSource.HELP,
          status: TicketStatus.OPEN,
          sla: TicketSla.STANDARD,
          dueAt: new Date(NOW.getTime() - 1),
          createdAt: NOW,
        },
      ],
      total: 1,
    });
    repo.kpis.mockResolvedValue({
      open: 1,
      over_sla: 1,
      in_review: 0,
      resolved: 0,
    });
    const res = await svc.adminList({});
    expect(res.data[0]).toMatchObject({
      over_sla: true,
      player: { player_id: '4829105736', username: 'ZainDrift' },
    });
    expect(repo.list).toHaveBeenCalledWith(
      expect.objectContaining({ appeals: null, skip: 0, limit: 50 }),
    );
  });
});
