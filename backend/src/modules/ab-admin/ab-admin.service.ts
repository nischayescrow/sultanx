import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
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
import {
  AB_DECIDED_STATES,
  approvalGap,
  collisions,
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
import type { SpecBody } from './dto/ab-admin.dto';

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
  constructor(
    private readonly config: RemoteConfigService,
    private readonly repo: AbAdminRepository,
    // BF16 (Maulik §83 #3): registry at a term start, for `takes_effect_at`.
    @Optional() private readonly ab?: AbService,
  ) {}

  onModuleInit(): void {
    this.config.registerGuard('ab', (next, current) =>
      this.guardStates(next, current),
    );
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
        .map((s) => ({ exp_id: s.expId, spec: specView(s) })),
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
        : {
            exp_id: expId,
            registered: false,
            spec: spec ? specView(spec) : null,
          }),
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
    if (!(await this.repo.spec(expId))) {
      throw new NotFoundException(`${expId} has no spec`);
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

  async updateAutostopRule(
    ruleId: string,
    fields: { threshold: string; action: string },
    actor: AbStaff,
  ) {
    await this.assertRole('edit', actor);
    const row = await this.repo.updateAutostopRule(
      ruleId,
      fields,
      oid(actor.actorId),
    );
    if (!row) throw new NotFoundException(`No auto-stop rule ${ruleId}`);
    return ruleView(row);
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

  private view(
    exp: AbExperiment,
    spec: AbSpecRow | null,
    notes: AbVariantRow[],
    decision: AbDecisionRow | null,
    takesEffectAt: string | null = null,
  ) {
    const note = new Map(notes.map((n) => [n.variantId, n]));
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
