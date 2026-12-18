import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { parseBody } from '@/modules/app-status/dto/app-status-admin.schemas';
import { ClockService } from '@/modules/clock/clock.service';
import {
  payloadBody,
  reasonOnlyBody,
  rollbackBody,
} from './dto/config-admin.schemas';
import { RemoteConfigService } from '@/modules/config/config.service';
import { RankSeasonService } from '@/modules/season/rank-season.service';
import { SCORING_CONSTANTS_V1 } from '@/modules/scoring/constants.v1';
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
  CONFIG_BP_CAR_RULE,
  CONFIG_GDD_ONLY,
  CONFIG_GDD_REF_REQUIRED,
  hasGddRef,
  CONFIG_STALE_BASE,
  CONFIG_NOT_APPROVER,
  CONFIG_NOT_EDITOR,
  CONFIG_SELF_APPROVAL,
  CONFIG_STREAK_SCOPE_FIXED,
  ConfigAdminService,
  type StaffActor,
} from './config-admin.service';

const ACTOR_ID = '64b000000000000000000001';
const LEAD_ID = '64b000000000000000000006';
// SX-79: rank and economy drafts need a GDD reference in the reason.
const as = (role: UserRole, reason = 'test · GDD: Rank #1'): StaffActor => ({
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

/** A rank change that is allowed: Malik's soft-reset carry 75 % → 70 %. */
const carryChange = () => ({
  ...RANK_DEFAULTS,
  soft_reset: {
    ...RANK_DEFAULTS.soft_reset,
    malik: { ...RANK_DEFAULTS.soft_reset.malik, carry_pct: 70 },
  },
});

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
    const next = carryChange();
    const draft = await service.createDraft('rank', next, as(UserRole.DESIGN));
    expect(draft.approval_required).toBe('rank rule change');

    const e = await err(service.activate('rank', 2, as(UserRole.DESIGN)));
    expect(e).toBeInstanceOf(ConflictException);
    expect(e.getResponse().code).toBe(CONFIG_APPROVAL_REQUIRED);
    expect((await config.get('rank')).soft_reset.malik.carry_pct).toBe(
      RANK_DEFAULTS.soft_reset.malik.carry_pct,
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
    expect((await config.get('rank')).soft_reset.malik.carry_pct).toBe(70);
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
      reason: 'test · GDD: Economy #4',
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
      const next = carryChange();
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

      const next = carryChange();
      const rank = await service.createDraft('rank', next, as(UserRole.DESIGN));
      const r = await err(
        service.approve('rank', rank.version, staff(UserRole.LEAD, ACTOR_ID)),
      );
      expect(r.getResponse().code).toBe(CONFIG_SELF_APPROVAL);
    });
  });
});

describe('rank streak scope "season" is refused (§139 update 10)', () => {
  const season = () => ({ ...RANK_DEFAULTS, streak_scope: 'season' as const });
  /** An old stored version: season streak and an edited carry %, as it was saved. */
  const oldSeason = () => ({ ...carryChange(), streak_scope: 'season' });

  it('refuses a draft, for every role, and says why', async () => {
    const { service, entries } = await setup();
    for (const role of [UserRole.DESIGN, UserRole.ADMIN]) {
      const e = await err(service.createDraft('rank', season(), as(role)));
      expect(e).toBeInstanceOf(BadRequestException);
      expect(e.getResponse().code).toBe(CONFIG_STREAK_SCOPE_FIXED);
    }
    expect(entries.rows.filter((r) => r.key === 'rank')).toHaveLength(1);
    // A carry % change with "session" is still accepted.
    const ok = await service.createDraft(
      'rank',
      carryChange(),
      as(UserRole.DESIGN),
    );
    expect(ok.version).toBe(2);
  });

  it('validate reports it as an issue on streak_scope', async () => {
    const { service } = await setup();
    await expect(service.validate('rank', season())).resolves.toEqual({
      valid: false,
      issues: [expect.objectContaining({ path: 'streak_scope' })],
    });
    await expect(
      service.validate('rank', carryChange()),
    ).resolves.toMatchObject({ valid: true });
  });

  it('refuses go-live of a stored draft that holds season', async () => {
    const { service, entries, config } = await setup();
    const draft = await entries.insertDraft({
      key: 'rank',
      payload: oldSeason(),
    });
    await config.approve('rank', draft.version, { actorId: LEAD_ID });
    const e = await err(
      service.activate('rank', draft.version, as(UserRole.ADMIN)),
    );
    expect(e.getResponse().code).toBe(CONFIG_STREAK_SCOPE_FIXED);
    expect((await config.get('rank')).streak_scope).toBe('session');
  });

  it('refuses a rollback to a retired version that holds season, but it still opens in the history', async () => {
    const { service, entries, config } = await setup();
    const old = await entries.insertDraft({
      key: 'rank',
      payload: oldSeason(),
    });
    const row = entries.rows.find((r) => r.version === old.version)!;
    row.status = ConfigEntryStatus.RETIRED;
    row.approvedAt = new Date();

    const e = await err(
      service.rollback('rank', old.version, as(UserRole.ADMIN)),
    );
    expect(e).toBeInstanceOf(BadRequestException);
    expect(e.getResponse().code).toBe(CONFIG_STREAK_SCOPE_FIXED);
    expect((await config.get('rank')).streak_scope).toBe('session');

    // The old version opens with its own values (season, edited carry 70 %).
    const shown = await service.version('rank', old.version);
    expect(shown.payload).toMatchObject({
      streak_scope: 'season',
      soft_reset: { malik: { carry_pct: 70 } },
    });
    const history = await service.history('rank', { page: 1, limit: 10 });
    expect(history.data.map((v) => v.version)).toContain(old.version);
  });

  it('a live row that still holds season keeps its edited carry %, and "session" can replace it', async () => {
    const { service, entries, config } = await setup();
    // Legacy live row: the one Nischay may still have on a server.
    entries.rows.find((r) => r.key === 'rank')!.payload = oldSeason();
    await config.onModuleInit();
    const live = await config.getActive('rank', { fresh: true });
    expect(live.payload.soft_reset.malik.carry_pct).toBe(70);
    expect(live.payload.streak_scope).toBe('season');

    const fix = { ...carryChange(), streak_scope: 'session' as const };
    const draft = await service.createDraft('rank', fix, as(UserRole.DESIGN));
    await service.approve('rank', draft.version, as(UserRole.LEAD));
    await service.activate('rank', draft.version, as(UserRole.DESIGN));
    expect((await config.get('rank')).streak_scope).toBe('session');
  });
});

describe('scoring changes only through the GDD (BF68 A1, Lobby Config #2)', () => {
  const next = () => ({ ...SCORING_CONSTANTS_V1, break_below_speed_dkmh: 350 });

  it('refuses a draft for DESIGN and ADMIN, and writes nothing', async () => {
    const { service, entries, audit } = await setup();
    for (const role of [UserRole.DESIGN, UserRole.ADMIN]) {
      const e = await err(service.createDraft('scoring', next(), as(role)));
      expect(e).toBeInstanceOf(ConflictException);
      expect(e.getResponse().code).toBe(CONFIG_GDD_ONLY);
    }
    expect(entries.rows.filter((r) => r.key === 'scoring')).toHaveLength(1);
    expect(audit.record).not.toHaveBeenCalledWith(
      expect.objectContaining({
        target: expect.stringContaining('config:scoring'),
      }),
      expect.anything(),
    );
  });

  it('refuses go-live of a stored draft and a rollback, ADMIN included', async () => {
    const { service, entries, config } = await setup();
    // Rows written before the lock (or straight into the database).
    const draft = await entries.insertDraft({
      key: 'scoring',
      payload: next(),
    });
    const retired = await entries.insertDraft({
      key: 'scoring',
      payload: next(),
    });
    entries.rows.find(
      (r) => r.version === retired.version && r.key === 'scoring',
    )!.status = ConfigEntryStatus.RETIRED;
    for (const role of [UserRole.DESIGN, UserRole.ADMIN]) {
      const a = await err(service.activate('scoring', draft.version, as(role)));
      expect(a.getResponse().code).toBe(CONFIG_GDD_ONLY);
      const r = await err(
        service.rollback('scoring', retired.version, as(role)),
      );
      expect(r.getResponse().code).toBe(CONFIG_GDD_ONLY);
    }
    await expect(config.get('scoring')).resolves.toEqual(SCORING_CONSTANTS_V1);
  });

  it('validate says it is not allowed', async () => {
    const { service } = await setup();
    const v = await service.validate('scoring', next());
    expect(v).toMatchObject({ valid: false });
  });

  it('reading stays open: the live value, the history and the key list', async () => {
    const { service } = await setup();
    const key = await service.getKey('scoring');
    expect(key.active.payload).toEqual(SCORING_CONSTANTS_V1);
    const history = await service.history('scoring', { page: 1, limit: 10 });
    expect(history.total).toBe(1);
    const row = (await service.listKeys()).find((k) => k.key === 'scoring');
    expect(row).toMatchObject({ editors: [], active_version: 1 });
  });
});

describe('rental prices need LEAD approval (BF68 A2, Lobby Config #11)', () => {
  const live = async (config: RemoteConfigService) =>
    structuredClone((await config.getActive('store', { fresh: true })).payload);

  it('a rental price change is a draft that waits for LEAD; it shows its approval state', async () => {
    const { service, config } = await setup();
    const next = await live(config);
    next.rentals.prices.epic.d1 += 10;
    const draft = await service.createDraft(
      'store',
      next,
      as(UserRole.LIVE_OPS),
    );
    expect(draft.approval_required).toBe('store prices: Rental prices');

    const early = await err(
      service.activate('store', draft.version, as(UserRole.LIVE_OPS)),
    );
    expect(early).toBeInstanceOf(ConflictException);
    expect(early.getResponse().code).toBe(CONFIG_APPROVAL_REQUIRED);
    // ADMIN cannot sign it off either (BF61); LEAD can, then it goes live.
    const admin = await err(
      service.approve('store', draft.version, as(UserRole.ADMIN)),
    );
    expect(admin.getResponse().code).toBe(CONFIG_NOT_APPROVER);
    await service.approve('store', draft.version, as(UserRole.LEAD));
    await service.activate('store', draft.version, as(UserRole.LIVE_OPS));
    expect((await config.get('store')).rentals.prices.epic.d1).toBe(
      next.rentals.prices.epic.d1,
    );
  });

  it('the Test Drive budget and the lead times go live without approval', async () => {
    const { service, config } = await setup();
    const next = await live(config);
    next.rentals.test_drive_minutes = 15;
    next.rentals.expiring_hours.long = 48;
    const draft = await service.createDraft(
      'store',
      next,
      as(UserRole.LIVE_OPS),
    );
    expect(draft.approval_required).toBeNull();
    await service.activate('store', draft.version, as(UserRole.LIVE_OPS));
    expect((await config.get('store')).rentals.test_drive_minutes).toBe(15);
  });
});

describe('a started season is locked through the API (BF68 B1)', () => {
  afterEach(() => jest.restoreAllMocks());

  const withGuard = async () => {
    const ctx = await setup();
    // The guard lives on RankSeasonService (registered at start-up).
    new RankSeasonService(
      ctx.config,
      new ClockService(),
      {} as never,
    ).onModuleInit();
    return ctx;
  };
  const live = async (config: RemoteConfigService) =>
    structuredClone(
      (await config.getActive('season_calendar', { fresh: true })).payload,
    );

  it('refuses a draft, validate and go-live that change or remove a started season', async () => {
    const { service, config, entries } = await withGuard();
    // Mid February 2027 (Riyadh): season 1 is past, season 2 is running.
    jest
      .spyOn(ClockService.prototype, 'now')
      .mockReturnValue(new Date('2027-02-15T09:00:00Z'));
    const changed = await live(config);
    changed.seasons[1].passes = 1;
    const e = await err(
      service.createDraft('season_calendar', changed, as(UserRole.ADMIN)),
    );
    expect(e).toBeInstanceOf(BadRequestException);
    expect(e.getResponse().code).toBe('SEASON_STARTED');
    await expect(
      service.validate('season_calendar', changed),
    ).resolves.toMatchObject({ valid: false });

    const removed = await live(config);
    removed.seasons = removed.seasons.slice(0, 1);
    expect(
      (
        await err(
          service.createDraft('season_calendar', removed, as(UserRole.ADMIN)),
        )
      ).getResponse().code,
    ).toBe('SEASON_STARTED');

    // A draft that was stored earlier is refused at go-live too.
    const stored = await entries.insertDraft({
      key: 'season_calendar',
      payload: changed,
    });
    const g = await err(
      service.activate('season_calendar', stored.version, as(UserRole.ADMIN)),
    );
    expect(g.getResponse().code).toBe('SEASON_STARTED');
    expect(
      entries.rows.filter((r) => r.key === 'season_calendar'),
    ).toHaveLength(2);
  });

  it('refuses a rollback to a version that would change a season that has started (ADMIN too)', async () => {
    const { service, config } = await withGuard();
    const clock = jest.spyOn(ClockService.prototype, 'now');
    // Mid January 2027: season 2 has not started, so it can still be edited.
    clock.mockReturnValue(new Date('2027-01-15T09:00:00Z'));
    const edited = await live(config);
    edited.seasons[1].passes = 1;
    const a = await service.createDraft(
      'season_calendar',
      edited,
      as(UserRole.ADMIN),
    );
    await service.activate('season_calendar', a.version, as(UserRole.ADMIN));
    const back = await live(config);
    back.seasons[1].passes = 2;
    const b = await service.createDraft(
      'season_calendar',
      back,
      as(UserRole.ADMIN),
    );
    await service.activate('season_calendar', b.version, as(UserRole.ADMIN));

    // Mid February: season 2 is running. Version a (retired) differs from it.
    clock.mockReturnValue(new Date('2027-02-15T09:00:00Z'));
    const e = await err(
      service.rollback('season_calendar', a.version, as(UserRole.ADMIN)),
    );
    expect(e).toBeInstanceOf(BadRequestException);
    expect(e.getResponse().code).toBe('SEASON_STARTED');
    expect(
      (await config.getActive('season_calendar', { fresh: true })).version,
    ).toBe(b.version);
  });

  it('still allows a change to a season that has not started, and adding the next', async () => {
    const { service, config } = await withGuard();
    jest
      .spyOn(ClockService.prototype, 'now')
      .mockReturnValue(new Date('2027-02-15T09:00:00Z'));
    const next = await live(config);
    next.seasons[2].months = 3;
    next.seasons[2].passes = 3;
    next.seasons.push({ id: 4, start: '2027-07', months: 2, passes: 2 });
    const draft = await service.createDraft(
      'season_calendar',
      next,
      as(UserRole.ADMIN),
    );
    const done = await service.activate(
      'season_calendar',
      draft.version,
      as(UserRole.ADMIN),
    );
    expect(done.status).toBe(ConfigEntryStatus.ACTIVE);
  });
});

describe('Battle Pass cars are checked on write (BF68 item 6, Rule 15)', () => {
  const livePasses = async (config: RemoteConfigService) =>
    structuredClone(
      (await config.getActive('battle_passes', { fresh: true })).payload,
    );
  const setSlot = (
    cfg: Awaited<ReturnType<typeof livePasses>>,
    id: string,
    tier: number,
    track: 'free' | 'premium',
    code: string,
  ) => {
    cfg.passes.find((p) => p.id === id)!.tiers.find((t) => t.tier === tier)![
      track
    ] = code;
    return cfg;
  };

  it('refuses a draft, validate and go-live of a second Free car', async () => {
    const { service, config, entries } = await setup();
    const bad = setSlot(await livePasses(config), 'BP2', 28, 'free', 'CAR-004');
    const e = await err(
      service.createDraft('battle_passes', bad, as(UserRole.ADMIN)),
    );
    expect(e).toBeInstanceOf(BadRequestException);
    expect(e.getResponse().code).toBe(CONFIG_BP_CAR_RULE);
    await expect(service.validate('battle_passes', bad)).resolves.toMatchObject(
      { valid: false },
    );

    const stored = await entries.insertDraft({
      key: 'battle_passes',
      payload: bad,
    });
    const g = await err(
      service.activate('battle_passes', stored.version, as(UserRole.ADMIN)),
    );
    expect(g.getResponse().code).toBe(CONFIG_BP_CAR_RULE);
  });

  it('a Free Legendary and a Premium Royal car are refused; the shipped passes and a normal edit are not', async () => {
    const { service, config } = await setup();
    const free = setSlot(
      await livePasses(config),
      'BP2',
      28,
      'free',
      'CAR-005',
    );
    expect(
      (
        await err(
          service.createDraft('battle_passes', free, as(UserRole.ADMIN)),
        )
      ).getResponse().code,
    ).toBe(CONFIG_BP_CAR_RULE);
    const royal = setSlot(
      await livePasses(config),
      'BP2',
      1,
      'premium',
      'CAR-026',
    );
    expect(
      (
        await err(
          service.createDraft('battle_passes', royal, as(UserRole.ADMIN)),
        )
      ).getResponse().code,
    ).toBe(CONFIG_BP_CAR_RULE);

    const ok = await livePasses(config);
    ok.passes.find((p) => p.id === 'BP2')!.prices.premium_rg += 0;
    await expect(service.validate('battle_passes', ok)).resolves.toMatchObject({
      valid: true,
    });
  });

  it('a live pass that already breaks Rule 15 still opens and can be edited', async () => {
    const { service, config, entries } = await setup();
    // A legacy live row with 2 Free cars (written before this rule).
    const legacy = setSlot(
      await livePasses(config),
      'BP2',
      28,
      'free',
      'CAR-004',
    );
    entries.rows.find((r) => r.key === 'battle_passes')!.payload = legacy;
    await config.onModuleInit();
    const shown = await service.getKey('battle_passes');
    const bp2 = (shown.active.payload as typeof legacy).passes.find(
      (p) => p.id === 'BP2',
    )!;
    expect(bp2.tiers.find((t) => t.tier === 28)!.free).toBe('CAR-004');
    // The same payload is not held against a new draft.
    await expect(
      service.validate('battle_passes', legacy),
    ).resolves.toMatchObject({ valid: true });
    // A new violation on top of it is.
    const worse = setSlot(
      structuredClone(legacy),
      'BP2',
      28,
      'premium',
      'CAR-010',
    );
    await expect(
      service.validate('battle_passes', worse),
    ).resolves.toMatchObject({ valid: false });
  });
});

describe('a save made from an older version is refused (BF68 B2)', () => {
  const edit = async (config: RemoteConfigService, base: number) => {
    const cfg = structuredClone(await config.get('economy'));
    cfg.base_pay_rc += base;
    return cfg;
  };

  it('a draft, go-live and rollback from an older live version get 409 CONFIG_STALE_BASE', async () => {
    const { service, config } = await setup();
    const loaded = (await config.getActive('economy', { fresh: true })).version;
    // Someone else saves and goes live while this editor is still open.
    const theirs = await service.createDraft(
      'economy',
      await edit(config, 1),
      as(UserRole.ADMIN),
    );
    await service.activate('economy', theirs.version, as(UserRole.ADMIN));
    const live = (await config.getActive('economy', { fresh: true })).version;
    expect(live).not.toBe(loaded);

    const mine = await edit(config, 2);
    const d = await err(
      service.createDraft('economy', mine, as(UserRole.ADMIN), loaded),
    );
    expect(d).toBeInstanceOf(ConflictException);
    expect(d.getResponse()).toMatchObject({
      code: CONFIG_STALE_BASE,
      live_version: live,
      base_version: loaded,
    });
    expect(d.getResponse().message).toContain('Someone saved a newer version');

    // A draft made before, from the older view, cannot go live either.
    const old = await service.createDraft('economy', mine, as(UserRole.ADMIN));
    const g = await err(
      service.activate('economy', old.version, as(UserRole.ADMIN), loaded),
    );
    expect(g.getResponse().code).toBe(CONFIG_STALE_BASE);
    // Rollback: a version that was live before is retired; rolling back needs a fresh view too.
    const second = await service.createDraft(
      'economy',
      await edit(config, 4),
      as(UserRole.ADMIN),
    );
    await service.activate('economy', second.version, as(UserRole.ADMIN));
    const r = await err(
      service.rollback('economy', theirs.version, as(UserRole.ADMIN), live),
    );
    expect(r.getResponse().code).toBe(CONFIG_STALE_BASE);
    await expect(
      service.rollback(
        'economy',
        theirs.version,
        as(UserRole.ADMIN),
        second.version,
      ),
    ).resolves.toMatchObject({ status: 'active' });
  });

  it('the current live version is accepted: draft and go-live from a fresh view work', async () => {
    const { service, config } = await setup();
    const loaded = (await config.getActive('economy', { fresh: true })).version;
    const draft = await service.createDraft(
      'economy',
      await edit(config, 3),
      as(UserRole.ADMIN),
      loaded,
    );
    const live = await service.activate(
      'economy',
      draft.version,
      as(UserRole.ADMIN),
      loaded,
    );
    expect(live.status).toBe('active');
  });

  it('a client that sends no base version is not checked (old admin keeps saving)', async () => {
    const { service, config } = await setup();
    const theirs = await service.createDraft(
      'economy',
      await edit(config, 1),
      as(UserRole.ADMIN),
    );
    await service.activate('economy', theirs.version, as(UserRole.ADMIN));
    const draft = await service.createDraft(
      'economy',
      await edit(config, 2),
      as(UserRole.ADMIN),
    );
    await expect(
      service.activate('economy', draft.version, as(UserRole.ADMIN)),
    ).resolves.toMatchObject({ status: 'active' });
  });

  it('a draft made from an older live version cannot go live, whatever the client sends', async () => {
    const { service, config, entries } = await setup();
    // Two people each save a draft from the same live version.
    const mine = await service.createDraft(
      'economy',
      await edit(config, 1),
      as(UserRole.ADMIN),
    );
    const theirs = await service.createDraft(
      'economy',
      await edit(config, 2),
      as(UserRole.ADMIN),
    );
    await service.activate('economy', theirs.version, as(UserRole.ADMIN));
    // No base_version sent: the draft itself knows which version it came from.
    const e = await err(
      service.activate('economy', mine.version, as(UserRole.ADMIN)),
    );
    expect(e).toBeInstanceOf(ConflictException);
    expect(e.getResponse()).toMatchObject({
      code: CONFIG_STALE_BASE,
      message:
        'Someone saved a newer version. Reload and make your change again.',
    });
    expect((await config.getActive('economy', { fresh: true })).version).toBe(
      theirs.version,
    );

    // A version stored before the field existed is not checked.
    const legacy = await entries.insertDraft({
      key: 'economy',
      payload: await edit(config, 3),
    });
    entries.rows.find((r) => r.version === legacy.version)!.baseVersion = null;
    await expect(
      service.activate('economy', legacy.version, as(UserRole.ADMIN)),
    ).resolves.toMatchObject({ status: 'active' });

    // A rollback target is meant to replace what is live: never refused by this check.
    await expect(
      service.rollback('economy', theirs.version, as(UserRole.ADMIN)),
    ).resolves.toMatchObject({ status: 'active' });
  });

  it('the version view returns base_version: the live version a draft was made from', async () => {
    const { service, config } = await setup();
    const loaded = (await config.getActive('economy', { fresh: true })).version;
    const draft = await service.createDraft(
      'economy',
      await edit(config, 1),
      as(UserRole.ADMIN),
    );
    expect(draft.base_version).toBe(loaded);
    expect((await service.version('economy', draft.version)).base_version).toBe(
      loaded,
    );
    const detail = await service.getKey('economy');
    expect(
      detail.drafts.find((d) => d.version === draft.version)?.base_version,
    ).toBe(loaded);
  });

  it('the body takes base_version (also as a number string); a negative one is refused', () => {
    expect(
      parseBody(payloadBody, { payload: {}, base_version: '4' }),
    ).toMatchObject({
      base_version: 4,
    });
    expect(parseBody(reasonOnlyBody, { base_version: 0 })).toMatchObject({
      base_version: 0,
    });
    expect(
      parseBody(rollbackBody, { version: 2, base_version: 7 }).base_version,
    ).toBe(7);
    expect(() =>
      parseBody(payloadBody, { payload: {}, base_version: -1 }),
    ).toThrow();
    expect(
      parseBody(payloadBody, { payload: {} }).base_version,
    ).toBeUndefined();
  });
});

describe('SX-79: rank and economy drafts carry a GDD reference', () => {
  it('reads a GDD reference in the reason', () => {
    expect(hasGddRef('raise RC · GDD: Economy #4')).toBe(true);
    expect(hasGddRef('GDD Rank Algorithm #7')).toBe(true);
    expect(hasGddRef('raise RC')).toBe(false);
    expect(hasGddRef('GDD')).toBe(false);
    expect(hasGddRef(null)).toBe(false);
  });

  it('the error code is stable for the admin', () => {
    expect(CONFIG_GDD_REF_REQUIRED).toBe('CONFIG_GDD_REF_REQUIRED');
  });
});
