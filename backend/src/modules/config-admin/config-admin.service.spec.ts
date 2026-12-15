import { ConflictException, ForbiddenException } from '@nestjs/common';
import { ClockService } from '@/modules/clock/clock.service';
import { RemoteConfigService } from '@/modules/config/config.service';
import { LOBBY_DEFAULTS } from '@/modules/config/keys/lobby.schema';
import { RANK_DEFAULTS } from '@/modules/config/keys/rank.schema';
import {
  fakeRedis,
  InMemoryConfigEntries,
  InMemoryConfigSnapshots,
} from '@/modules/config/testing/in-memory-config.repos';
import { ConfigEntryStatus } from '@/modules/config/types/config.types';
import { UserRole } from '@/modules/user/schemas/user.schema';
import { PROSPERITY_DEFAULTS } from '@/modules/config/keys/prosperity.schema';
import {
  CONFIG_APPROVAL_REQUIRED,
  CONFIG_NOT_APPROVER,
  CONFIG_NOT_EDITOR,
  CONFIG_SELF_APPROVAL,
  ConfigAdminService,
  type StaffActor,
} from './config-admin.service';

const ACTOR_ID = '64b000000000000000000001';
const LEAD_ID = '64b000000000000000000006';
const as = (role: UserRole, reason = 'test'): StaffActor => ({
  actorId: role === UserRole.LEAD ? LEAD_ID : ACTOR_ID,
  reason,
  role,
});

/**
 * Staff role lookup double for go-live (BF61): the role now of each id; the
 * test ids end with their role number ('…01' ADMIN, '…06' LEAD).
 */
const fakeUsers = (roles = new Map<string, UserRole | null>()) => ({
  roles,
  users: {
    getStaffRole: jest.fn((id: string) =>
      Promise.resolve(
        roles.has(id)
          ? (roles.get(id) ?? null)
          : (Number(id.slice(-1)) as UserRole),
      ),
    ),
  },
});

async function setup() {
  const { roles, users } = fakeUsers();
  const entries = new InMemoryConfigEntries();
  const redis = fakeRedis();
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const config = new RemoteConfigService(
    entries as never,
    new InMemoryConfigSnapshots() as never,
    redis.service as never,
    redis.client as never,
    audit as never,
    new ClockService(),
  );
  await config.onModuleInit();
  const maintenance = { pushActivated: jest.fn().mockResolvedValue(null) };
  const versionPolicy = {
    pushActivated: jest.fn().mockResolvedValue(undefined),
  };
  const service = new ConfigAdminService(
    config,
    maintenance as never,
    versionPolicy as never,
    users as never,
  );
  return {
    service,
    config,
    entries,
    redis,
    audit,
    maintenance,
    versionPolicy,
    roles,
  };
}

const err = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e as { getStatus(): number; getResponse(): { code?: string } };
  }
  throw new Error('expected a rejection');
};

describe('ConfigAdminService (T35)', () => {
  it('lists every key with its editors and approval rules', async () => {
    const { service } = await setup();
    const keys = await service.listKeys();
    const byKey = new Map(keys.map((k) => [k.key, k]));
    expect(byKey.get('prosperity')).toMatchObject({
      editors: ['ADMIN', 'LIVE_OPS'],
      approval_rules: true,
      active_version: 1,
    });
    expect(byKey.get('season_calendar')?.editors).toEqual(['ADMIN']);
    expect(byKey.get('flags')?.approval_rules).toBe(false);
  });

  it('draft → activate for an editor; audited, published, new version live', async () => {
    const { service, config, redis, audit } = await setup();
    const draft = await service.createDraft(
      'flags',
      { new_lobby: true },
      as(UserRole.LIVE_OPS),
    );
    expect(draft).toMatchObject({
      version: 2,
      status: ConfigEntryStatus.DRAFT,
      approval_required: null,
    });
    const live = await service.activate('flags', 2, as(UserRole.LIVE_OPS));
    expect(live.status).toBe(ConfigEntryStatus.ACTIVE);
    await expect(config.get('flags')).resolves.toEqual({ new_lobby: true });
    expect(redis.published.map((p) => p.channel)).toContain('config:changed');
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ target: 'config:flags' }),
      expect.anything(),
    );
  });

  it('refuses a role that is not an editor of the key', async () => {
    const { service } = await setup();
    const e = await err(
      service.createDraft('lobby', LOBBY_DEFAULTS, as(UserRole.DESIGN)),
    );
    expect(e).toBeInstanceOf(ForbiddenException);
    expect(e.getResponse().code).toBe(CONFIG_NOT_EDITOR);
    // Prosperity moved to LIVE_OPS (2026-10-22): DESIGN no longer edits it.
    expect(
      await err(
        service.createDraft('prosperity', { changes: [] }, as(UserRole.DESIGN)),
      ),
    ).toBeInstanceOf(ForbiddenException);
    for (const role of [
      UserRole.MARKETING,
      UserRole.VIEWER,
      UserRole.LEAD,
      UserRole.SUPPORT,
    ]) {
      expect(
        await err(service.createDraft('flags', {}, as(role))),
      ).toBeInstanceOf(ForbiddenException);
    }
  });

  it('rank changes need LEAD approval before they go live', async () => {
    const { service, config } = await setup();
    const next = { ...RANK_DEFAULTS, streak_scope: 'season' as const };
    const draft = await service.createDraft('rank', next, as(UserRole.DESIGN));
    expect(draft.approval_required).toBe('rank rule change');

    const e = await err(service.activate('rank', 2, as(UserRole.DESIGN)));
    expect(e).toBeInstanceOf(ConflictException);
    expect(e.getResponse().code).toBe(CONFIG_APPROVAL_REQUIRED);
    expect((await config.get('rank')).streak_scope).toBe(
      RANK_DEFAULTS.streak_scope,
    );

    const approved = await service.approve(
      'rank',
      2,
      as(UserRole.LEAD, 'GDD RA #7'),
    );
    // The in-memory double clones ObjectIds into plain objects; the id
    // itself is checked in the config-admin e2e.
    expect(approved.approved_by).not.toBeNull();
    expect(approved.approved_at).not.toBeNull();
    expect(approved.approval_reason).toBe('GDD RA #7');
    await service.activate('rank', 2, as(UserRole.DESIGN));
    expect((await config.get('rank')).streak_scope).toBe('season');
  });

  it('ranked activation needs approval; other lobby edits do not', async () => {
    const { service } = await setup();
    const off = structuredClone(LOBBY_DEFAULTS);
    off.modes.drift_duel.auto_enabled = false;
    const plain = await service.createDraft(
      'lobby',
      off,
      as(UserRole.LIVE_OPS),
    );
    expect(plain.approval_required).toBeNull();
    await service.activate('lobby', plain.version, as(UserRole.LIVE_OPS));

    const ranked = structuredClone(off);
    ranked.modes.royal_chase.ranked_enabled = true;
    const v = await service.validate('lobby', ranked);
    expect(v).toEqual({
      valid: true,
      approval_required: 'ranked activation: royal_chase',
    });
    const draft = await service.createDraft(
      'lobby',
      ranked,
      as(UserRole.LIVE_OPS),
    );
    const e = await err(
      service.activate('lobby', draft.version, as(UserRole.LIVE_OPS)),
    );
    expect(e.getResponse().code).toBe(CONFIG_APPROVAL_REQUIRED);
  });

  it('validate reports schema issues without writing', async () => {
    const { service, entries } = await setup();
    const before = entries.rows.length;
    const bad = structuredClone(LOBBY_DEFAULTS) as unknown as {
      modes: { drift_duel: Record<string, unknown> };
    };
    bad.modes.drift_duel.queue_timeout_s = 60;
    const v = await service.validate('lobby', bad);
    expect(v.valid).toBe(false);
    expect(entries.rows).toHaveLength(before);
  });

  it('rollback restores a retired version and re-checks approval', async () => {
    const { service, config } = await setup();
    const d = await service.createDraft(
      'flags',
      { a: true },
      as(UserRole.LIVE_OPS),
    );
    await service.activate('flags', d.version, as(UserRole.LIVE_OPS));
    // v1 is retired now; activate refuses it, rollback restores it.
    expect(
      (
        await err(service.activate('flags', 1, as(UserRole.LIVE_OPS)))
      ).getResponse().code,
    ).toBe('CONFIG_USE_ROLLBACK');
    await service.rollback('flags', 1, as(UserRole.LIVE_OPS));
    await expect(config.get('flags')).resolves.toEqual({});
    const history = await service.history('flags', { limit: 10, page: 1 });
    expect(history.total).toBe(2);
    expect(history.data.map((r) => [r.version, r.status])).toEqual([
      [2, ConfigEntryStatus.RETIRED],
      [1, ConfigEntryStatus.ACTIVE],
    ]);
  });

  it('pushes maintenance and version_policy changes to clients', async () => {
    const { service, maintenance, versionPolicy } = await setup();
    const m = await service.createDraft(
      'maintenance',
      { banner_lead_s: 3_600, scheduled: null, emergency: null },
      as(UserRole.LIVE_OPS),
    );
    await service.activate('maintenance', m.version, as(UserRole.LIVE_OPS));
    expect(maintenance.pushActivated).toHaveBeenCalledTimes(1);

    const current = await service.getKey('version_policy');
    const v = await service.createDraft(
      'version_policy',
      { ...(current.active.payload as object), latest: 120 },
      as(UserRole.LIVE_OPS),
    );
    await service.activate('version_policy', v.version, as(UserRole.LIVE_OPS));
    expect(versionPolicy.pushActivated).toHaveBeenCalledTimes(1);
  });

  it('unknown key → 404', async () => {
    const { service } = await setup();
    expect((await err(service.getKey('nope'))).getStatus()).toBe(404);
  });

  /** BF61 A2-I2 (Ashish 2026-12-14; Lobby Config #11; ADM-47). */
  describe('Prosperity sign-off (BF61 A2-I2)', () => {
    const LIVE_OPS_ID = '64b000000000000000000002';
    const ADMIN_ID = '64b000000000000000000001';
    const staff = (role: UserRole, actorId: string): StaffActor => ({
      actorId,
      reason: 'test',
      role,
    });
    const change = {
      ...PROSPERITY_DEFAULTS,
      changes: [
        {
          index: 1.05,
          effective_from: '2027-01-31T21:00:00.000Z',
          emergency: false,
          statement: { en: 'Treasury rate up 5%' },
          disclosure: null,
        },
      ],
    };

    it('only LEAD approves: ADMIN and LIVE_OPS get CONFIG_NOT_APPROVER', async () => {
      const { service } = await setup();
      const draft = await service.createDraft(
        'prosperity',
        change,
        staff(UserRole.LIVE_OPS, LIVE_OPS_ID),
      );
      for (const [role, id] of [
        [UserRole.ADMIN, ADMIN_ID],
        [UserRole.LIVE_OPS, LIVE_OPS_ID],
        [UserRole.DESIGN, ACTOR_ID],
      ] as const) {
        const e = await err(
          service.approve('prosperity', draft.version, staff(role, id)),
        );
        expect(e).toBeInstanceOf(ForbiddenException);
        expect(e.getResponse().code).toBe(CONFIG_NOT_APPROVER);
      }
      const ok = await service.approve(
        'prosperity',
        draft.version,
        staff(UserRole.LEAD, LEAD_ID),
      );
      expect(ok.approved_by).toBe(LEAD_ID);
    });

    it('ADMIN drafts, LEAD approves, ADMIN makes it live (everything except LEAD approvals)', async () => {
      const { service, config } = await setup();
      const draft = await service.createDraft(
        'prosperity',
        change,
        staff(UserRole.ADMIN, ADMIN_ID),
      );
      const e = await err(
        service.activate(
          'prosperity',
          draft.version,
          staff(UserRole.ADMIN, ADMIN_ID),
        ),
      );
      expect(e.getResponse().code).toBe(CONFIG_APPROVAL_REQUIRED);
      await service.approve(
        'prosperity',
        draft.version,
        staff(UserRole.LEAD, LEAD_ID),
      );
      await service.activate(
        'prosperity',
        draft.version,
        staff(UserRole.ADMIN, ADMIN_ID),
      );
      expect((await config.get('prosperity')).changes[0].index).toBe(1.05);
    });

    it('the login that drafted it can never approve it, whatever the role', async () => {
      const { service } = await setup();
      // The same login, later moved to LEAD.
      const draft = await service.createDraft(
        'prosperity',
        change,
        staff(UserRole.LIVE_OPS, LIVE_OPS_ID),
      );
      const e = await err(
        service.approve(
          'prosperity',
          draft.version,
          staff(UserRole.LEAD, LIVE_OPS_ID),
        ),
      );
      expect(e).toBeInstanceOf(ForbiddenException);
      expect(e.getResponse().code).toBe(CONFIG_SELF_APPROVAL);
    });

    it('go-live refuses a sign-off stored by the drafter (re-checked)', async () => {
      const { service, config } = await setup();
      const draft = await service.createDraft(
        'prosperity',
        change,
        staff(UserRole.ADMIN, ADMIN_ID),
      );
      // e.g. an approval written before BF61, by the drafting ADMIN.
      await config.approve('prosperity', draft.version, { actorId: ADMIN_ID });
      const e = await err(
        service.activate(
          'prosperity',
          draft.version,
          staff(UserRole.ADMIN, ADMIN_ID),
        ),
      );
      expect(e).toBeInstanceOf(ForbiddenException);
      expect(e.getResponse().code).toBe(CONFIG_SELF_APPROVAL);
      expect((await config.get('prosperity')).changes).toEqual([]);
    });

    it('every LEAD approval is LEAD only: ADMIN cannot sign off rank either (Lobby Config #11)', async () => {
      const { service } = await setup();
      const next = { ...RANK_DEFAULTS, streak_scope: 'season' as const };
      await service.createDraft('rank', next, as(UserRole.DESIGN));
      const e = await err(service.approve('rank', 2, as(UserRole.ADMIN)));
      expect(e).toBeInstanceOf(ForbiddenException);
      expect(e.getResponse().code).toBe(CONFIG_NOT_APPROVER);
      const ok = await service.approve('rank', 2, as(UserRole.LEAD));
      expect(ok.approved_at).not.toBeNull();
    });

    it('a version ADMIN approved before the change cannot go live until LEAD approves it (Maulik §139 u1)', async () => {
      const { service, config } = await setup();
      const draft = await service.createDraft(
        'prosperity',
        change,
        staff(UserRole.LIVE_OPS, LIVE_OPS_ID),
      );
      // The old rule let ADMIN sign off; the row keeps that approval.
      await config.approve('prosperity', draft.version, { actorId: ADMIN_ID });
      const e = await err(
        service.activate(
          'prosperity',
          draft.version,
          staff(UserRole.LIVE_OPS, LIVE_OPS_ID),
        ),
      );
      expect(e).toBeInstanceOf(ConflictException);
      expect(e.getResponse().code).toBe(CONFIG_APPROVAL_REQUIRED);
      expect((e.getResponse() as { message?: string }).message).toMatch(
        /LEAD approval required/,
      );
      expect((await config.get('prosperity')).changes).toEqual([]);

      await service.approve(
        'prosperity',
        draft.version,
        staff(UserRole.LEAD, LEAD_ID),
      );
      await service.activate(
        'prosperity',
        draft.version,
        staff(UserRole.LIVE_OPS, LIVE_OPS_ID),
      );
      expect((await config.get('prosperity')).changes[0].index).toBe(1.05);
    });

    it('a LEAD sign-off counts only while that login is LEAD (role read at go-live)', async () => {
      const { service, config, roles } = await setup();
      const draft = await service.createDraft(
        'prosperity',
        change,
        staff(UserRole.LIVE_OPS, LIVE_OPS_ID),
      );
      await service.approve(
        'prosperity',
        draft.version,
        staff(UserRole.LEAD, LEAD_ID),
      );
      roles.set(LEAD_ID, UserRole.ADMIN);
      const e = await err(
        service.activate(
          'prosperity',
          draft.version,
          staff(UserRole.LIVE_OPS, LIVE_OPS_ID),
        ),
      );
      expect(e.getResponse().code).toBe(CONFIG_APPROVAL_REQUIRED);
      expect((await config.get('prosperity')).changes).toEqual([]);
    });

    it('a drafter who is LEAD is refused at approve and at go-live (any key)', async () => {
      const { service, config, roles } = await setup();
      const draft = await service.createDraft(
        'prosperity',
        change,
        staff(UserRole.LIVE_OPS, LIVE_OPS_ID),
      );
      // The drafting login is LEAD now.
      roles.set(LIVE_OPS_ID, UserRole.LEAD);
      const a = await err(
        service.approve(
          'prosperity',
          draft.version,
          staff(UserRole.LEAD, LIVE_OPS_ID),
        ),
      );
      expect(a.getResponse().code).toBe(CONFIG_SELF_APPROVAL);
      // A sign-off by the drafter written straight into the row.
      await config.approve('prosperity', draft.version, {
        actorId: LIVE_OPS_ID,
      });
      const g = await err(
        service.activate(
          'prosperity',
          draft.version,
          staff(UserRole.ADMIN, ADMIN_ID),
        ),
      );
      expect(g.getResponse().code).toBe(CONFIG_SELF_APPROVAL);
      expect((await config.get('prosperity')).changes).toEqual([]);

      const next = { ...RANK_DEFAULTS, streak_scope: 'season' as const };
      const rank = await service.createDraft('rank', next, as(UserRole.DESIGN));
      const r = await err(
        service.approve('rank', rank.version, staff(UserRole.LEAD, ACTOR_ID)),
      );
      expect(r.getResponse().code).toBe(CONFIG_SELF_APPROVAL);
    });
  });
});
