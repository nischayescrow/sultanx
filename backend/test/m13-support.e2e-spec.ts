/**
 * M13 Support, Help Centre, legal pages (stage B) against the development
 * Mongo and Redis:
 * - SET-15 / SET-16: public legal docs and Help Centre from config (six
 *   documents, six rule 3 topics, no Creator Program);
 * - SET-16c / SET-18: report a problem with a log attachment -> ticket stored
 *   -> admin reply (ADM-21b) -> SUPPORT_REPLY Inbox row (NT-029 deep link);
 * - ADM-18b Suspend -> sign-in refused with the APP-12 data and a support
 *   token -> SET-18c report and SET-17 appeal (one per suspension) -> ADM-20
 *   Reverse reinstates the account;
 * - a temporary suspension that ran out is lifted at sign-in;
 * - Customer Support rules 17–19: Users → Block is a suspension case with no
 *   end date and a reason; one open APP-12 ticket at a time; the APP-12
 *   status feed (Sent / Reply + text / Upheld);
 * - rule 17 (2026-11-18): a ban with no case gets a permanent `other` case at
 *   sign-in, with the same APP-12 report / one appeal / Reverse; the
 *   m13NoCaseBans backfill (run on one guest only) makes one case per old ban.
 * Guests are `pc2_m13-*`; their tickets, attachments, suspensions and report
 * cases are removed afterwards.
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=m13-support --testPathIgnorePatterns=prod-live-api
 */
import request from 'supertest';
import { Types } from 'mongoose';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';
import { InboxMessageType } from '../src/modules/inbox/types/inbox.types';

type Scope = Record<string, unknown>;
/* eslint-disable @typescript-eslint/no-require-imports */
const noCaseBans = require('../migrations/20261118120000-m13NoCaseBans.js') as {
  plan(db: unknown, scope: Scope): Promise<{ counts: Record<string, number> }>;
  backfill(db: unknown, scope: Scope): Promise<{ made: number; raced: number }>;
};
/* eslint-enable @typescript-eslint/no-require-imports */

const DEVICE = { device: 'Pixel 8', os: 'Android 15', app_version: '1.0.0' };
// A 1×1 PNG.
const PNG_1PX =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

describe('M13 Support / suspensions / appeals (e2e)', () => {
  let h: E2eHarness;
  let player: GuestSession;
  let reporter: GuestSession;
  let target: GuestSession;
  let support: GuestSession;

  const as = (s: GuestSession) => h.authHeader(s.accessToken);
  const oid = (s: GuestSession) => new Types.ObjectId(s.mongoId);
  const guestLogin = (s: GuestSession) =>
    request(h.server)
      .post('/auth/login/guest')
      .send({ auth_id: s.authId, primaryPlatform: 0 });

  /**
   * The APP-12 routes have no session, so they are limited per IP
   * (support.controller.ts PUBLIC_THROTTLE: 5 calls a second per route), and
   * a route that goes over stays blocked for that second. On a fast local
   * Mongo + Redis this file calls them faster than a client does (the SET-17
   * feed was the 6th `GET /support/suspension` within a second, and the
   * Reverse check after it was still blocked). A 429 is refused before the
   * handler runs, so wait the Retry-After and send the same call again (at
   * most 3 times); any other status is returned as it is.
   */
  const app12 = async (send: () => request.Test): Promise<request.Response> => {
    for (let attempt = 1; ; attempt++) {
      const res = await send();
      if (res.status !== 429 || attempt > 3) return res;
      const headers = res.headers as Record<string, string | undefined>;
      const secs = Number(
        headers['retry-after-short'] ?? headers['retry-after'] ?? 1,
      );
      const wait = Math.min(Number.isFinite(secs) && secs > 0 ? secs : 1, 5);
      await new Promise((resolve) => setTimeout(resolve, wait * 1000 + 100));
    }
  };
  /** APP-12 status feed (`GET /support/suspension`). */
  const app12Get = (token?: string) =>
    app12(() => {
      const req = request(h.server).get('/support/suspension');
      return token ? req.set('x-support-token', token) : req;
    });
  /** SET-17 appeal or SET-18c ticket from APP-12. */
  const app12Post = (
    route: 'appeal' | 'tickets',
    token: string,
    body: Record<string, unknown>,
  ) =>
    app12(() =>
      request(h.server)
        .post(`/support/suspension/${route}`)
        .set('x-support-token', token)
        .send(body),
    );

  beforeAll(async () => {
    h = await createE2eHarness();
    player = await h.auth('pc2_m13-player');
    reporter = await h.auth('pc2_m13-reporter');
    target = await h.auth('pc2_m13-target');
    support = await h.auth('pc2_m13-support');
    await h.connection
      .collection('users')
      .updateOne({ _id: oid(support) }, { $set: { role: 7 } });
  }, 120000);

  afterAll(async () => {
    const ids = h.cleanup.getUserIds().map((id) => new Types.ObjectId(id));
    const tickets = await h.connection
      .collection('support_tickets')
      .find({ userId: { $in: ids } }, { projection: { _id: 1 } })
      .toArray();
    await h.connection
      .collection('support_attachments')
      .deleteMany({ ticketId: { $in: tickets.map((t) => t._id) } });
    await h.connection
      .collection('support_tickets')
      .deleteMany({ userId: { $in: ids } });
    await h.connection
      .collection('suspensions')
      .deleteMany({ userId: { $in: ids } });
    await h.connection
      .collection('player_reports')
      .deleteMany({ reporterId: { $in: ids } });
    await h.connection
      .collection('report_cases')
      .deleteMany({ reportedId: { $in: ids } });
    await closeHarness(h);
  }, 120000);

  describe('SET-15 / SET-16 content (public)', () => {
    it('GET /support/legal lists the six documents with config URLs', async () => {
      const res = await request(h.server).get('/support/legal');
      expect(res.status).toBe(200);
      expect(res.body.data.docs.map((d: { id: string }) => d.id)).toEqual([
        'terms',
        'privacy',
        'eula',
        'community',
        'purchases',
        'open_source',
      ]);
      for (const d of res.body.data.docs as { url: unknown }[]) {
        expect(d.url === null || typeof d.url === 'string').toBe(true);
      }
    });

    it('GET /support/help has the six rule 3 topics and no Creator Program', async () => {
      const res = await request(h.server).get('/support/help?lang=en');
      expect(res.status).toBe(200);
      const topics = res.body.data.topics as {
        category: string;
        articles: { title: string }[];
      }[];
      expect(topics.map((t) => t.category)).toEqual([
        'account',
        'purchases',
        'gameplay',
        'progression',
        'bans_reports',
        'technical',
      ]);
      expect(JSON.stringify(topics).toLowerCase().includes('creator')).toBe(
        false,
      );
    });
  });

  describe('report a problem -> ticket -> admin reply -> Inbox (SET-18, ADM-21)', () => {
    let ticketNo: string;

    it('stores the ticket with its screenshot and log attachment', async () => {
      const res = await request(h.server)
        .post('/support/tickets')
        .set(as(player))
        .send({
          category: 'gameplay',
          source: 'report_match',
          match_id: 'm13_e2e_match',
          description: 'Match reward missing\nDuel ended, no RC',
          device: DEVICE,
          screenshot: PNG_1PX,
          screenshot_mime: 'image/png',
          log: '[10:00:01] settle timeout\n[10:00:02] retry',
        });
      expect(res.status).toBe(200);
      ticketNo = res.body.data.ticket_no as string;
      expect(ticketNo).toMatch(/^SX-\d+$/);
      expect(res.body.data).toMatchObject({
        title: 'Match reward missing',
        status: 'open',
        sla_hours: 48,
      });
      const row = await h.connection
        .collection('support_tickets')
        .findOne({ ticketNo });
      expect(row).toMatchObject({
        userId: oid(player),
        source: 'report_match',
        context: { matchId: 'm13_e2e_match' },
        device: { device: 'Pixel 8', appVersion: '1.0.0' },
      });
      const files = await h.connection
        .collection('support_attachments')
        .find({ ticketId: row?._id })
        .toArray();
      expect(files.map((f) => f.kind).sort()).toEqual(['log', 'screenshot']);
    });

    it('a purchases ticket gets the 24 h payment target', async () => {
      const res = await request(h.server)
        .post('/support/tickets')
        .set(as(player))
        .send({
          category: 'purchases',
          source: 'report_purchase',
          order_id: 'GPA.0000-m13',
          description: 'Royal Gold pack not added',
          device: DEVICE,
        });
      expect(res.status).toBe(200);
      expect(res.body.data.sla_hours).toBe(24);
    });

    it.each([
      [
        'no description',
        { category: 'account', description: ' ', device: DEVICE },
      ],
      [
        'an unknown category',
        { category: 'creator', description: 'x', device: DEVICE },
      ],
      [
        'a source only staff flows use',
        {
          category: 'account',
          source: 'appeal',
          description: 'x',
          device: DEVICE,
        },
      ],
      ['no device', { category: 'account', description: 'x' }],
      [
        'a fake screenshot',
        {
          category: 'account',
          description: 'x',
          device: DEVICE,
          screenshot: 'aGVsbG8=',
          screenshot_mime: 'image/png',
        },
      ],
    ])('refuses %s', async (_label, body) => {
      const res = await request(h.server)
        .post('/support/tickets')
        .set(as(player))
        .send(body);
      expect(res.status).toBe(400);
    });

    it('lists the Captain’s own tickets only', async () => {
      const mine = await request(h.server)
        .get('/support/tickets')
        .set(as(player));
      expect(mine.status).toBe(200);
      expect(
        (mine.body.data as { ticket_no: string }[]).some(
          (t) => t.ticket_no === ticketNo,
        ),
      ).toBe(true);
      const other = await request(h.server)
        .get(`/support/tickets/${ticketNo}`)
        .set(as(reporter));
      expect(other.status).toBe(404);
    });

    it('a player cannot reach the admin queue', async () => {
      const res = await request(h.server)
        .get('/support/admin/tickets')
        .set(as(player));
      expect(res.status).toBe(403);
    });

    it('Support sees the ticket, its device, attachments and the log', async () => {
      const list = await request(h.server)
        .get('/support/admin/tickets?category=gameplay&limit=100')
        .set(as(support));
      expect(list.status).toBe(200);
      expect(list.body.kpis).toEqual(
        expect.objectContaining({ open: expect.any(Number) }),
      );
      const detail = await request(h.server)
        .get(`/support/admin/tickets/${ticketNo}`)
        .set(as(support));
      expect(detail.status).toBe(200);
      expect(detail.body.data).toMatchObject({
        player: { player_id: player.playerId },
        device: DEVICE,
        context: { match_id: 'm13_e2e_match' },
        sla: 'standard',
      });
      expect(
        (detail.body.data.attachments as { kind: string }[]).map((a) => a.kind),
      ).toEqual(['log', 'screenshot']);
      const log = await request(h.server)
        .get(`/support/admin/tickets/${ticketNo}/attachments/log`)
        .set(as(support));
      expect(log.status).toBe(200);
      expect(log.text).toContain('settle timeout');
    });

    it('the reply lands in the thread and the Inbox; a resolved ticket takes no more', async () => {
      const text = 'We checked the match and added your RC. Thanks, Captain.';
      const res = await request(h.server)
        .post(`/support/admin/tickets/${ticketNo}/reply`)
        .set(as(support))
        .send({ text, status: 'resolved' });
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('resolved');

      const inbox = await h.connection.collection('inbox_messages').findOne({
        userId: oid(player),
        type: InboxMessageType.SUPPORT_REPLY,
        'vars.ticket_no': ticketNo,
      });
      expect(inbox).toMatchObject({
        nt: 'NT-029',
        text: { en: text },
        deeplink: `sultanx://support/ticket/${ticketNo}`,
      });

      const mine = await request(h.server)
        .get(`/support/tickets/${ticketNo}`)
        .set(as(player));
      expect(mine.body.data.status).toBe('resolved');
      expect(
        (mine.body.data.messages as { from: string }[]).map((m) => m.from),
      ).toEqual(['player', 'support']);

      const again = await request(h.server)
        .post(`/support/admin/tickets/${ticketNo}/reply`)
        .set(as(support))
        .send({ text: 'again', status: 'resolved' });
      expect(again.status).toBe(400);
      expect(again.body.code).toBe('TICKET_RESOLVED');
    });
  });

  describe('suspension -> APP-12 -> appeal -> Reverse (ADM-18b, SET-17, ADM-20)', () => {
    let caseId: string;
    let caseNo: string;
    let token: string;

    it('ADM-18b Suspend closes the case, ends the session and blocks sign-in', async () => {
      const report = await request(h.server)
        .post('/reports')
        .set(as(reporter))
        .send({
          player_id: target.playerId,
          reason: 'cheating',
          surface: 'profile',
        });
      expect(report.status).toBe(200);
      caseId = report.body.data.case_id as string;
      // A second open case on the same Captain (a suspended account can't be reported).
      const other = await request(h.server)
        .post('/reports')
        .set(as(reporter))
        .send({
          player_id: target.playerId,
          reason: 'offensive_profile',
          surface: 'profile',
        });
      expect(other.status).toBe(200);

      const res = await request(h.server)
        .post(`/support/admin/report-cases/${caseId}/suspend`)
        .set(as(support))
        .send({ permanent: false, duration_days: 7, note: 'm13 e2e' });
      expect(res.status).toBe(200);
      caseNo = res.body.data.case_no as string;
      expect(caseNo).toMatch(/^SX-BAN-\d+$/);
      expect(res.body.data).toMatchObject({
        reason: 'cheating',
        duration_days: 7,
        can_appeal: true,
      });

      const kase = await h.connection
        .collection('report_cases')
        .findOne({ _id: new Types.ObjectId(caseId) });
      expect(kase?.status).toBe('suspended');

      const old = await request(h.server)
        .get('/support/tickets')
        .set(as(target));
      expect(old.status).toBe(401);

      const closed = await request(h.server)
        .post(`/support/admin/report-cases/${caseId}/suspend`)
        .set(as(support))
        .send({ permanent: true });
      expect(closed.status).toBe(400);
      expect(closed.body.code).toBe('CASE_NOT_OPEN');

      // One suspension at a time.
      const twice = await request(h.server)
        .post(`/support/admin/report-cases/${other.body.data.case_id}/suspend`)
        .set(as(support))
        .send({ permanent: true });
      expect(twice.status).toBe(409);
      expect(twice.body.code).toBe('ALREADY_SUSPENDED');
    });

    it('sign-in is refused with the APP-12 data and a support token', async () => {
      const res = await guestLogin(target);
      expect(res.status).toBe(400);
      expect(String(res.body.message)).toContain('User account is not active');
      expect(res.body.code).toBe('ACCOUNT_SUSPENDED');
      expect(res.body.suspension).toMatchObject({
        case_no: caseNo,
        reason: 'cheating',
        duration_days: 7,
        can_appeal: true,
        appeal: null,
      });
      // Rule 19: the APP-12 status feed (nothing sent yet).
      expect(res.body.support_status).toEqual({
        appeal: null,
        ticket: null,
        can_report: true,
      });
      token = res.body.support_token as string;
      expect(typeof token).toBe('string');
    });

    it('the APP-12 routes need the support token', async () => {
      const none = await app12Get();
      expect(none.status).toBe(401);
      const ok = await app12Get(token);
      expect(ok.status).toBe(200);
      expect(ok.body.data.suspension.case_no).toBe(caseNo);
    });

    it('SET-18c Report a Problem from the suspension screen', async () => {
      const res = await app12Post('tickets', token, {
        description: 'I think this is a mistake',
        device: DEVICE,
      });
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({
        category: 'bans_reports',
        source: 'report_suspended',
      });
      const ticketNo = res.body.data.ticket_no as string;

      // Rule 18: one open ticket at a time.
      const second = await app12Post('tickets', token, {
        description: 'still waiting',
        device: DEVICE,
      });
      expect(second.status).toBe(409);
      expect(second.body.code).toBe('TICKET_OPEN');

      const sent = await app12Get(token);
      expect(sent.body.data.support_status).toMatchObject({
        appeal: null,
        ticket: { ticket_no: ticketNo, state: 'sent', reply: null },
        can_report: false,
      });

      // Rule 19: an in-review reply shows its text; still one open ticket.
      const reply = await request(h.server)
        .post(`/support/admin/tickets/${ticketNo}/reply`)
        .set(as(support))
        .send({ text: 'We are checking your case.', status: 'in_review' });
      expect(reply.status).toBe(200);
      const replied = await app12Get(token);
      expect(replied.body.data.support_status).toMatchObject({
        ticket: {
          ticket_no: ticketNo,
          state: 'reply',
          reply: 'We are checking your case.',
        },
        can_report: false,
      });

      // Resolved: a new ticket is allowed again.
      const done = await request(h.server)
        .post(`/support/admin/tickets/${ticketNo}/reply`)
        .set(as(support))
        .send({ text: 'Please use the appeal.', status: 'resolved' });
      expect(done.status).toBe(200);
      const free = await app12Get(token);
      expect(free.body.data.support_status.can_report).toBe(true);
      const next = await app12Post('tickets', token, {
        description: 'one more detail',
        device: DEVICE,
      });
      expect(next.status).toBe(200);
      expect(next.body.data.ticket_no).not.toBe(ticketNo);
    });

    it('SET-17 appeal once; the second is refused', async () => {
      const res = await app12Post('appeal', token, {
        description: 'I did not cheat, check my replays.',
        device: DEVICE,
      });
      expect(res.status).toBe(200);
      expect(res.body.data.ticket).toMatchObject({
        ticket_no: caseNo,
        source: 'appeal',
        status: 'open',
        sla_hours: 48,
      });
      expect(res.body.data.suspension).toMatchObject({
        can_appeal: false,
        appeal: { ticket_no: caseNo, status: 'open' },
      });
      const feed = await app12Get(token);
      expect(feed.body.data.support_status.appeal).toMatchObject({
        ticket_no: caseNo,
        state: 'sent',
        reply: null,
      });

      const again = await app12Post('appeal', token, {
        description: 'again',
        device: DEVICE,
      });
      expect(again.status).toBe(409);
      expect(again.body.code).toBe('APPEAL_USED');
    });

    it('ADM-20 shows the appeal with its suspension and linked case', async () => {
      const list = await request(h.server)
        .get('/support/admin/appeals?limit=100')
        .set(as(support));
      expect(list.status).toBe(200);
      expect(
        (list.body.data as { ticket_no: string }[]).some(
          (r) => r.ticket_no === caseNo,
        ),
      ).toBe(true);
      const detail = await request(h.server)
        .get(`/support/admin/appeals/${caseNo}`)
        .set(as(support));
      expect(detail.status).toBe(200);
      expect(detail.body.data).toMatchObject({
        reason: 'cheating',
        appeal_text: 'I did not cheat, check my replays.',
        linked_case: { case_id: caseId, reports: 1, status: 'suspended' },
        player: { player_id: target.playerId },
      });
    });

    it('Reverse reinstates the Captain and replies to the Inbox', async () => {
      const res = await request(h.server)
        .post(`/support/admin/appeals/${caseNo}/decision`)
        .set(as(support))
        .send({ decision: 'reverse', text: 'Your suspension was reversed.' });
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({
        status: 'resolved',
        decision: 'reverse',
      });
      const s = await h.connection
        .collection('suspensions')
        .findOne({ caseNo });
      expect(s?.status).toBe('reversed');

      const login = await guestLogin(target);
      expect(login.status).toBe(200);
      target = { ...target, accessToken: login.body.access_token as string };

      const inbox = await h.connection.collection('inbox_messages').findOne({
        userId: oid(target),
        type: InboxMessageType.SUPPORT_REPLY,
        'vars.ticket_no': caseNo,
      });
      expect(inbox?.deeplink).toBe(`sultanx://support/ticket/${caseNo}`);

      const gone = await app12Get(token);
      expect(gone.status).toBe(401);
    });
  });

  describe('a temporary suspension ends on its own', () => {
    it('sign-in after the end lifts it; ADM-17b lists both suspensions', async () => {
      const report = await request(h.server)
        .post('/reports')
        .set(as(reporter))
        .send({
          player_id: target.playerId,
          reason: 'harassment',
          surface: 'chat',
        });
      expect(report.status).toBe(200);
      const res = await request(h.server)
        .post(`/support/admin/report-cases/${report.body.data.case_id}/suspend`)
        .set(as(support))
        .send({ permanent: false, duration_days: 1 });
      expect(res.status).toBe(200);

      const refused = await guestLogin(target);
      expect(refused.status).toBe(400);
      expect(refused.body.code).toBe('ACCOUNT_SUSPENDED');

      await h.connection
        .collection('suspensions')
        .updateOne(
          { userId: oid(target), status: 'active' },
          { $set: { endsAt: new Date(Date.now() - 1000) } },
        );
      const login = await guestLogin(target);
      expect(login.status).toBe(200);

      const history = await request(h.server)
        .get(`/support/admin/players/${target.playerId}/suspensions`)
        .set(as(support));
      expect(history.status).toBe(200);
      expect(
        (history.body.data.suspensions as { status: string }[]).map(
          (s) => s.status,
        ),
      ).toEqual(['ended', 'reversed']);
    });
  });

  describe('Users → Block is a permanent suspension case (rules 17, 19)', () => {
    let caseNo: string;
    let token: string;

    it('needs Support, a reason category and a known Captain', async () => {
      const notStaff = await request(h.server)
        .post(`/support/admin/players/${player.playerId}/ban`)
        .set(as(reporter))
        .send({ reason: 'harassment' });
      expect(notStaff.status).toBe(403);
      const noReason = await request(h.server)
        .post(`/support/admin/players/${player.playerId}/ban`)
        .set(as(support))
        .send({ note: 'no reason' });
      expect(noReason.status).toBe(400);
      const unknown = await request(h.server)
        .post('/support/admin/players/0000000001/ban')
        .set(as(support))
        .send({ reason: 'harassment' });
      expect(unknown.status).toBe(404);
      expect(unknown.body.code).toBe('PLAYER_NOT_FOUND');
    });

    it('Block creates a case with no end date and blocks sign-in', async () => {
      const res = await request(h.server)
        .post(`/support/admin/players/${player.playerId}/ban`)
        .set(as(support))
        .send({ reason: 'harassment', note: 'm13 e2e ban' });
      expect(res.status).toBe(200);
      caseNo = res.body.data.case_no as string;
      expect(caseNo).toMatch(/^SX-BAN-\d+$/);
      expect(res.body.data).toMatchObject({
        reason: 'harassment',
        ends_at: null,
        duration_days: null,
        can_appeal: true,
      });
      const user = await h.connection
        .collection('users')
        .findOne({ _id: oid(player) });
      expect(user?.accStatus).toBe(0); // BLOCKED
      expect(user?.bannedAt ?? null).toBeNull();

      const old = await request(h.server)
        .get('/support/tickets')
        .set(as(player));
      expect(old.status).toBe(401);

      const twice = await request(h.server)
        .post(`/support/admin/players/${player.playerId}/ban`)
        .set(as(support))
        .send({ reason: 'cheating' });
      expect(twice.status).toBe(409);
      expect(twice.body.code).toBe('ALREADY_SUSPENDED');

      const login = await guestLogin(player);
      expect(login.status).toBe(400);
      expect(login.body.code).toBe('ACCOUNT_SUSPENDED');
      expect(login.body.suspension).toMatchObject({
        case_no: caseNo,
        reason: 'harassment',
        ends_at: null,
        can_appeal: true,
      });
      expect(login.body.support_status).toEqual({
        appeal: null,
        ticket: null,
        can_report: true,
      });
      token = login.body.support_token as string;
    });

    it('Uphold keeps the ban and shows the decision with its reply on APP-12', async () => {
      const appeal = await app12Post('appeal', token, {
        description: 'Please review my chat.',
        device: DEVICE,
      });
      expect(appeal.status).toBe(200);

      const res = await request(h.server)
        .post(`/support/admin/appeals/${caseNo}/decision`)
        .set(as(support))
        .send({ decision: 'uphold', text: 'The ban stays.' });
      expect(res.status).toBe(200);

      const login = await guestLogin(player);
      expect(login.status).toBe(400);
      expect(login.body.code).toBe('ACCOUNT_SUSPENDED');
      expect(login.body.support_status.appeal).toMatchObject({
        ticket_no: caseNo,
        state: 'upheld',
        reply: 'The ban stays.',
      });
      expect(login.body.suspension.can_appeal).toBe(false);
    });
  });

  describe('a ban with no case is permanent, reason other (rule 17, 2026-11-18)', () => {
    const BANNED_AT = new Date('2026-09-01T08:00:00Z');
    let nocase: GuestSession;
    let caseNo: string;
    let token: string;

    beforeAll(async () => {
      nocase = await h.auth('pc2_m13-nocase');
      // An older admin block: BLOCKED with bannedAt and no suspension row.
      await h.connection
        .collection('users')
        .updateOne(
          { _id: oid(nocase) },
          { $set: { accStatus: 0, bannedAt: BANNED_AT } },
        );
      await Promise.all([
        h.redis.del(`userData:${nocase.mongoId}:canonical`),
        h.redis.delPattern(`userData:${nocase.mongoId}:full:*`),
        h.redis.delPattern(`userData:${nocase.mongoId}:user:*`),
      ]);
    }, 120000);

    it('sign-in gives it its case and the same APP-12 data', async () => {
      const res = await guestLogin(nocase);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('ACCOUNT_SUSPENDED');
      expect(res.body.suspension).toMatchObject({
        reason: 'other',
        ends_at: null,
        duration_days: null,
        can_appeal: true,
        appeal: null,
      });
      expect(res.body.support_status).toEqual({
        appeal: null,
        ticket: null,
        can_report: true,
      });
      caseNo = res.body.suspension.case_no as string;
      expect(caseNo).toMatch(/^SX-BAN-\d+$/);
      token = res.body.support_token as string;
      expect(typeof token).toBe('string');

      const rows = await h.connection
        .collection('suspensions')
        .find({ userId: oid(nocase) })
        .toArray();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        caseNo,
        reason: 'other',
        status: 'active',
        endsAt: null,
        caseId: null,
        createdBy: null,
      });
      expect(rows[0].startsAt).toEqual(BANNED_AT);
      const user = await h.connection
        .collection('users')
        .findOne({ _id: oid(nocase) });
      expect(user?.accStatus).toBe(0); // still BLOCKED
      expect(user?.bannedAt ?? null).toBeNull();

      // The next sign-in finds the same case.
      const again = await guestLogin(nocase);
      expect(again.status).toBe(400);
      expect(again.body.suspension.case_no).toBe(caseNo);
      expect(
        await h.connection
          .collection('suspensions')
          .countDocuments({ userId: oid(nocase) }),
      ).toBe(1);
    });

    it('Report a problem and the one appeal work; Reverse reinstates', async () => {
      const ticket = await app12Post('tickets', token, {
        description: 'Why was I banned?',
        device: DEVICE,
      });
      expect(ticket.status).toBe(200);
      expect(ticket.body.data.source).toBe('report_suspended');

      const appeal = await app12Post('appeal', token, {
        description: 'Please review my account.',
        device: DEVICE,
      });
      expect(appeal.status).toBe(200);
      expect(appeal.body.data.ticket).toMatchObject({
        ticket_no: caseNo,
        source: 'appeal',
      });
      const again = await app12Post('appeal', token, {
        description: 'again',
        device: DEVICE,
      });
      expect(again.status).toBe(409);
      expect(again.body.code).toBe('APPEAL_USED');

      const detail = await request(h.server)
        .get(`/support/admin/appeals/${caseNo}`)
        .set(as(support));
      expect(detail.status).toBe(200);
      expect(detail.body.data).toMatchObject({
        reason: 'other',
        linked_case: null,
        player: { player_id: nocase.playerId },
      });

      const res = await request(h.server)
        .post(`/support/admin/appeals/${caseNo}/decision`)
        .set(as(support))
        .send({ decision: 'reverse', text: 'Your ban was reversed.' });
      expect(res.status).toBe(200);
      const login = await guestLogin(nocase);
      expect(login.status).toBe(200);
    });

    it('the backfill migration makes exactly one case per old ban; a re-run makes none', async () => {
      const old = await h.auth('pc2_m13-backfill');
      await h.connection
        .collection('users')
        .updateOne(
          { _id: oid(old) },
          { $set: { accStatus: 0, bannedAt: BANNED_AT } },
        );
      // Only this guest: the dev DB's other players are not touched.
      const scope = { _id: oid(old) };
      const db = h.connection.db;
      expect((await noCaseBans.plan(db, scope)).counts.cases_to_make).toBe(1);
      expect(await noCaseBans.backfill(db, scope)).toEqual({
        made: 1,
        raced: 0,
      });
      expect(await noCaseBans.backfill(db, scope)).toEqual({
        made: 0,
        raced: 0,
      });
      expect((await noCaseBans.plan(db, scope)).counts.cases_to_make).toBe(0);

      const rows = await h.connection
        .collection('suspensions')
        .find({ userId: oid(old) })
        .toArray();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        reason: 'other',
        status: 'active',
        endsAt: null,
        createdBy: null,
        startsAt: BANNED_AT,
      });
      expect(rows[0].caseNo).toMatch(/^SX-BAN-\d+$/);
      const user = await h.connection
        .collection('users')
        .findOne({ _id: oid(old) });
      expect(user?.bannedAt ?? null).toBeNull();

      await Promise.all([
        h.redis.del(`userData:${old.mongoId}:canonical`),
        h.redis.delPattern(`userData:${old.mongoId}:full:*`),
        h.redis.delPattern(`userData:${old.mongoId}:user:*`),
      ]);
      const login = await guestLogin(old);
      expect(login.status).toBe(400);
      expect(login.body.suspension).toMatchObject({
        case_no: rows[0].caseNo,
        reason: 'other',
        ends_at: null,
        can_appeal: true,
      });
    });
  });
});
