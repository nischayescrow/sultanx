import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { RemoteConfigService } from '../config/config.service';
import { AbService } from '../config/ab.service';
import { abNextTermStart, abTermStart } from '../config/ab-hooks';
import type { AbRoleAction } from '../config/keys/ab-roles.schema';
import type { AbConfig, AbExperiment } from '../config/keys/ab.schema';
import { UserRole } from '../user/schemas/user.schema';
import { AdminAuditService } from '../admin-audit/admin-audit.service';
import {
  AB_DECIDED_STATES,
  AB_GRADUATION_PARAMS,
  approvalGap,
  approvalProgress,
  collisions,
  nextShipPct,
  soakEndsAt,
  specGaps,
  type Collision,
} from './ab-admin.rules';
import {
  AbAdminRepository,
  type AbAutostopRow,
  type AbDecisionRow,
  type AbSpecRow,
  type AbVariantRow,
} from './ab-admin.repository';
import type { RolloutBody, SpecBody } from './dto/ab-admin.dto';
import type { AbRollout } from './schemas/ab-admin.schemas';

export interface AbStaff {
  actorId: string | null;
  role: UserRole;
}

/** States that stop a test (pause, stop): term tests finish the term first. */
const AB_STOPPED = new Set<string>(['paused', 'concluded', 'rolled_out']);

/** States in which the Builder spec may still change (before approval). */
const SPEC_OPEN = new Set<string | null>([null, 'draft', 'review']);

const oid = (id: string | null) =>
  id && Types.ObjectId.isValid(id) ? new Types.ObjectId(id) : null;
const iso = (d: Date | null | undefined) =>
  d ? new Date(d).toISOString() : null;

/**
 * M26 (Maulik §65 M2): A/B governance on top of the `ab` registry. Specs,
 * reviewer verdicts, decisions and auto-stop rules live in their own
 * collections; state, traffic and variant params change only through the
 * T35 config API (approval + audit). This service also guards `ab` state
 * changes: review needs a complete spec and a clean freeze check, approved
 * needs the tier's approvers, running needs approved first, concluded /
 * rolled out need a decision-log row. Roles per action come from `ab_roles`.
 */
@Injectable()
export class AbAdminService implements OnModuleInit {
  private readonly logger = new Logger(AbAdminService.name);

  constructor(
    private readonly config: RemoteConfigService,
    private readonly repo: AbAdminRepository,
    // BF16 (Maulik §83 #3): registry at a term start, for `takes_effect_at`.
    @Optional() private readonly ab?: AbService,
    // BF34a NEW-12: every auto-stop limit edit gets its own audit row.
    @Optional() private readonly audit?: AdminAuditService,
  ) {}

  onModuleInit(): void {
    this.config.registerGuard('ab', (next, current) =>
      this.guardStates(next, current),
    );
    // BF34a #15: who submitted each experiment for review, and when.
    this.config.onChange((m) => {
      if (m.key !== 'ab') return;
      this.recordSubmissions(m.version).catch((err: unknown) =>
        this.logger.error(
          `AB_SUBMITTED_RECORD_FAILED v=${m.version}: ${String(err)}`,
        ),
      );
    });
  }

  /**
   * BF34a #15 (ADM-31 "Submitted · user · date"): when an `ab` version goes
   * live, each experiment it puts in review opens a review round (the
   * version's drafter, else its activator; the activation time) unless one
   * is open; each one back in draft closes its round. Runs on every replica
   * (conditional writes, same values).
   */
  async recordSubmissions(version: number): Promise<void> {
    const [row, live] = await Promise.all([
      this.config.entry('ab', version),
      this.config.getVersion('ab', version),
    ]);
    const by = row.createdBy ?? row.activatedBy ?? null;
    const at = row.activatedAt ? new Date(row.activatedAt) : new Date();
    for (const exp of live.payload.experiments) {
      if (exp.state === 'review') {
        await this.repo.markSubmitted(
          exp.exp_id,
          by ? oid(by.toString()) : null,
          at,
          version,
        );
      } else if (exp.state === 'draft') {
        await this.repo.closeSubmission(exp.exp_id);
      }
    }
  }

  /** Every registry experiment with its spec, notes and decision (ADM-30…38). */
  async list() {
    const [ab, specs, notes, decisions] = await Promise.all([
      this.config.get('ab'),
      this.repo.allSpecs(),
      this.repo.variantNotes(),
      this.repo.allDecisions(),
    ]);
    const spec = new Map(specs.map((s) => [s.expId, s]));
    const decision = new Map(decisions.map((d) => [d.expId, d]));
    const registry = new Set(ab.experiments.map((e) => e.exp_id));
    const effect = await Promise.all(
      ab.experiments.map((e) => this.takesEffectAt(e)),
    );
    return {
      experiments: ab.experiments.map((e, i) =>
        this.view(
          e,
          spec.get(e.exp_id) ?? null,
          notes.filter((n) => n.expId === e.exp_id),
          decision.get(e.exp_id) ?? null,
          effect[i],
        ),
      ),
      /** Specs saved in the Builder whose experiment is not in `ab` yet. */
      unregistered_specs: specs
        .filter((s) => !registry.has(s.expId))
        .map((s) =>
          this.draftOnlyView(
            s.expId,
            s,
            notes.filter((n) => n.expId === s.expId),
          ),
        ),
    };
  }

  async detail(expId: string) {
    const [ab, spec, notes, decision] = await Promise.all([
      this.config.get('ab'),
      this.repo.spec(expId),
      this.repo.variantNotes(expId),
      this.repo.decision(expId),
    ]);
    const exp = ab.experiments.find((e) => e.exp_id === expId);
    if (!exp && !spec)
      throw new NotFoundException(`${expId} is not in the registry`);
    return {
      ...(exp
        ? this.view(exp, spec, notes, decision, await this.takesEffectAt(exp))
        : this.draftOnlyView(expId, spec, notes)),
      collisions: exp ? await this.collisionsFor(exp, spec) : [],
    };
  }

  /** Builder save: spec + variant names; clears verdicts (re-review). */
  async saveSpec(expId: string, body: SpecBody, actor: AbStaff) {
    const [exp, spec] = await Promise.all([
      this.registryExp(expId),
      this.repo.spec(expId),
    ]);
    await this.assertRole(exp || spec ? 'edit' : 'create', actor);
    if (!SPEC_OPEN.has(exp?.state ?? null)) {
      throw new ConflictException({
        code: 'AB_SPEC_LOCKED',
        message: `${expId} is ${exp?.state}: the spec is fixed after approval (shift plans in the Calendar)`,
      });
    }
    await this.repo.saveSpec(
      expId,
      {
        hypothesis: body.hypothesis,
        system: body.system,
        primaryMetricId: body.primary_metric_id,
        guardrailIds: body.guardrail_ids,
        decisionRule: body.decision_rule,
        exposureEvent: body.exposure_event,
        owner: body.owner,
        plannedStart: body.planned_start ? new Date(body.planned_start) : null,
        plannedEnd: body.planned_end ? new Date(body.planned_end) : null,
        sampleSize: body.sample_size,
      },
      oid(actor.actorId),
      true,
    );
    await this.repo.saveVariantNotes(expId, body.variants);
    return this.detail(expId);
  }

  /** Calendar "shift plans": planned dates only, until the test is decided. */
  async shiftPlan(
    expId: string,
    dates: { planned_start: string; planned_end: string },
    actor: AbStaff,
  ) {
    await this.assertRole('edit', actor);
    const [exp, spec] = await Promise.all([
      this.registryExp(expId),
      this.repo.spec(expId),
    ]);
    if (!spec) throw new NotFoundException(`${expId} has no spec yet`);
    if (exp && AB_DECIDED_STATES.has(exp.state)) {
      throw new ConflictException({
        code: 'AB_SPEC_LOCKED',
        message: `${expId} is ${exp.state}`,
      });
    }
    await this.repo.saveSpec(
      expId,
      {
        plannedStart: new Date(dates.planned_start),
        plannedEnd: new Date(dates.planned_end),
      },
      oid(actor.actorId),
      false,
    );
    return this.detail(expId);
  }

  /**
   * Review queue verdict (approve / reject with comment). Only while the
   * experiment is in review; the admin site re-asks the password first.
   */
  async review(
    expId: string,
    verdict: { decision: 'approve' | 'reject'; comment: string },
    actor: AbStaff,
  ) {
    await this.assertRole('approve', actor);
    const exp = await this.registryExp(expId);
    if (exp?.state !== 'review') {
      throw new ConflictException({
        code: 'AB_NOT_IN_REVIEW',
        message: `${expId} is ${exp?.state ?? 'not in the registry'}; verdicts are given in review`,
      });
    }
    const by = oid(actor.actorId);
    if (!by) throw new ForbiddenException();
    const spec = await this.repo.spec(expId);
    if (!spec) {
      throw new NotFoundException(`${expId} has no spec`);
    }
    // BF61 (Lobby Config #11, Ashish 2026-12-14): for every approval the
    // login that drafted the change (wrote the spec or sent it to review)
    // can never approve it.
    const drafters = [spec.updatedBy, spec.submittedBy]
      .filter((id): id is NonNullable<typeof id> => !!id)
      .map(String);
    if (verdict.decision === 'approve' && drafters.includes(String(by))) {
      throw new ForbiddenException({
        code: 'AB_SELF_APPROVAL',
        message: `The login that drafted ${expId} cannot approve it`,
      });
    }
    await this.repo.addApproval(expId, {
      by,
      role: UserRole[actor.role],
      decision: verdict.decision,
      comment: verdict.comment,
      at: new Date(),
    });
    return this.detail(expId);
  }

  /** Arm or disarm auto-stop (Low / Medium only; High is always armed). */
  async arm(expId: string, armed: boolean, actor: AbStaff) {
    await this.assertRole('edit', actor);
    const exp = await this.registryExp(expId);
    if (!exp) throw new NotFoundException(`${expId} is not in the registry`);
    if (!armed && exp.risk_tier !== 'low' && exp.risk_tier !== 'medium') {
      throw new ConflictException({
        code: 'AB_AUTOSTOP_ALWAYS_ARMED',
        message: `${expId} is ${exp.risk_tier ?? 'not tiered'}: only Low and Medium tests can be disarmed`,
      });
    }
    await this.repo.saveSpec(
      expId,
      { autostopArmed: armed },
      oid(actor.actorId),
      false,
    );
    return this.detail(expId);
  }

  /** Decision Log entry (mandatory before concluded / rolled out). */
  async decide(
    expId: string,
    body: {
      decision: 'ship' | 'kill' | 'iterate';
      results_summary: string;
      guardrails_ok: boolean;
      rationale: string;
      learnings: string;
      follow_up_exp_id: string | null;
    },
    actor: AbStaff,
  ) {
    await this.assertRole('edit', actor);
    const exp = await this.registryExp(expId);
    if (!exp || exp.state === 'draft' || exp.state === 'review') {
      throw new ConflictException({
        code: 'AB_NOT_STARTED',
        message: `${expId} has not run; nothing to decide`,
      });
    }
    if (await this.repo.decision(expId)) {
      throw new ConflictException({
        code: 'AB_DECISION_EXISTS',
        message: `${expId} already has its decision-log entry`,
      });
    }
    const by = oid(actor.actorId);
    if (!by) throw new ForbiddenException();
    await this.repo.insertDecision({
      expId,
      decision: body.decision,
      resultsSummary: body.results_summary,
      guardrailsOk: body.guardrails_ok,
      rationale: body.rationale,
      learnings: body.learnings,
      followUpExpId: body.follow_up_exp_id,
      decidedBy: by,
      decidedAt: new Date(),
    });
    return this.detail(expId);
  }

  async decisions(search?: string) {
    return (await this.repo.allDecisions(search)).map(decisionView);
  }

  async autostopRules() {
    return (await this.repo.autostopRules()).map(ruleView);
  }

  /**
   * BF34a NEW-12 (Maulik §101 #1): only ADMIN edits the auto-stop limits
   * (A/B Testing › Auto-Stop Config names "Admin, Data"; Data is not a staff
   * role yet, so ADMIN only, whatever `ab_roles.edit` says). Every edit is
   * audited with the old and new limit. Arming is separate (`arm`), and the
   * High tier stays always armed.
   */
  async updateAutostopRule(
    ruleId: string,
    fields: { threshold: string; action: string },
    actor: AbStaff,
    reason?: string,
  ) {
    if (actor.role !== UserRole.ADMIN) {
      throw new ForbiddenException({
        code: 'AB_AUTOSTOP_ADMIN_ONLY',
        message: 'Only an Admin can edit the auto-stop limits.',
      });
    }
    const current = (await this.repo.autostopRules()).find(
      (r) => r.ruleId === ruleId,
    );
    if (!current) throw new NotFoundException(`No auto-stop rule ${ruleId}`);
    const before = { threshold: current.threshold, action: current.action };
    const row = await this.repo.updateAutostopRule(
      ruleId,
      fields,
      oid(actor.actorId),
    );
    if (!row) throw new NotFoundException(`No auto-stop rule ${ruleId}`);
    await this.audit?.record(
      {
        target: `ab_autostop_rule:${ruleId}`,
        before,
        after: { threshold: row.threshold, action: row.action },
        reason: reason ?? null,
      },
      { actorId: actor.actorId },
    );
    return ruleView(row);
  }

  /**
   * BF34a #15 Rollout Control (A/B Testing › Admin "Rollout Control":
   * Promote, Halt): ships the winner of a concluded test whose decision is
   * "ship", step by step per tier with the soak between steps. At 100 % the
   * winner graduates into live-ops config as a config draft (EX-017 →
   * `club_car_grab.grab_slot_frequency`), which goes live through the
   * normal config flow (approval, audit). Roles: `ab_roles.ramp`.
   */
  async rollout(expId: string, body: RolloutBody, actor: AbStaff) {
    await this.assertRole('ramp', actor);
    const [exp, spec, decision] = await Promise.all([
      this.registryExp(expId),
      this.repo.spec(expId),
      this.repo.decision(expId),
    ]);
    if (!exp) throw new NotFoundException(`${expId} is not in the registry`);
    if (exp.state !== 'concluded' && exp.state !== 'rolled_out') {
      throw new ConflictException({
        code: 'AB_NOT_CONCLUDED',
        message: `${expId} is ${exp.state}: conclude it before shipping`,
      });
    }
    if (!spec) throw new NotFoundException(`${expId} has no spec`);
    if (decision?.decision !== 'ship') {
      throw new ConflictException({
        code: 'AB_NOT_SHIPPED',
        message: `${expId} has no "ship" decision in the Decision Log`,
      });
    }
    if (!exp.risk_tier) {
      throw new ConflictException({
        code: 'AB_NO_TIER',
        message: `${expId} has no risk tier`,
      });
    }
    const tier = exp.risk_tier;
    const now = new Date();
    const step = (action: 'promote' | 'halt' | 'resume', pct: number) => ({
      action,
      pct,
      by: oid(actor.actorId),
      role: UserRole[actor.role],
      comment: body.comment,
      at: now,
    });
    const current = spec.rollout ?? null;
    let next: AbRollout;

    if (body.action === 'promote') {
      if (current?.status === 'halted') {
        throw new ConflictException({
          code: 'AB_ROLLOUT_HALTED',
          message: `${expId} rollout is halted: resume it first`,
        });
      }
      if (current?.status === 'graduated') {
        throw new ConflictException({
          code: 'AB_ROLLOUT_DONE',
          message: `${expId} is already at 100 %`,
        });
      }
      let winner: string;
      if (!current) {
        const v = exp.variants.find((x) => x.id === body.winner_variant_id);
        if (!v || v.control) {
          throw new BadRequestException({
            code: 'AB_WINNER_INVALID',
            message: `name the shipped (non-control) variant of ${expId}`,
          });
        }
        winner = v.id;
      } else {
        winner = current.winnerVariantId;
        const ends = soakEndsAt(tier, new Date(current.stepAt));
        if (ends && ends.getTime() > now.getTime()) {
          throw new ConflictException({
            code: 'AB_ROLLOUT_SOAK',
            message: `${expId} soaks at ${current.stepPct} % until ${ends.toISOString()} (24 h per step)`,
            soak_ends_at: ends.toISOString(),
          });
        }
      }
      const pct = nextShipPct(tier, current ? current.stepPct : null);
      next = {
        status: pct === 100 ? 'graduated' : 'ramping',
        winnerVariantId: winner,
        stepPct: pct,
        stepAt: now,
        graduation: null,
        history: [...(current?.history ?? []), step('promote', pct)],
      };
      if (pct === 100) {
        next.graduation = await this.graduate(exp, winner, actor);
      }
    } else if (body.action === 'halt') {
      if (current?.status !== 'ramping') {
        throw new ConflictException({
          code: 'AB_ROLLOUT_NOT_RAMPING',
          message: `${expId} has no rollout step to halt`,
        });
      }
      next = {
        ...current,
        status: 'halted',
        history: [...current.history, step('halt', current.stepPct)],
      };
    } else {
      if (current?.status !== 'halted') {
        throw new ConflictException({
          code: 'AB_ROLLOUT_NOT_HALTED',
          message: `${expId} rollout is not halted`,
        });
      }
      // The step's soak runs again from the resume.
      next = {
        ...current,
        status: 'ramping',
        stepAt: now,
        history: [...current.history, step('resume', current.stepPct)],
      };
    }

    const saved = await this.repo.saveRollout(
      expId,
      current ? { stepPct: current.stepPct, status: current.status } : null,
      next,
    );
    if (!saved) {
      throw new ConflictException({
        code: 'AB_ROLLOUT_CHANGED',
        message: `${expId} rollout changed meanwhile; reload`,
      });
    }
    return this.detail(expId);
  }

  /** The config draft the shipped arm graduates into, or null (no automatic graduation). */
  private async graduate(
    exp: AbExperiment,
    winnerId: string,
    actor: AbStaff,
  ): Promise<AbRollout['graduation']> {
    const target = AB_GRADUATION_PARAMS[exp.exp_id];
    if (!target) return null;
    const param = `${target.key}.${target.field}`;
    const value = exp.variants.find((v) => v.id === winnerId)?.params[param];
    if (value === undefined) return null;
    const live = await this.config.get(target.key);
    const draft = await this.config.createDraft(
      target.key,
      { ...live, [target.field]: value },
      {
        actorId: actor.actorId,
        reason: `${exp.exp_id} shipped (${winnerId}): ${param} = ${JSON.stringify(value)} graduates into live-ops config (BF34a #15)`,
      },
    );
    return { key: target.key, version: draft.version, param, value };
  }

  async collisionsOf(expId: string): Promise<Collision[]> {
    const exp = await this.registryExp(expId);
    if (!exp) throw new NotFoundException(`${expId} is not in the registry`);
    return this.collisionsFor(exp, await this.repo.spec(expId));
  }

  private async collisionsFor(
    exp: AbExperiment,
    spec: AbSpecRow | null,
  ): Promise<Collision[]> {
    const [ab, specs, cal, seasons] = await Promise.all([
      this.config.get('ab'),
      this.repo.allSpecs(),
      this.config.get('calendar_windows'),
      this.config.get('season_calendar'),
    ]);
    const plans = new Map(
      specs.map((s) => [s.expId, { start: s.plannedStart, end: s.plannedEnd }]),
    );
    return collisions(exp, spec, ab, plans, cal, seasons.seasons);
  }

  /** `ab` state rules (registered as a config guard; runs on validate, draft, activate). */
  private async guardStates(next: AbConfig, current: AbConfig): Promise<void> {
    const before = new Map(current.experiments.map((e) => [e.exp_id, e.state]));
    for (const exp of next.experiments) {
      const from = before.get(exp.exp_id) ?? null;
      if (from === exp.state) continue;
      const refuse = (code: string, why: string) => {
        throw new BadRequestException({
          code,
          message: `${exp.exp_id} → ${exp.state}: ${why}`,
        });
      };
      if (exp.state === 'review') {
        const spec = await this.repo.spec(exp.exp_id);
        const gaps = specGaps(spec);
        if (gaps.length > 0)
          refuse('AB_SPEC_INCOMPLETE', `missing ${gaps.join(', ')}`);
        const block = (await this.collisionsFor(exp, spec)).filter(
          (c) => c.severity === 'block',
        );
        if (block.length > 0) {
          refuse('AB_COLLISION', block.map((c) => c.message).join('; '));
        }
      }
      if (exp.state === 'approved') {
        const gap = approvalGap(exp, await this.repo.spec(exp.exp_id));
        if (gap) refuse('AB_APPROVALS_MISSING', gap);
      }
      if (
        (exp.state === 'running' || exp.state === 'paused') &&
        (from === null || from === 'draft' || from === 'review')
      ) {
        refuse('AB_NOT_APPROVED', 'approve it first');
      }
      if (
        AB_DECIDED_STATES.has(exp.state) &&
        !(await this.repo.decision(exp.exp_id))
      ) {
        refuse('AB_DECISION_REQUIRED', 'write the decision-log entry first');
      }
    }
  }

  /**
   * BF16 (Maulik §83 #3): a pause or stop of a term-based test (EX-006 Daily
   * Reward week, EX-007 mission day) stops new assignments at once; Captains
   * already in an arm finish the current term. While that term runs, this is
   * when they get control (the next term start, ISO); else null (in effect
   * for everyone, still running, or not a term-based test).
   */
  private async takesEffectAt(exp: AbExperiment): Promise<string | null> {
    if (!this.ab || exp.state === 'running' || !AB_STOPPED.has(exp.state)) {
      return null;
    }
    const now = new Date();
    const start = abTermStart(exp.exp_id, now);
    if (!start) return null;
    try {
      const then = (await this.ab.registryAt(start, now)).experiments.find(
        (e) => e.exp_id === exp.exp_id,
      );
      if (then?.state !== 'running') return null;
    } catch {
      return null;
    }
    return abNextTermStart(exp.exp_id, now)?.toISOString() ?? null;
  }

  private async registryExp(expId: string): Promise<AbExperiment | undefined> {
    return (await this.config.get('ab')).experiments.find(
      (e) => e.exp_id === expId,
    );
  }

  private async assertRole(action: AbRoleAction, actor: AbStaff) {
    const roles = await this.config.getActive('ab_roles', { fresh: true });
    const name = UserRole[actor.role];
    if (!(roles.payload[action] as readonly string[]).includes(name)) {
      throw new ForbiddenException({
        code: 'AB_ROLE_DENIED',
        message: `${name} cannot ${action} experiments (ab_roles: ${roles.payload[action].join(', ')})`,
        actions: [action],
      });
    }
  }

  /**
   * A test that is only in a draft of `ab` (or whose spec was saved before
   * its registry draft): the saved spec, the gaps in it and the variant
   * names, so the Builder and the Review page can show them after a reload.
   */
  private draftOnlyView(
    expId: string,
    spec: AbSpecRow | null,
    notes: AbVariantRow[],
  ) {
    return {
      exp_id: expId,
      registered: false as const,
      spec: spec ? specView(spec) : null,
      spec_gaps: specGaps(spec),
      variants: notes.map((n) => ({
        id: n.variantId,
        name: n.name,
        notes: n.notes,
      })),
    };
  }

  private view(
    exp: AbExperiment,
    spec: AbSpecRow | null,
    notes: AbVariantRow[],
    decision: AbDecisionRow | null,
    takesEffectAt: string | null = null,
  ) {
    const note = new Map(notes.map((n) => [n.variantId, n]));
    const progress = approvalProgress(exp, spec);
    return {
      exp_id: exp.exp_id,
      registered: true,
      name: exp.name,
      layer: exp.layer,
      unit: exp.unit,
      state: exp.state,
      risk_tier: exp.risk_tier,
      traffic_bp: exp.traffic_bp,
      geos: exp.geos,
      variants: exp.variants.map((v) => ({
        id: v.id,
        control: v.control,
        weight_bp: v.weight_bp,
        params: v.params,
        name: note.get(v.id)?.name ?? '',
        notes: note.get(v.id)?.notes ?? '',
      })),
      spec: spec ? specView(spec) : null,
      spec_gaps: specGaps(spec),
      approval_gap: approvalGap(exp, spec),
      /** BF34a #15 (ADM-31 "N of M"): counted approvals and the tier's need. */
      approvals_count: progress.count,
      approvals_needed: progress.needed,
      autostop_armed: spec?.autostopArmed ?? true,
      decision: decision ? decisionView(decision) : null,
      /** BF16 (Maulik §83 #3): see `takesEffectAt`. */
      takes_effect_at: takesEffectAt,
    };
  }
}

function specView(s: AbSpecRow) {
  return {
    hypothesis: s.hypothesis,
    system: s.system,
    primary_metric_id: s.primaryMetricId,
    guardrail_ids: s.guardrailIds,
    decision_rule: s.decisionRule,
    exposure_event: s.exposureEvent,
    owner: s.owner,
    planned_start: iso(s.plannedStart),
    planned_end: iso(s.plannedEnd),
    sample_size: s.sampleSize,
    approvals: s.approvals.map((a) => ({
      by: a.by.toString(),
      role: a.role,
      decision: a.decision,
      comment: a.comment,
      at: iso(a.at),
    })),
    autostop_armed: s.autostopArmed,
    updated_at: iso(s.updatedAt),
    /** BF34a #15 (ADM-31 "Submitted · user · date"): the open or last review round. */
    submitted_by: s.submittedBy ? s.submittedBy.toString() : null,
    submitted_at: iso(s.submittedAt),
    /** BF34a #15 Rollout Control; null until the first promote. */
    rollout: s.rollout ? rolloutView(s.rollout) : null,
  };
}

function rolloutView(r: AbRollout) {
  return {
    status: r.status,
    winner_variant_id: r.winnerVariantId,
    step_pct: r.stepPct,
    step_at: iso(r.stepAt),
    graduation: r.graduation ?? null,
    history: (r.history ?? []).map((h) => ({
      action: h.action,
      pct: h.pct,
      by: h.by ? h.by.toString() : null,
      role: h.role,
      comment: h.comment,
      at: iso(h.at),
    })),
  };
}

function decisionView(d: AbDecisionRow) {
  return {
    exp_id: d.expId,
    decision: d.decision,
    results_summary: d.resultsSummary,
    guardrails_ok: d.guardrailsOk,
    rationale: d.rationale,
    learnings: d.learnings,
    follow_up_exp_id: d.followUpExpId,
    decided_by: d.decidedBy.toString(),
    decided_at: iso(d.decidedAt),
  };
}

function ruleView(r: AbAutostopRow) {
  return {
    rule_id: r.ruleId,
    metric: r.metric,
    threshold: r.threshold,
    frequency: r.frequency,
    action: r.action,
    owner: r.owner,
    updated_at: iso(r.updatedAt),
  };
}
