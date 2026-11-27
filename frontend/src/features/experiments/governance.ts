import api from "../../lib/api";
import type { AbExperiment } from "./experiments.type";

/**
 * M26 §65 M2: what the game's A/B governance collections add to each `ab`
 * experiment (spec, variant names, approvals by person, auto-stop arming,
 * decision log). Reads and writes go through `/admin/ab/*`; state changes and
 * ramps stay drafts of the `ab` key (config API).
 */
export type AbApproval = {
  by: string;
  by_name?: string;
  role: string;
  decision: "approve" | "reject";
  comment: string;
  at: string | null;
};

export type AbSpec = {
  hypothesis: { if: string; then: string; because: string };
  system: string;
  primary_metric_id: string | null;
  guardrail_ids: string[];
  decision_rule: string;
  exposure_event: string | null;
  owner: string | null;
  planned_start: string | null;
  planned_end: string | null;
  sample_size: number | null;
  approvals: AbApproval[];
  autostop_armed: boolean;
  updated_at: string | null;
};

export type AbDecision = {
  exp_id: string;
  decision: "ship" | "kill" | "iterate";
  results_summary: string;
  guardrails_ok: boolean;
  rationale: string;
  learnings: string;
  follow_up_exp_id: string | null;
  decided_by: string;
  decided_by_name?: string;
  decided_at: string | null;
};

export type AbCollision = {
  kind: "layer" | "drop_calendar" | "season" | "freeze";
  severity: "block" | "warn";
  message: string;
};

export type AbGovRow = Omit<AbExperiment, "variants"> & {
  registered: true;
  variants: (AbExperiment["variants"][number] & { name: string; notes: string })[];
  spec: AbSpec | null;
  spec_gaps: string[];
  approval_gap: string | null;
  autostop_armed: boolean;
  decision: AbDecision | null;
  /**
   * BF16 (Maulik §83 #3): a paused / stopped EX-006 (week) or EX-007 (mission
   * day) stops new assignments at once; Captains already in an arm get
   * control at this time (the next term start, ISO). Null = in effect.
   */
  takes_effect_at?: string | null;
};

export type AbGovList = {
  experiments: AbGovRow[];
  unregistered_specs: { exp_id: string; spec: AbSpec }[];
};

export type AbAutostopRule = {
  rule_id: string;
  metric: string;
  threshold: string;
  frequency: string;
  action: string;
  owner: string;
  updated_at: string | null;
};

export type AbSpecBody = Omit<AbSpec, "approvals" | "autostop_armed" | "updated_at"> & {
  variants: { id: string; name: string; notes: string }[];
  reason?: string;
};

export type AbDecisionBody = Omit<AbDecision, "exp_id" | "decided_by" | "decided_by_name" | "decided_at"> & {
  reason?: string;
};

/** `ab_roles` config: who may create, edit, approve or ramp (default ADMIN + LEAD, §65 M1). */
export const AB_ROLES_KEY = "ab_roles";
export const AB_ROLE_ACTIONS = ["create", "edit", "approve", "ramp"] as const;
export type AbRoleAction = (typeof AB_ROLE_ACTIONS)[number];
export type AbRoles = Record<AbRoleAction, string[]>;
export const AB_ROLES_DEFAULTS: AbRoles = {
  create: ["ADMIN", "LEAD"],
  edit: ["ADMIN", "LEAD"],
  approve: ["ADMIN", "LEAD"],
  ramp: ["ADMIN", "LEAD"],
};

const enc = encodeURIComponent;

export const fetchAbGovernance = () => api.get<{ data: AbGovList }>(`/admin/ab/experiments`);

export const fetchAbCollisions = (expId: string) =>
  api.get<{ data: AbCollision[] }>(`/admin/ab/experiments/${enc(expId)}/collisions`);

export const saveAbSpec = (expId: string, body: AbSpecBody) =>
  api.put<{ data: AbGovRow }>(`/admin/ab/experiments/${enc(expId)}/spec`, body);

export const shiftAbPlan = (expId: string, plannedStart: string, plannedEnd: string, reason: string) =>
  api.put(`/admin/ab/experiments/${enc(expId)}/plan`, {
    planned_start: plannedStart,
    planned_end: plannedEnd,
    reason,
  });

/** Review verdict; the admin server checks the password and does not forward it. */
export const reviewAb = (
  expId: string,
  verdict: { decision: "approve" | "reject"; comment: string; reason?: string; password: string },
) => api.post(`/admin/ab/experiments/${enc(expId)}/approvals`, verdict);

export const armAb = (expId: string, armed: boolean, reason: string) =>
  api.put(`/admin/ab/experiments/${enc(expId)}/autostop`, { armed, reason });

export const logAbDecision = (expId: string, body: AbDecisionBody) =>
  api.post(`/admin/ab/experiments/${enc(expId)}/decision`, body);

export const fetchAbDecisions = (q = "") =>
  api.get<{ data: AbDecision[] }>(`/admin/ab/decisions${q.trim() ? `?q=${enc(q.trim())}` : ""}`);

export const fetchAbAutostopRules = () => api.get<{ data: AbAutostopRule[] }>(`/admin/ab/autostop-rules`);

export const updateAbAutostopRule = (ruleId: string, threshold: string, action: string, reason: string) =>
  api.put(`/admin/ab/autostop-rules/${enc(ruleId)}`, { threshold, action, reason });
