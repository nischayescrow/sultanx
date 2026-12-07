/**
 * M21 round 2 · Report a Crew + Remove Crew name, against the development
 * Mongo and Redis:
 * - SOC-14c Send report (`POST /reports/crew`, Crew System R18) with the
 *   SOC-14c rows (Harassment, Offensive Crew name, Impersonation, Spam /
 *   advertising, Cheating; Offensive username or profile is refused): a crew case in the same
 *   queue, one open case per crew and reason; a repeat is not counted; your
 *   own crew and unknown crews are refused;
 * - ADM-18b on a crew case: the crew shows (Crew ID, name, tag); Suspend and
 *   Remove Username are refused (CASE_IS_CREW); Remove Crew name makes the
 *   name "Crew {crew ID}", blocks the old name for everyone (create and
 *   rename, the same crew too), closes the case as Name removed and sends
 *   NT-038 to the Leader only; a second click answers CASE_NOT_OPEN;
 * - Remove Crew name on a Captain case: CASE_NOT_CREW;
 * - the Leader can still rename the crew for free (normal rules unchanged).
 * Guests are `pc2_m21c-*`; their crews (disbanded first), crew rows, blocked
 * names, reports, cases and Inbox rows are removed afterwards.
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=m21-crew-report --testPathIgnorePatterns=prod-live-api
 */
import request from 'supertest';
import { Types } from 'mongoose';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';

describe('M21 round 2 · Report a Crew (e2e)', () => {
  let h: E2eHarness;
  let leader: GuestSession;
  let reporter: GuestSession;
  let other: GuestSession;
  let support: GuestSession;
  const crewIds = new Set<string>();
  const suffix = Date.now().toString(36).slice(-5).toUpperCase();
  const tag = (n: number) =>
    `${String.fromCharCode(81 + n)}${suffix.slice(-3)}`;

  const call = (
    s: GuestSession,
    method: 'get' | 'post' | 'patch' | 'delete',
    url: string,
    body?: object,
  ) => {
    const r = request(h.server)[method](url).set(h.authHeader(s.accessToken));
    return body ? r.send(body) : r;
  };
  const createCrew = async (s: GuestSession, name: string, t: string) => {
    const res = await call(s, 'post', '/crew', { name, tag: t, visibility: 0 });
    if (res.status === 201) crewIds.add(String(res.body.data.id));
    return res;
  };
  const crewDoc = (id: string) =>
    h.connection.collection('crews').findOne({ _id: new Types.ObjectId(id) });
  const caseDoc = (id: string) =>
    h.connection
      .collection('report_cases')
      .findOne({ _id: new Types.ObjectId(id) });
  const codeOf = (body: unknown) => JSON.stringify(body);

  beforeAll(async () => {
    h = await createE2eHarness();
    leader = await h.auth('pc2_m21c-leader');
    reporter = await h.auth('pc2_m21c-reporter');
    other = await h.auth('pc2_m21c-other');
    support = await h.auth('pc2_m21c-support');
    await h.connection
      .collection('users')
      .updateOne(
        { _id: new Types.ObjectId(support.mongoId) },
        { $set: { role: 7 } },
      );
  }, 180000);

  afterAll(async () => {
    if (!h) return;
    const db = h.connection;
    try {
      // Disband through the API first (the Leader is alone), so caches go too.
      for (const s of [leader, other]) {
        const mine = await call(s, 'get', '/crew/me');
        const id = mine.body?.data?.id as string | undefined;
        if (id) await call(s, 'delete', `/crew/${id}`);
      }
      const crews = [...crewIds].map((id) => new Types.ObjectId(id));
      const users = h.cleanup.getUserIds().map((id) => new Types.ObjectId(id));
      await Promise.all([
        db.collection('crews').deleteMany({ _id: { $in: crews } }),
        ...[
          'crew-members',
          'crew-join-requests',
          'crew-season-scores',
          'crew-chat-messages',
          'crew-chat-originals',
          'crew_name_blocks',
        ].map((c) => db.collection(c).deleteMany({ crewId: { $in: crews } })),
        db
          .collection('player_reports')
          .deleteMany({ reporterId: { $in: users } }),
        db.collection('inbox_messages').deleteMany({ userId: { $in: users } }),
        db.collection('report_cases').deleteMany({
          reportedId: { $in: [...users, ...crews] },
        }),
      ]);
    } finally {
      await closeHarness(h);
    }
  }, 180000);

  it('reports a crew, removes its name, and blocks the old name for everyone', async () => {
    const oldName = `M21C ${suffix}`;
    const created = await createCrew(leader, oldName, tag(0));
    expect(created.status).toBe(201);
    const crewId = String(created.body.data.id);
    const crewCode = (await crewDoc(crewId))?.crewCode as string;
    expect(crewCode).toMatch(/^CR-\d{5}$/);

    // Your own crew and an unknown crew are refused.
    const own = await call(leader, 'post', '/reports/crew', {
      crew_id: crewId,
      reason: 'offensive_crew_name',
    });
    expect(own.status).toBe(400);
    expect(codeOf(own.body)).toContain('REPORT_OWN_CREW');
    const unknown = await call(reporter, 'post', '/reports/crew', {
      crew_id: new Types.ObjectId().toHexString(),
      reason: 'offensive_crew_name',
    });
    expect(unknown.status).toBe(404);
    expect(codeOf(unknown.body)).toContain('CREW_NOT_FOUND');

    // Offensive username or profile is not a SOC-14c row; Harassment is.
    const captainReason = await call(reporter, 'post', '/reports/crew', {
      crew_id: crewId,
      reason: 'offensive_profile',
    });
    expect(captainReason.status).toBe(400);
    const harassment = await call(reporter, 'post', '/reports/crew', {
      crew_id: crewId,
      reason: 'harassment',
    });
    expect(harassment.status).toBe(200);
    expect(harassment.body.data.counted).toBe(true);

    // An Impersonation case; a repeat is not counted.
    const imp = await call(reporter, 'post', '/reports/crew', {
      crew_id: crewId,
      reason: 'impersonation',
    });
    expect(imp.status).toBe(200);
    expect(imp.body.data.counted).toBe(true);
    const again = await call(reporter, 'post', '/reports/crew', {
      crew_id: crewId,
      reason: 'impersonation',
    });
    expect(again.body.data).toEqual({
      case_id: imp.body.data.case_id,
      counted: false,
    });

    // The Offensive Crew name case shows the crew in ADM-18b.
    const report = await call(reporter, 'post', '/reports/crew', {
      crew_id: crewId,
      reason: 'offensive_crew_name',
    });
    expect(report.status).toBe(200);
    const caseId = report.body.data.case_id as string;
    expect(caseId).not.toBe(imp.body.data.case_id);
    const detail = await call(support, 'get', `/reports/admin/${caseId}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data).toMatchObject({
      target: 'crew',
      reason: 'offensive_crew_name',
      status: 'open',
      reported: { player_id: null, username: null },
      crew: { crew_id: crewCode, name: oldName, tag: tag(0) },
    });
    expect(detail.body.data.reports).toEqual([
      expect.objectContaining({
        reporter: {
          player_id: reporter.playerId,
          username: expect.any(String),
        },
        surface: 'crew',
      }),
    ]);

    // Captain actions don't apply to a crew case.
    for (const action of ['remove-username', 'suspend']) {
      const res = await call(
        support,
        'post',
        `/support/admin/report-cases/${caseId}/${action}`,
        action === 'suspend' ? { permanent: false, duration_days: 1 } : {},
      );
      expect(res.status).toBe(400);
      expect(codeOf(res.body)).toContain('CASE_IS_CREW');
    }

    // Remove Crew name.
    const removed = await call(
      support,
      'post',
      `/support/admin/report-cases/${caseId}/remove-crew-name`,
      { note: 'm21 round 2 e2e' },
    );
    expect(removed.status).toBe(200);
    expect(removed.body.data).toEqual({
      case_id: caseId,
      crew_id: crewCode,
      name: `Crew ${crewCode}`,
    });
    expect((await caseDoc(caseId))?.status).toBe('name_removed');
    expect((await crewDoc(crewId))?.name).toBe(`Crew ${crewCode}`);
    const page = await call(reporter, 'get', `/crew/${crewId}`);
    expect(page.body.data.name).toBe(`Crew ${crewCode}`);
    // SOC-12r / 12s: the crew's own members get the removed-name state; others do not.
    expect(page.body.data.nameRemoved).toBeNull();
    const mineRemoved = await call(leader, 'get', '/crew/me');
    expect(mineRemoved.body.data.nameRemoved).toEqual({
      reason: 'offensive_crew_name',
      reasonLabel: 'Offensive Crew name',
    });
    expect(
      await h.connection
        .collection('crew_name_blocks')
        .findOne({ crewId: new Types.ObjectId(crewId) }),
    ).toMatchObject({
      name: oldName,
      nameLower: oldName.toLowerCase(),
      ref: `moderation:${caseId}`,
    });

    // NT-038: the Leader's Inbox, with the crew reason; nobody else's.
    const leaderInbox = await call(leader, 'get', '/v1/notif/inbox');
    expect(JSON.stringify(leaderInbox.body)).toContain('crew_name_moderated');
    expect(JSON.stringify(leaderInbox.body)).toContain(
      'reason: Offensive Crew name',
    );
    const reporterInbox = await call(reporter, 'get', '/v1/notif/inbox');
    expect(JSON.stringify(reporterInbox.body)).not.toContain(
      'crew_name_moderated',
    );

    const twice = await call(
      support,
      'post',
      `/support/admin/report-cases/${caseId}/remove-crew-name`,
      {},
    );
    expect(twice.status).toBe(400);
    expect(codeOf(twice.body)).toContain('CASE_NOT_OPEN');

    // The old name is blocked for everyone, in any case.
    const taken = await createCrew(other, oldName.toUpperCase(), tag(1));
    expect(taken.status).toBe(400);
    const back = await call(leader, 'patch', `/crew/${crewId}`, {
      name: oldName,
    });
    expect(back.status).toBe(409);

    // SOC-12q / 12r "Name available": the old name is not, in any capitals; a free one is.
    const fresh = `M21D ${suffix}`;
    const oldCheck = await call(
      leader,
      'get',
      `/crew/name-check?name=${encodeURIComponent(oldName.toLowerCase())}`,
    );
    expect(oldCheck.status).toBe(200);
    expect(oldCheck.body.data.available).toBe(false);
    // M21 round 3: "Taken" under the field (no toast) for taken or blocked.
    expect(oldCheck.body.data.taken).toBe(true);
    const freeCheck = await call(
      leader,
      'get',
      `/crew/name-check?name=${encodeURIComponent(fresh)}`,
    );
    expect(freeCheck.body.data).toEqual({
      available: true,
      taken: false,
      message: null,
    });

    // Crew System #19: a moderation removal writes no chat line.
    const chatBefore = await call(leader, 'get', '/crew-chat/messages');
    expect(JSON.stringify(chatBefore.body)).not.toContain('crew_renamed');

    // The Leader picks a new name for free (normal crew rename rules).
    const renamed = await call(leader, 'patch', `/crew/${crewId}`, {
      name: fresh,
    });
    expect(renamed.status).toBe(200);
    expect((await crewDoc(crewId))?.name).toBe(fresh);
    const mineAfter = await call(leader, 'get', '/crew/me');
    expect(mineAfter.body.data.name).toBe(fresh);
    expect(mineAfter.body.data.nameRemoved).toBeNull();

    // Crew System #19: the Leader's rename puts "Crew renamed to {name}" in
    // Crew Chat (a system line, no sender).
    const chatAfter = await call(leader, 'get', '/crew-chat/messages');
    expect(chatAfter.status).toBe(200);
    expect(chatAfter.body.data.messages[0]).toMatchObject({
      kind: 'system',
      event: 'crew_renamed',
      vars: { name: fresh },
      text: `Crew renamed to ${fresh}`,
      sender: null,
    });
  });

  it('Remove Crew name on a Captain case is refused', async () => {
    const report = await call(reporter, 'post', '/reports', {
      player_id: other.playerId,
      reason: 'offensive_profile',
      surface: 'profile',
    });
    expect(report.status).toBe(200);
    const res = await call(
      support,
      'post',
      `/support/admin/report-cases/${report.body.data.case_id}/remove-crew-name`,
      {},
    );
    expect(res.status).toBe(400);
    expect(codeOf(res.body)).toContain('CASE_NOT_CREW');
    const detail = await call(
      support,
      'get',
      `/reports/admin/${report.body.data.case_id}`,
    );
    expect(detail.body.data).toMatchObject({
      target: 'player',
      crew: null,
      reported: { player_id: other.playerId },
    });
  });
});
