import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { SchemaTypes, Types } from 'mongoose';

/**
 * M26 (Maulik §65 M2): A/B governance storage per the A/B Testing Data Model.
 * The `ab` config key stays the runtime payload the assignment service reads
 * (name, layer, risk tier, state, traffic, variant params and weights); these
 * collections hold only what the registry does not, so `ab` keeps one write
 * path (the T35 config API). State history = the `ab` version history + the
 * admin audit log.
 */

/** If / then / because (Experiment Builder: mandatory). */
@Schema({ _id: false })
export class AbHypothesis {
  @Prop({ type: String, default: '' })
  if: string;

  @Prop({ type: String, default: '' })
  then: string;

  @Prop({ type: String, default: '' })
  because: string;
}
const AbHypothesisSchema = SchemaFactory.createForClass(AbHypothesis);

/** One reviewer's verdict (Review & Approval: approve / reject with comments). */
@Schema({ _id: false })
export class AbApproval {
  @Prop({ type: SchemaTypes.ObjectId, required: true })
  by: Types.ObjectId;

  /** Staff role name at the time (ADMIN, LEAD, …). */
  @Prop({ type: String, required: true })
  role: string;

  @Prop({ type: String, enum: ['approve', 'reject'], required: true })
  decision: 'approve' | 'reject';

  @Prop({ type: String, default: '' })
  comment: string;

  @Prop({ type: Date, required: true })
  at: Date;
}
const AbApprovalSchema = SchemaFactory.createForClass(AbApproval);

/** One Rollout Control step (BF34a #15): promote / halt / resume. */
@Schema({ _id: false })
export class AbRolloutStep {
  @Prop({
    type: String,
    enum: ['promote', 'halt', 'resume'],
    required: true,
  })
  action: 'promote' | 'halt' | 'resume';

  /** Ship ramp % after the step (of the layer traffic). */
  @Prop({ type: Number, required: true })
  pct: number;

  @Prop({ type: SchemaTypes.ObjectId, default: null })
  by: Types.ObjectId | null;

  /** Staff role name at the time. */
  @Prop({ type: String, default: '' })
  role: string;

  @Prop({ type: String, default: '' })
  comment: string;

  @Prop({ type: Date, required: true })
  at: Date;
}
const AbRolloutStepSchema = SchemaFactory.createForClass(AbRolloutStep);

/**
 * Rollout Control state of a shipped test (BF34a #15; A/B Testing › Admin
 * "Rollout Control": ship the winner by tier, High 1→10→50→100 %, Medium
 * 10→50→100 %, Low direct to 100 %, 24 h soak per step on High / Medium;
 * the config graduates into live-ops config). Stored state only: the
 * assignment service does not serve the winner at a partial ship %.
 */
@Schema({ _id: false })
export class AbRollout {
  @Prop({
    type: String,
    enum: ['ramping', 'halted', 'graduated'],
    required: true,
  })
  status: 'ramping' | 'halted' | 'graduated';

  /** The shipped (winning) variant. */
  @Prop({ type: String, required: true })
  winnerVariantId: string;

  @Prop({ type: Number, required: true })
  stepPct: number;

  /** When the current step started (the soak runs from here). */
  @Prop({ type: Date, required: true })
  stepAt: Date;

  /**
   * At 100 %: the live-ops config draft the winner graduated into (e.g.
   * EX-017 → `club_car_grab.grab_slot_frequency`), or null when this test
   * has no automatic graduation.
   */
  @Prop({ type: SchemaTypes.Mixed, default: null })
  graduation: {
    key: string;
    version: number;
    param: string;
    value: unknown;
  } | null;

  @Prop({ type: [AbRolloutStepSchema], default: [] })
  history: AbRolloutStep[];
}
const AbRolloutSchema = SchemaFactory.createForClass(AbRollout);

/** `experiments`: the spec of one experiment (Data Model `experiments`). */
@Schema({ collection: 'experiments', timestamps: true, minimize: false })
export class AbExperimentSpec {
  @Prop({ type: String, required: true, unique: true })
  expId: string;

  @Prop({ type: AbHypothesisSchema, default: () => ({}) })
  hypothesis: AbHypothesis;

  /** GDD system the test touches (Builder "system picker"). */
  @Prop({ type: String, default: '' })
  system: string;

  /** Exactly one MT-xx (Builder "primary metric"). */
  @Prop({ type: String, default: null })
  primaryMetricId: string | null;

  @Prop({ type: [String], default: [] })
  guardrailIds: string[];

  @Prop({ type: String, default: '' })
  decisionRule: string;

  /** EV-xxx exposure point (Builder "exposure point"). */
  @Prop({ type: String, default: null })
  exposureEvent: string | null;

  @Prop({ type: String, default: null })
  owner: string | null;

  @Prop({ type: Date, default: null })
  plannedStart: Date | null;

  @Prop({ type: Date, default: null })
  plannedEnd: Date | null;

  /** Sample-size helper result attached to the spec. */
  @Prop({ type: Number, default: null })
  sampleSize: number | null;

  @Prop({ type: [AbApprovalSchema], default: [] })
  approvals: AbApproval[];

  /** Auto-stop armed (default on; High is always armed). */
  @Prop({ type: Boolean, default: true })
  autostopArmed: boolean;

  @Prop({ type: SchemaTypes.ObjectId, default: null })
  updatedBy: Types.ObjectId | null;

  /**
   * BF34a #15 (ADM-31 "Submitted · user · date"): who put the experiment in
   * review (the drafter of the `ab` version that moved it to review) and
   * when that version went live. Set on each new review round.
   */
  @Prop({ type: SchemaTypes.ObjectId, default: null })
  submittedBy: Types.ObjectId | null;

  @Prop({ type: Date, default: null })
  submittedAt: Date | null;

  /** The `ab` version that opened this review round. */
  @Prop({ type: Number, default: null })
  submittedVersion: number | null;

  /** True while the review round is open (cleared when back in draft). */
  @Prop({ type: Boolean, default: false })
  submittedOpen: boolean;

  /** BF34a #15 Rollout Control (null until the first promote). */
  @Prop({ type: AbRolloutSchema, default: null })
  rollout: AbRollout | null;

  createdAt?: Date;
  updatedAt?: Date;
}
export const AbExperimentSpecSchema =
  SchemaFactory.createForClass(AbExperimentSpec);

/**
 * `variants`: per-arm name and notes (Data Model `variants`). `config_json`
 * and `traffic_weight` stay in the `ab` key (params, weight_bp).
 */
@Schema({ collection: 'variants', timestamps: true })
export class AbVariantNote {
  @Prop({ type: String, required: true })
  expId: string;

  @Prop({ type: String, required: true })
  variantId: string;

  @Prop({ type: String, default: '' })
  name: string;

  @Prop({ type: String, default: '' })
  notes: string;
}
export const AbVariantNoteSchema = SchemaFactory.createForClass(AbVariantNote);
AbVariantNoteSchema.index({ expId: 1, variantId: 1 }, { unique: true });

/** `decision_log`: the knowledge base (Data Model `decision_log`, PK exp_id). */
@Schema({ collection: 'decision_log', timestamps: true })
export class AbDecision {
  @Prop({ type: String, required: true, unique: true })
  expId: string;

  @Prop({ type: String, enum: ['ship', 'kill', 'iterate'], required: true })
  decision: 'ship' | 'kill' | 'iterate';

  @Prop({ type: String, required: true })
  resultsSummary: string;

  @Prop({ type: Boolean, required: true })
  guardrailsOk: boolean;

  @Prop({ type: String, required: true })
  rationale: string;

  @Prop({ type: String, default: '' })
  learnings: string;

  @Prop({ type: String, default: null })
  followUpExpId: string | null;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  decidedBy: Types.ObjectId;

  @Prop({ type: Date, required: true })
  decidedAt: Date;
}
export const AbDecisionSchema = SchemaFactory.createForClass(AbDecision);
AbDecisionSchema.index({
  resultsSummary: 'text',
  rationale: 'text',
  learnings: 'text',
});

/** `ab_autostop_rules`: the Guardrails & Auto-Stop sheet as editable rows. */
@Schema({ collection: 'ab_autostop_rules', timestamps: true })
export class AbAutostopRule {
  @Prop({ type: String, required: true, unique: true })
  ruleId: string;

  @Prop({ type: Number, required: true })
  order: number;

  @Prop({ type: String, required: true })
  metric: string;

  @Prop({ type: String, required: true })
  threshold: string;

  @Prop({ type: String, required: true })
  frequency: string;

  @Prop({ type: String, required: true })
  action: string;

  @Prop({ type: String, required: true })
  owner: string;

  @Prop({ type: SchemaTypes.ObjectId, default: null })
  updatedBy: Types.ObjectId | null;

  updatedAt?: Date;
}
export const AbAutostopRuleSchema =
  SchemaFactory.createForClass(AbAutostopRule);
