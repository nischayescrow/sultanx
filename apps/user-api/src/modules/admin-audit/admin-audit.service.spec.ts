import mongoose from 'mongoose';
import { MODULE_METADATA } from '@nestjs/common/constants';
import { requestContext } from '@/common/request-context/request-context';
import { AdminAuditModule } from './admin-audit.module';
import { AdminAuditService } from './admin-audit.service';
import { CAPTAIN_HISTORY_ROUTE, captainHistoryDecision } from './audit-module';
import { AdminAuditRepository } from './repositories/admin-audit.repository';
import { AdminAuditSchema } from './schemas/admin-audit.schema';
import type { AdminAuditEntry } from './types/admin-audit.types';
import { AdminAuditOutcome } from './types/admin-audit.types';

describe('AdminAuditService', () => {
  const rows: AdminAuditEntry[] = [];
  const repo = {
    insert: jest.fn(async (entry: AdminAuditEntry) => {
      rows.push(entry);
    }),
  };
  const service = new AdminAuditService(repo as never);

  beforeEach(() => {
    rows.length = 0;
    repo.insert.mockClear();
  });

  it('writes a SYSTEM row for a change made outside any admin call', async () => {
    await service.record({
      target: 'config:lobby',
      before: { a: 1 },
      after: { a: 2 },
      reason: 'cron',
    });

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actorId: null,
      role: 'SYSTEM',
      source: 'service',
      target: 'config:lobby',
      before: { a: 1 },
      after: { a: 2 },
      reason: 'cron',
      outcome: 'ok',
    });
  });

  it('merges the first change into the draft and writes once on commit', async () => {
    const draft = service.newDraft({
      actorId: '507f1f77bcf86cd799439011',
      role: 'DESIGN',
      route: '/admin/config/:key',
      method: 'POST',
      params: { key: 'rewards' },
      query: null,
      ip: '127.0.0.1',
    });

    await requestContext.run({ adminAudit: draft }, async () => {
      await service.record({ target: 'config:rewards', before: 1, after: 2 });
    });
    expect(rows).toHaveLength(0);

    await service.commitDraft(draft, AdminAuditOutcome.OK);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      role: 'DESIGN',
      target: 'config:rewards',
      before: 1,
      after: 2,
      outcome: 'ok',
    });
  });

  it('stores a trimmed error message on a failed call', async () => {
    const draft = service.newDraft({
      actorId: null,
      role: 'ADMIN',
      route: '/x',
      method: 'GET',
      params: null,
      query: null,
      ip: null,
    });
    await service.commitDraft(
      draft,
      AdminAuditOutcome.ERROR,
      new Error('x'.repeat(900)),
    );
    expect(rows[0].error).toHaveLength(500);
  });
});

describe('admin_audit_log storage', () => {
  it('has no TTL index and no expiring path', () => {
    for (const [, options] of AdminAuditSchema.indexes()) {
      expect(options?.expireAfterSeconds).toBeUndefined();
      expect((options as { expires?: unknown })?.expires).toBeUndefined();
    }
    AdminAuditSchema.eachPath((_path, type) => {
      expect((type.options as { expires?: unknown }).expires).toBeUndefined();
    });
  });

  it('rejects updates and deletes', async () => {
    const schema = AdminAuditSchema.clone();
    schema.set('bufferCommands', false);
    const Model = mongoose.model('AdminAuditAppendOnlyProbe', schema);

    await expect(Model.updateOne({}, { reason: 'x' }).exec()).rejects.toThrow(
      'append-only',
    );
    await expect(Model.deleteMany({}).exec()).rejects.toThrow('append-only');
    await expect(Model.findOneAndDelete({}).exec()).rejects.toThrow(
      'append-only',
    );
  });

  it('exposes no HTTP route (no delete route)', () => {
    const controllers = Reflect.getMetadata(
      MODULE_METADATA.CONTROLLERS,
      AdminAuditModule,
    ) as unknown[] | undefined;
    expect(controllers ?? []).toHaveLength(0);
  });
});

/** Maulik §106 (Ashish §66): Support's "Captain's history". */
describe('AdminAuditService.captainHistory (§106)', () => {
  const ME = '4829105736';
  const OTHER = '4829105737';
  const at = (h: number) => new Date(Date.UTC(2026, 10, 30, h));
  const row = (o: Record<string, unknown>) => ({
    _id: new mongoose.Types.ObjectId(),
    actorId: null,
    role: 'SUPPORT',
    route: '/support/admin/players/:playerId/ban',
    method: 'POST',
    before: null,
    after: null,
    reason: null,
    outcome: 'ok',
    ip: '10.0.0.1',
    params: { id: 'x' },
    query: { q: 1 },
    error: null,
    ...o,
  });
  const store = [
    row({ target: `player:${ME}`, module: 'players', at: at(1) }),
    row({ target: `player:${ME}`, module: 'social', at: at(2) }),
    // Written before `module` existed: mapped from the target -> players.
    row({ target: `player:${ME}`, at: at(3) }),
    // Same Captain, not a moderation module.
    row({ target: `player:${ME}`, module: 'store', at: at(4) }),
    row({ target: `player:${OTHER}`, module: 'players', at: at(5) }),
    row({ target: `player:${ME}9`, module: 'players', at: at(6) }),
    row({ target: 'config:lobby', module: 'liveops', at: at(7) }),
  ];
  // The repository query's Mongo semantics, applied in memory.
  const repo = {
    findForTargetInModules: jest.fn(
      async (
        target: string,
        modules: readonly string[],
        page: { limit: number; before?: Date },
        route?: RegExp,
      ) =>
        store
          .filter((r) => r.target === target)
          .filter((r) => !route || route.test(r.route as string))
          .filter(
            (r) => r.module == null || modules.includes(r.module as string),
          )
          .filter((r) => !page.before || (r.at as Date) < page.before)
          .sort((a, b) => +(b.at as Date) - +(a.at as Date))
          .slice(0, page.limit),
    ),
  };
  const service = new AdminAuditService(repo as never);

  it("returns only this Captain's moderation rows, newest first, without ip / params / query", async () => {
    const rows = await service.captainHistory(ME, { limit: 50 });
    expect(rows.map((r) => [r.module, r.at])).toEqual([
      ['players', at(3).toISOString()],
      ['social', at(2).toISOString()],
      ['players', at(1).toISOString()],
    ]);
    expect(repo.findForTargetInModules).toHaveBeenCalledWith(
      `player:${ME}`,
      ['players', 'social'],
      { limit: 50 },
      CAPTAIN_HISTORY_ROUTE,
    );
    for (const r of rows) {
      for (const k of ['ip', 'params', 'query', 'error'])
        expect(r).not.toHaveProperty(k);
    }
  });

  it("never returns another Captain's rows or non-moderation rows, even if the store hands them back", async () => {
    repo.findForTargetInModules.mockResolvedValueOnce(store as never);
    const rows = await service.captainHistory(ME, { limit: 50 });
    // Rows 20-21: the merged list is always newest first.
    expect(rows.map((r) => r.id)).toEqual(
      store
        .slice(0, 3)
        .reverse()
        .map((r) => String(r._id)),
    );
  });

  it('rows 20–21: adds the Inbox notices sent to this Captain (title, sender, time, reason only)', async () => {
    const USER_ME = '507f1f77bcf86cd799439011';
    const USER_OTHER = '507f1f77bcf86cd799439012';
    const notice = (o: Record<string, unknown>) =>
      row({
        target: 'inbox_notice:abc',
        role: 'SUPPORT',
        actorId: new mongoose.Types.ObjectId('64b7f1f77bcf86cd79943901'),
        route: '/admin/inbox/notice',
        reason: 'compensation for the outage',
        after: {
          title: { en: 'Sorry for the outage', ar: 'x' },
          text: { en: 'secret body', ar: 'x' },
          userIds: [USER_ME, USER_OTHER],
          sent: 2,
        },
        ...o,
      });
    const mine = notice({ at: at(5) });
    const notMine = notice({
      at: at(8),
      after: { title: { en: 'Other' }, userIds: [USER_OTHER] },
    });
    const notes = {
      ...repo,
      findInboxNoticesFor: jest.fn(async () => [notMine, mine]),
    };
    const s = new AdminAuditService(notes as never);
    const rows = await s.captainHistory(ME, { limit: 50 }, USER_ME);
    expect(notes.findInboxNoticesFor).toHaveBeenCalledWith(USER_ME, {
      limit: 50,
    });
    expect(rows.map((r) => [r.kind, r.at])).toEqual([
      ['inbox_notice', at(5).toISOString()],
      ['moderation', at(3).toISOString()],
      ['moderation', at(2).toISOString()],
      ['moderation', at(1).toISOString()],
    ]);
    expect(rows[0]).toMatchObject({
      title: 'Sorry for the outage',
      reason: 'compensation for the outage',
      role: 'SUPPORT',
      actor_id: '64b7f1f77bcf86cd79943901',
      before: null,
      after: null,
    });
    // Never the text or the other recipients.
    expect(JSON.stringify(rows)).not.toMatch(/secret body|799439012/);
    // Without a user id, no notices are read.
    const plain = await s.captainHistory(ME, { limit: 50 });
    expect(plain.every((r) => r.kind === 'moderation')).toBe(true);
    // The limit holds across both lists.
    expect(await s.captainHistory(ME, { limit: 2 }, USER_ME)).toHaveLength(2);
  });

  it('rows 20–21: the notice query pins the inbox_notice target and the recipient', async () => {
    const q = {
      sort: jest.fn(() => q),
      limit: jest.fn(() => q),
      lean: jest.fn(async () => []),
    };
    const model = { find: jest.fn(() => q) };
    await new AdminAuditRepository(model as never).findInboxNoticesFor(
      '507f1f77bcf86cd799439011',
      { limit: 10, before: at(9) },
    );
    expect(model.find).toHaveBeenCalledWith({
      target: { $regex: '^inbox_notice:' },
      'after.userIds': '507f1f77bcf86cd799439011',
      at: { $lt: at(9) },
    });
  });

  it('pages back with `before`', async () => {
    const rows = await service.captainHistory(ME, { limit: 1, before: at(3) });
    expect(rows.map((r) => r.at)).toEqual([at(2).toISOString()]);
  });

  it('§114 #2 (Customer Support #22): only the GDD row types, each labelled; other player rows never show', async () => {
    const at2 = (m: number) => new Date(Date.UTC(2026, 11, 2, 9, m));
    const mine = (route: string, m: number) =>
      row({ target: `player:${ME}`, module: 'players', route, at: at2(m) });
    const shown: [string, string][] = [
      ['/reports/admin/:caseId/dismiss', 'report_dismissed'],
      ['/support/admin/report-cases/:caseId/remove-username', 'name_removed'],
      ['/support/admin/report-cases/:caseId/suspend', 'suspended'],
      ['/api/support/admin/appeals/:ticketNo/decision', 'appeal_decided'],
      ['/anti-cheat/admin/flags/:flagId/suspend', 'anti_cheat_suspended'],
      ['/anti-cheat/admin/flags/:flagId/release', 'anti_cheat_released'],
      ['/anti-cheat/admin/flags/:flagId/void', 'anti_cheat_voided'],
      ['/api/anti-cheat/admin/flags/:flagId/reclaim', 'anti_cheat_reclaimed'],
      ['/api/v1/support/admin/players/:playerId/ban', 'blocked'],
      ['/support/admin/players/:playerId/unblock', 'unblocked'],
    ];
    const hidden = [
      '/support/admin/players/:playerId/rename-card',
      '/anti-cheat/admin/flags',
      '/anti-cheat/admin/flags/:flagId/release/x',
      '/inventory/admin/grant',
      '/config/admin/:key',
      '/support/admin/players/:playerId/ban/x',
      null,
    ];
    const rows = [
      ...shown.map(([r], i) => mine(r, i)),
      ...hidden.map((r, i) => mine(r as string, 20 + i)),
    ];
    // Both the query pattern and the row filter hold the line.
    for (const [r] of shown) expect(CAPTAIN_HISTORY_ROUTE.test(r)).toBe(true);
    for (const r of hidden)
      expect(r !== null && CAPTAIN_HISTORY_ROUTE.test(r)).toBe(false);
    const s = new AdminAuditService({
      findForTargetInModules: jest.fn(async () => rows),
    } as never);
    const out = await s.captainHistory(ME, { limit: 50 });
    expect(out.map((r) => r.decision)).toEqual(
      shown.map(([, d]) => d).reverse(),
    );
    expect(captainHistoryDecision('/x')).toBeNull();
  });

  it('§117: each of the 4 anti-cheat actions shows for this Captain with who, when, reason and match ID / amount; another Captain never', async () => {
    const OTHER = '9999999999';
    const STAFF_ID = '64b7f1f77bcf86cd79943911';
    const ac = (
      who: string,
      action: string,
      m: number,
      after: Record<string, unknown>,
    ) =>
      row({
        target: `player:${who}`,
        module: 'players',
        route: `/anti-cheat/admin/flags/:flagId/${action}`,
        at: new Date(Date.UTC(2026, 11, 2, 10, m)),
        reason: `${action} reason`,
        actorId: new mongoose.Types.ObjectId(STAFF_ID),
        after: { flag_id: `F${m}`, ...after },
      });
    const reclaim = { rc_owed: 120, rc_taken: 80, rc_short: 40, at: 'x' };
    const store = [
      ac(ME, 'suspend', 1, { match_id: 'M1', reclaim: null }),
      ac(ME, 'release', 2, { match_id: 'M2', reclaim: null }),
      ac(ME, 'void', 3, { match_id: 'M3', reclaim: null }),
      ac(ME, 'reclaim', 4, { match_id: 'M4', reclaim }),
      ac(OTHER, 'void', 5, { match_id: 'MX', reclaim: null }),
      ac(OTHER, 'reclaim', 6, { match_id: 'MY', reclaim }),
    ];
    const s = new AdminAuditService({
      findForTargetInModules: jest.fn(
        async (target: string, _m: unknown, _p: unknown, route: RegExp) =>
          store.filter(
            (r) => r.target === target && route.test(r.route as string),
          ),
      ),
    } as never);
    const out = await s.captainHistory(ME, { limit: 50 });
    expect(
      out.map((r) => [
        r.decision,
        r.match_id,
        r.amount_rc,
        r.reason,
        r.actor_id,
        r.at,
      ]),
    ).toEqual([
      [
        'anti_cheat_reclaimed',
        'M4',
        80,
        'reclaim reason',
        STAFF_ID,
        store[3].at.toISOString(),
      ],
      [
        'anti_cheat_voided',
        'M3',
        null,
        'void reason',
        STAFF_ID,
        store[2].at.toISOString(),
      ],
      [
        'anti_cheat_released',
        'M2',
        null,
        'release reason',
        STAFF_ID,
        store[1].at.toISOString(),
      ],
      [
        'anti_cheat_suspended',
        'M1',
        null,
        'suspend reason',
        STAFF_ID,
        store[0].at.toISOString(),
      ],
    ]);
    expect(out.some((r) => ['MX', 'MY'].includes(r.match_id as string))).toBe(
      false,
    );
    // Even if the store hands back another Captain's rows, they are dropped.
    const leaky = new AdminAuditService({
      findForTargetInModules: jest.fn(async () => store),
    } as never);
    expect(
      (await leaky.captainHistory(ME, { limit: 50 })).map((r) => r.match_id),
    ).toEqual(['M4', 'M3', 'M2', 'M1']);
  });

  it('the repository query pins the exact target and the module list', async () => {
    const q = {
      sort: jest.fn(() => q),
      limit: jest.fn(() => q),
      lean: jest.fn(async () => []),
    };
    const model = { find: jest.fn(() => q) };
    const r = new AdminAuditRepository(model as never);
    await r.findForTargetInModules(
      `player:${ME}`,
      ['players', 'social'],
      { limit: 20, before: at(9) },
      CAPTAIN_HISTORY_ROUTE,
    );
    expect(model.find).toHaveBeenCalledWith({
      target: `player:${ME}`,
      $or: [{ module: { $in: ['players', 'social'] } }, { module: null }],
      route: CAPTAIN_HISTORY_ROUTE,
      at: { $lt: at(9) },
    });
    expect(q.sort).toHaveBeenCalledWith({ at: -1 });
    expect(q.limit).toHaveBeenCalledWith(20);
  });

  it('BF69: a void shows every amount taken back in the Captain’s history', async () => {
    const PLAYER = '4829105736';
    const reclaim = (extra: object) => ({
      rc_owed: 28,
      rc_taken: 28,
      rc_short: 0,
      at: 'x',
      ...extra,
    });
    const all = {
      lxp_taken: 93,
      rxp_taken: 45,
      rxp_returned: 0,
      exp_taken: 93,
    };
    const store = [
      reclaim(all),
      reclaim({ ...all, rxp_taken: 0, rxp_returned: 30 }),
      reclaim({}), // decided before BF69
    ].map((r, m) => ({
      target: `player:${PLAYER}`,
      module: 'players',
      method: 'POST',
      route: '/anti-cheat/admin/flags/:flagId/void',
      outcome: 'ok',
      at: new Date(Date.UTC(2026, 11, 16, 10, 10 - m)),
      reason: 'r',
      after: { flag_id: `F${m}`, match_id: `M${m}`, reclaim: r },
    }));
    const s = new AdminAuditService({
      findForTargetInModules: jest.fn(
        async (_t: string, _m: unknown, _p: unknown, route: RegExp) =>
          store.filter((r) => route.test(r.route)),
      ),
    } as never);
    const out = await s.captainHistory(PLAYER, { limit: 50 });
    expect(
      out.map((r) => [
        r.match_id,
        r.amount_rc,
        r.amount_lxp,
        r.amount_rxp,
        r.amount_exp,
      ]),
    ).toEqual([
      ['M0', 28, 93, 45, 93],
      ['M1', 28, 93, -30, 93],
      ['M2', 28, null, null, null],
    ]);
  });
});
