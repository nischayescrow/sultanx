import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  RemoteConfigService,
  upgradeStored,
} from '@/modules/config/config.service';
import {
  CONFIG_KEYS,
  CONFIG_REGISTRY,
  type ConfigKey,
  isConfigKey,
} from '@/modules/config/keys/registry';
import type { ConfigEntryRow } from '@/modules/config/repositories/config-entry.repository';
import {
  type ConfigActor,
  ConfigEntryStatus,
} from '@/modules/config/types/config.types';
import { MaintenanceService } from '@/modules/app-status/maintenance.service';
import { VersionPolicyService } from '@/modules/app-status/version-policy.service';
import type { Types } from 'mongoose';
import { abChangeActions } from '@/modules/config/ab-governance';
import { newBattlePassCarIssues } from '@/modules/config/keys/battle-passes.schema';
import type { AbRoleAction } from '@/modules/config/keys/ab-roles.schema';
import { UserRole } from '@/modules/user/schemas/user.schema';
import { UserService } from '@/modules/user/user.service';
import type { HistoryQuery } from './dto/config-admin.schemas';
import type {
  ConfigKeySummary,
  ConfigValidation,
  ConfigVersionView,
  StaffRoleName,
} from './types/config-admin.types';

export const CONFIG_NOT_EDITOR = 'CONFIG_NOT_EDITOR';
export const CONFIG_DEDICATED_ROUTE = 'CONFIG_DEDICATED_ROUTE';
export const CONFIG_REASON_REQUIRED = 'CONFIG_REASON_REQUIRED';
/** SX-79 · PC1 MF1 A6: an Economy or Rank draft without a GDD reference. */
export const CONFIG_GDD_REF_REQUIRED = 'CONFIG_GDD_REF_REQUIRED';
export const CONFIG_APPROVAL_REQUIRED = 'CONFIG_APPROVAL_REQUIRED';
export const CONFIG_NOT_APPROVER = 'CONFIG_NOT_APPROVER';
/** BF61 A2-I2: the login that drafted a version cannot approve it. */
export const CONFIG_SELF_APPROVAL = 'CONFIG_SELF_APPROVAL';
export const AB_ROLE_DENIED = 'AB_ROLE_DENIED';
/** BF68 A1: a key that changes only through the GDD (`gddOnly`, scoring). */
export const CONFIG_GDD_ONLY = 'CONFIG_GDD_ONLY';
/** §139 update 10: the RankXP win streak is fixed to "session" by the GDD. */
export const CONFIG_STREAK_SCOPE_FIXED = 'CONFIG_STREAK_SCOPE_FIXED';
/** BF68 item 6: Battle Pass Rules #15 (cars per pass), checked on write. */
export const CONFIG_BP_CAR_RULE = 'CONFIG_BP_CAR_RULE';
/** BF68 B2: the live version moved on since the editor loaded it. */
export const CONFIG_STALE_BASE = 'CONFIG_STALE_BASE';

/** Keys whose writers come from `ab_roles` per action, not `editors`. */
const AB_KEY: ConfigKey = 'ab';

/** The staff member calling the admin API (AdminGuard sets the role). */
export interface StaffActor extends ConfigActor {
  role: UserRole;
}

/**
 * Generic config admin API (T35): list, read, validate, draft, approve,
 * activate, history and rollback for every key in `CONFIG_REGISTRY`.
 *
 * - Drafting and activating need the key's registry `editors` (ADMIN always);
 *   `ab` instead needs the `ab_roles` list of each action the change makes
 *   (M26, Maulik §65 M1).
 * - Approving (BF61, Lobby Config #11, Ashish 2026-12-14): only LEAD gives
 *   LEAD approvals, ADMIN no longer; `ab` keeps its `ab_roles.approve` list
 *   for Low / Medium, but a High-tier sign-off is LEAD only. For every key
 *   the login that drafted a version can never approve it.
 * - Changes the registry `approval` rule flags need that LEAD sign-off before
 *   they go live; go-live re-reads the approver's role now (an older ADMIN
 *   approval does not count, Maulik §139 update 1) and refuses a sign-off
 *   by the drafter.
 * - `RemoteConfigService` writes the audit rows, publishes `config:changed`
 *   and clears the caches, so `/config/client` serves a new ETag at once.
 * - `maintenance` and `version_policy` also push to clients here; their
 *   dedicated routes (`AppStatusAdminController`) stay for the usual edits.
 */
@Injectable()
export class ConfigAdminService {
  constructor(
    private readonly config: RemoteConfigService,
    private readonly maintenance: MaintenanceService,
    private readonly versionPolicy: VersionPolicyService,
    @Inject(forwardRef(() => UserService))
    private readonly users: UserService,
  ) {}

  async listKeys(): Promise<ConfigKeySummary[]> {
    return Promise.all(
      CONFIG_KEYS.map(async (key) => {
        const def = CONFIG_REGISTRY[key];
        const [active, drafts] = await Promise.all([
          this.config.getActive(key, { fresh: true }),
          this.config.drafts(key),
        ]);
        return {
          key,
          description: def.description,
          // A GDD-only key (scoring) has no editor, ADMIN included (BF68 A1).
          editors: gddOnlyOf(key)
            ? []
            : ['ADMIN', ...def.editors.map(roleName)],
          approval_rules: 'approval' in def,
          active_version: active.version,
          drafts: drafts.length,
        };
      }),
    );
  }

  /** Active payload plus the drafts waiting to go live. */
  async getKey(raw: string): Promise<{
    key: ConfigKey;
    active: ConfigVersionView;
    drafts: ConfigVersionView[];
  }> {
    const key = keyOf(raw);
    const active = await this.config.getActive(key, { fresh: true });
    const drafts = await this.config.drafts(key);
    const activeRow =
      active.version === 0
        ? null
        : await this.config.entry(key, active.version);
    return {
      key,
      active: activeRow
        ? this.view(key, activeRow, active.payload, true)
        : defaultView(key, active.payload),
      drafts: drafts.map((row) => this.view(key, row, active.payload, false)),
    };
  }

  async history(
    raw: string,
    query: HistoryQuery,
  ): Promise<{ data: ConfigVersionView[]; total: number }> {
    const key = keyOf(raw);
    const active = await this.config.getActive(key, { fresh: true });
    const { rows, total } = await this.config.history(key, {
      limit: query.limit,
      skip: (query.page - 1) * query.limit,
    });
    return {
      data: rows.map((row) => this.view(key, row, active.payload, false)),
      total,
    };
  }

  async version(raw: string, version: number): Promise<ConfigVersionView> {
    const key = keyOf(raw);
    const [row, active] = await Promise.all([
      this.config.entry(key, version),
      this.config.getActive(key, { fresh: true }),
    ]);
    return this.view(key, row, active.payload, true);
  }

  /**
   * Schema and transition rules only; nothing is written. Guard refusals
   * (400, or 409 such as the M7 season boundary) come back as issues.
   */
  async validate(raw: string, payload: unknown): Promise<ConfigValidation> {
    const key = keyOf(raw);
    try {
      assertNotGddOnly(key);
      assertRankStreakSession(key, payload);
      await this.assertBattlePassCars(key, payload);
      const next = await this.config.check(key, payload);
      const active = await this.config.getActive(key, { fresh: true });
      return {
        valid: true,
        approval_required: approvalReason(key, next, active.payload),
      };
    } catch (err) {
      if (
        !(err instanceof BadRequestException) &&
        !(err instanceof ConflictException)
      ) {
        throw err;
      }
      return { valid: false, issues: issuesOf(err) };
    }
  }

  /**
   * BF68 B2: a save made from an older live version is refused. `baseVersion`
   * is the live version the editor loaded. A client that sends none is NOT
   * checked, on purpose: backend and admin are deployed at different times,
   * and an admin from before this change must keep saving. Only the paths that
   * take a whole payload or a stored version from an editor use it (draft,
   * go-live, rollback); the other writers (maintenance, version policy,
   * prosperity, ranked activation, A/B, notifications, season guard) patch the
   * live value on the server and never hold an older copy.
   */
  private async assertFreshBase(
    key: ConfigKey,
    baseVersion: number | undefined,
  ): Promise<void> {
    if (baseVersion === undefined) return;
    const live = (await this.config.getActive(key, { fresh: true })).version;
    if (live !== baseVersion) this.staleBase(key, live, baseVersion);
  }

  private staleBase(key: ConfigKey, live: number, base: number): never {
    throw new ConflictException({
      code: CONFIG_STALE_BASE,
      message:
        'Someone saved a newer version. Reload and make your change again.',
      key,
      live_version: live,
      base_version: base,
    });
  }

  /**
   * BF68 B2: a draft was made from the version that was live when it was
   * saved (`baseVersion` on the row). If another version is live now, going
   * live would overwrite it with a copy that never saw its changes: refused,
   * whatever the client sends. A rollback target is exempt (it is meant to
   * replace what is live), and so is a version stored before the field existed.
   */
  private async assertDraftBase(
    key: ConfigKey,
    row: ConfigEntryRow,
  ): Promise<void> {
    if (row.status !== ConfigEntryStatus.DRAFT) return;
    if (row.baseVersion === null || row.baseVersion === undefined) return;
    const live = (await this.config.getActive(key, { fresh: true })).version;
    if (live !== row.baseVersion) this.staleBase(key, live, row.baseVersion);
  }

  async createDraft(
    raw: string,
    payload: unknown,
    actor: StaffActor,
    baseVersion?: number,
  ): Promise<ConfigVersionView> {
    const key = keyOf(raw);
    assertCanWrite(key, actor);
    assertGddRef(key, actor);
    await this.assertFreshBase(key, baseVersion);
    assertRankStreakSession(key, payload);
    await this.assertBattlePassCars(key, payload);
    if (key === AB_KEY) {
      await this.assertAbRoles(this.config.validate(key, payload), actor);
    }
    const draft = await this.config.createDraft(key, payload, actor);
    return this.version(key, draft.version);
  }

  /**
   * LEAD sign-off on a draft or a retired version (BF61: ADMIN no longer; for
   * `ab`, `ab_roles.approve` with High tier LEAD only); never by the login
   * that drafted it.
   */
  async approve(
    raw: string,
    version: number,
    actor: StaffActor,
  ): Promise<ConfigVersionView> {
    const key = keyOf(raw);
    if (key === AB_KEY) {
      await this.assertAbAction(['approve'], actor);
      await this.assertHighTierSigner(version, actor);
    } else {
      const approvers = approversOf(key);
      if (!approvers.includes(actor.role)) {
        throw new ForbiddenException({
          code: CONFIG_NOT_APPROVER,
          message: `Only ${approvers.map(roleName).join(', ')} can approve config "${key}"`,
        });
      }
    }
    const row = await this.config.entry(key, version);
    assertNotDrafter(key, row, actor.actorId);
    await this.config.approve(key, version, actor);
    return this.version(key, version);
  }

  /** Makes a draft live. */
  async activate(
    raw: string,
    version: number,
    actor: StaffActor,
    baseVersion?: number,
  ): Promise<ConfigVersionView> {
    const key = keyOf(raw);
    assertCanWrite(key, actor);
    const row = await this.config.entry(key, version);
    if (row.status === ConfigEntryStatus.RETIRED) {
      throw new ConflictException({
        code: 'CONFIG_USE_ROLLBACK',
        message: `v${version} was live before; use rollback to restore it`,
      });
    }
    return this.goLive(key, row, actor, baseVersion);
  }

  /** Makes a retired version live again (it is re-checked like a new change). */
  async rollback(
    raw: string,
    version: number,
    actor: StaffActor,
    baseVersion?: number,
  ): Promise<ConfigVersionView> {
    const key = keyOf(raw);
    assertCanWrite(key, actor);
    const row = await this.config.entry(key, version);
    if (row.status !== ConfigEntryStatus.RETIRED) {
      throw new ConflictException({
        code: 'CONFIG_NOT_RETIRED',
        message: `v${version} is ${row.status}; only a retired version can be rolled back to`,
      });
    }
    return this.goLive(key, row, actor, baseVersion);
  }

  private async goLive(
    key: ConfigKey,
    row: ConfigEntryRow,
    actor: StaffActor,
    baseVersion?: number,
  ): Promise<ConfigVersionView> {
    if (row.status !== ConfigEntryStatus.ACTIVE) {
      await this.assertFreshBase(key, baseVersion);
      await this.assertDraftBase(key, row);
      // The stored row is read as it is: an old version that holds "season"
      // still opens in the history, but it can never go live again (§139 u10).
      assertRankStreakSession(key, row.payload);
      await this.assertBattlePassCars(key, row.payload);
      const next = this.config.validate(key, upgradeStored(key, row.payload));
      if (key === AB_KEY) await this.assertAbRoles(next, actor);
      const active = await this.config.getActive(key, { fresh: true });
      const reason = approvalReason(key, next, active.payload);
      if (reason && !row.approvedAt) {
        throw new ConflictException({
          code: CONFIG_APPROVAL_REQUIRED,
          message: `LEAD approval required (${reason})`,
          reason,
        });
      }
      // BF61 (Maulik §139 update 1): the sign-off counts only when the
      // approver is LEAD now and did not draft this version.
      if (reason) {
        const approver = idOf(row.approvedBy);
        assertNotDrafter(key, row, approver);
        const role = approver ? await this.users.getStaffRole(approver) : null;
        if (role !== UserRole.LEAD) {
          throw new ConflictException({
            code: CONFIG_APPROVAL_REQUIRED,
            message: `LEAD approval required (${reason}); the sign-off on v${row.version} is not by a LEAD, so Bilkesh approves it again`,
            reason,
          });
        }
      }
      await this.config.activate(key, row.version, actor);
      await this.push(key);
    }
    return this.version(key, row.version);
  }

  /**
   * BF34a #15 (GDD A/B Governance "Admin roles": High = DESIGN review, then
   * LEAD approves): an `ab` version that needs sign-off (a High-tier change)
   * is signed by LEAD only (BF61, Lobby Config #11: ADMIN no longer), even
   * though `ab_roles.approve` also lists DESIGN (the Low / Medium reviewer).
   */
  private async assertHighTierSigner(
    version: number,
    actor: StaffActor,
  ): Promise<void> {
    if (actor.role === UserRole.LEAD) return;
    const row = await this.config.entry(AB_KEY, version);
    const parsed = CONFIG_REGISTRY[AB_KEY].schema.safeParse(
      upgradeStored(AB_KEY, row.payload),
    );
    if (!parsed.success) return;
    const active = await this.config.getActive(AB_KEY, { fresh: true });
    const reason = approvalReason(AB_KEY, parsed.data, active.payload);
    if (reason) {
      throw new ForbiddenException({
        code: AB_ROLE_DENIED,
        message: `${roleName(actor.role)} cannot sign off this change (${reason}): High tier is approved by the Live Ops manager (LEAD)`,
        actions: ['approve'],
      });
    }
  }

  /**
   * The actor's role must be in `ab_roles` for every action this `ab`
   * change makes (a change with no effect counts as `edit`).
   */
  private async assertAbRoles(next: unknown, actor: StaffActor): Promise<void> {
    const active = await this.config.getActive('ab', { fresh: true });
    const actions = [
      ...abChangeActions(
        next as Parameters<typeof abChangeActions>[0],
        active.payload,
      ),
    ];
    await this.assertAbAction(actions.length > 0 ? actions : ['edit'], actor);
  }

  private async assertAbAction(
    actions: AbRoleAction[],
    actor: StaffActor,
  ): Promise<void> {
    const roles = (await this.config.getActive('ab_roles', { fresh: true }))
      .payload;
    const name = roleName(actor.role);
    const denied = actions.filter(
      (a) => !(roles[a] as readonly string[]).includes(name),
    );
    if (denied.length > 0) {
      throw new ForbiddenException({
        code: AB_ROLE_DENIED,
        message: `${name} cannot ${denied.join(', ')} experiments (ab_roles: ${denied
          .map((a) => `${a} = ${roles[a].join(', ')}`)
          .join('; ')})`,
        actions: denied,
      });
    }
  }

  /**
   * BF68 item 6 (Battle Pass Rules #15): a draft, go-live or rollback may not
   * ADD a pass with more than 1 Free car or 1 Premium car, or a Free car that
   * is not Rare / a Premium car that is not Legendary. Violations the live
   * payload already has are not held against a change (an old pass must still
   * be editable), and a payload that fails the schema is left to the normal
   * validation.
   */
  private async assertBattlePassCars(
    key: ConfigKey,
    payload: unknown,
  ): Promise<void> {
    if (key !== 'battle_passes') return;
    const schema = CONFIG_REGISTRY.battle_passes.schema;
    const parsed = schema.safeParse(upgradeStored(key, payload));
    if (!parsed.success) return;
    const active = await this.config.getActive('battle_passes', {
      fresh: true,
    });
    const fresh = newBattlePassCarIssues(
      parsed.data.passes,
      active.payload.passes,
    );
    if (fresh.length > 0) {
      throw new BadRequestException({
        code: CONFIG_BP_CAR_RULE,
        message: `Battle Pass Rules #15: ${fresh.map((i) => i.message).join('; ')}`,
        issues: fresh.map((i) => ({
          path: i.path.join('.'),
          message: i.message,
        })),
      });
    }
  }

  /** Client pushes for the keys that gate the whole app. */
  private async push(key: ConfigKey): Promise<void> {
    if (key === 'maintenance') await this.maintenance.pushActivated();
    if (key === 'version_policy') await this.versionPolicy.pushActivated();
  }

  private view(
    key: ConfigKey,
    row: ConfigEntryRow,
    activePayload: unknown,
    withPayload: boolean,
  ): ConfigVersionView {
    // Stored payloads are shown in today's shape (registry `upgradeStored`).
    const parsed = CONFIG_REGISTRY[key].schema.safeParse(
      upgradeStored(key, row.payload),
    );
    const approval =
      parsed.success && row.status !== ConfigEntryStatus.ACTIVE
        ? approvalReason(key, parsed.data, activePayload)
        : null;
    return {
      key,
      version: row.version,
      status: row.status,
      ...(withPayload
        ? { payload: parsed.success ? parsed.data : row.payload }
        : {}),
      created_by: idOf(row.createdBy),
      created_at: isoOf(row.createdAt),
      activated_by: idOf(row.activatedBy),
      activated_at: isoOf(row.activatedAt),
      retired_at: isoOf(row.retiredAt),
      reason: row.reason ?? null,
      approved_by: idOf(row.approvedBy),
      approved_at: isoOf(row.approvedAt),
      approval_reason: row.approvalReason ?? null,
      base_version: row.baseVersion ?? null,
      approval_required: approval,
    };
  }
}

function keyOf(raw: string): ConfigKey {
  if (!isConfigKey(raw)) {
    throw new NotFoundException(`Unknown config key "${raw}"`);
  }
  return raw;
}

/** Editors only; keys with a dedicated route or a mandatory reason say so. */
function assertCanWrite(key: ConfigKey, actor: StaffActor): void {
  assertNotGddOnly(key);
  const def: { writeVia?: string; reasonRequired?: boolean } =
    CONFIG_REGISTRY[key];
  if (def.writeVia) {
    throw new ConflictException({
      code: CONFIG_DEDICATED_ROUTE,
      message: `config "${key}" is changed only through ${def.writeVia}`,
    });
  }
  if (
    key !== AB_KEY &&
    actor.role !== UserRole.ADMIN &&
    !CONFIG_REGISTRY[key].editors.includes(actor.role)
  ) {
    throw new ForbiddenException({
      code: CONFIG_NOT_EDITOR,
      message: `${roleName(actor.role)} cannot edit config "${key}"`,
    });
  }
  if (def.reasonRequired && !actor.reason?.trim()) {
    throw new BadRequestException({
      code: CONFIG_REASON_REQUIRED,
      message: `config "${key}" needs a reason`,
    });
  }
}

/**
 * A GDD reference in a reason: "GDD" followed by at least 3 characters of
 * reference ("GDD: Economy #4", "GDD Rank Rewards R4"). The admin form sends
 * "<reason> · GDD: <ref>".
 */
export function hasGddRef(reason: string | null | undefined): boolean {
  return /\bGDD\b[\s:#§\-–—]*\S.{2,}/i.test(reason ?? '');
}

/** SX-79: Economy and Rank drafts need a reason with a GDD reference. */
function assertGddRef(key: ConfigKey, actor: StaffActor): void {
  const def: { gddRefRequired?: boolean } = CONFIG_REGISTRY[key];
  if (def.gddRefRequired && !hasGddRef(actor.reason)) {
    throw new BadRequestException({
      code: CONFIG_GDD_REF_REQUIRED,
      message: `config "${key}" needs a reason with a GDD reference (e.g. "GDD: Economy #4"): these values change in the GDD first`,
    });
  }
}

/** The "only through the GDD" text of `key`, or undefined. */
function gddOnlyOf(key: ConfigKey): string | undefined {
  const def: { gddOnly?: string } = CONFIG_REGISTRY[key];
  return def.gddOnly;
}

/**
 * BF68 A1 (Lobby Config #2): scoring changes only through the GDD. A draft,
 * go-live and rollback are refused for every role, ADMIN included; reading the
 * live value and the history is not affected.
 */
function assertNotGddOnly(key: ConfigKey): void {
  const how = gddOnlyOf(key);
  if (how) {
    throw new ConflictException({
      code: CONFIG_GDD_ONLY,
      message: `config "${key}" cannot be changed here; it changes only through ${how}`,
      issues: [{ path: '', message: `changes only through ${how}` }],
    });
  }
}

/**
 * §139 update 10 (GDD, RA Formulas #7): the win streak counts per session, so
 * `streak_scope: 'season'` may never be drafted, go live or come back by a
 * rollback. A separate check on the raw payload on purpose: narrowing
 * `rankSchema` would make `ConfigService.toVersion` fall back to the whole
 * default rank config when a live row still holds "season", and mapping it in
 * `upgradeStoredRank` would let a rollback pass as "session" without a word.
 */
function assertRankStreakSession(key: ConfigKey, payload: unknown): void {
  if (key !== 'rank') return;
  const scope =
    payload && typeof payload === 'object'
      ? (payload as { streak_scope?: unknown }).streak_scope
      : undefined;
  if (scope === 'season') {
    throw new BadRequestException({
      code: CONFIG_STREAK_SCOPE_FIXED,
      message:
        'The win streak scope is fixed to "session" by the GDD; "season" cannot be drafted, go live or be rolled back to',
      issues: [
        {
          path: 'streak_scope',
          message: 'must be "session" (fixed by the GDD)',
        },
      ],
    });
  }
}

/**
 * Who gives the sign-off on `key`: registry `approvers`, else LEAD only
 * (BF61, Lobby Config #11: every approval is a LEAD approval; ADMIN not
 * implied).
 */
function approversOf(key: ConfigKey): readonly UserRole[] {
  const def: { approvers?: readonly UserRole[] } = CONFIG_REGISTRY[key];
  return def.approvers ?? [UserRole.LEAD];
}

/**
 * BF61 A2-I2 (Ashish 2026-12-14, Lobby Config #11): the same login can never
 * draft and approve one change, whatever the role.
 */
function assertNotDrafter(
  key: ConfigKey,
  row: ConfigEntryRow,
  approverId: string | null | undefined,
): void {
  const drafter = idOf(row.createdBy);
  if (drafter && approverId && drafter === approverId) {
    throw new ForbiddenException({
      code: CONFIG_SELF_APPROVAL,
      message: `The login that drafted ${key} v${row.version} cannot approve it`,
    });
  }
}

/** Registry rule for `key`; null when the change needs no sign-off. */
function approvalReason(
  key: ConfigKey,
  next: unknown,
  current: unknown,
): string | null {
  const rule = CONFIG_REGISTRY[key] as {
    approval?: (n: unknown, c: unknown) => string | null;
  };
  return rule.approval ? rule.approval(next, current) : null;
}

function issuesOf(
  err: BadRequestException | ConflictException,
): Array<{ path: string; message: string }> {
  const body = err.getResponse() as {
    message?: unknown;
    issues?: Array<{ path: string; message: string }>;
  };
  if (body.issues) return body.issues;
  return [
    {
      path: '',
      message: typeof body.message === 'string' ? body.message : err.message,
    },
  ];
}

function defaultView(key: ConfigKey, payload: unknown): ConfigVersionView {
  return {
    key,
    version: 0,
    status: 'default',
    payload,
    created_by: null,
    created_at: null,
    activated_by: null,
    activated_at: null,
    retired_at: null,
    reason: 'registry default (no stored version)',
    approved_by: null,
    approved_at: null,
    approval_reason: null,
    base_version: null,
    approval_required: null,
  };
}

const ROLE_NAMES: Record<UserRole, StaffRoleName> = {
  [UserRole.ADMIN]: 'ADMIN',
  [UserRole.LIVE_OPS]: 'LIVE_OPS',
  [UserRole.DESIGN]: 'DESIGN',
  [UserRole.MARKETING]: 'MARKETING',
  [UserRole.VIEWER]: 'VIEWER',
  [UserRole.LEAD]: 'LEAD',
  [UserRole.SUPPORT]: 'SUPPORT',
  [UserRole.QA]: 'QA',
};

function roleName(role: UserRole): StaffRoleName {
  return ROLE_NAMES[role];
}

function idOf(id: Types.ObjectId | null | undefined): string | null {
  return id ? id.toString() : null;
}

function isoOf(at: Date | null | undefined): string | null {
  return at ? new Date(at).toISOString() : null;
}
