import * as z from 'zod';

const text = (max: number) => z.string().trim().max(max);
const reason = z.string().trim().min(1).max(500).optional();

/** PUT ab/admin/experiments/:expId/spec (Experiment Builder save). */
export const specBody = z
  .strictObject({
    hypothesis: z.strictObject({
      if: text(500),
      then: text(500),
      because: text(500),
    }),
    system: text(80),
    primary_metric_id: z
      .string()
      .regex(/^MT-\d{2,3}$/)
      .nullable(),
    guardrail_ids: z
      .array(z.string().regex(/^MT-\d{2,3}$/))
      .max(12)
      .refine((ids) => new Set(ids).size === ids.length, 'guardrails repeat'),
    decision_rule: text(1000),
    exposure_event: z
      .string()
      .regex(/^EV-\d{3}$/)
      .nullable(),
    owner: text(80).nullable(),
    planned_start: z.iso.datetime().nullable(),
    planned_end: z.iso.datetime().nullable(),
    sample_size: z.number().int().min(1).max(100_000_000).nullable(),
    variants: z
      .array(
        z.strictObject({
          id: z.string().trim().min(1).max(16),
          name: text(80),
          notes: text(500),
        }),
      )
      .max(8),
    reason,
  })
  .refine(
    (b) =>
      !b.planned_start ||
      !b.planned_end ||
      Date.parse(b.planned_start) < Date.parse(b.planned_end),
    {
      path: ['planned_end'],
      message: 'planned_start must be before planned_end',
    },
  );
export type SpecBody = z.infer<typeof specBody>;

/** PUT ab/admin/experiments/:expId/plan (Calendar "shift plans"). */
export const planBody = z
  .strictObject({
    planned_start: z.iso.datetime(),
    planned_end: z.iso.datetime(),
    reason,
  })
  .refine((b) => Date.parse(b.planned_start) < Date.parse(b.planned_end), {
    path: ['planned_end'],
    message: 'planned_start must be before planned_end',
  });

/** POST ab/admin/experiments/:expId/approvals (Review queue). */
export const approvalBody = z.strictObject({
  decision: z.enum(['approve', 'reject']),
  comment: text(1000),
  reason,
});

/** PUT ab/admin/experiments/:expId/autostop. */
export const autostopArmBody = z.strictObject({
  armed: z.boolean(),
  reason,
});

/** POST ab/admin/experiments/:expId/decision (Decision Log form). */
export const decisionBody = z.strictObject({
  decision: z.enum(['ship', 'kill', 'iterate']),
  results_summary: z.string().trim().min(1).max(2000),
  guardrails_ok: z.boolean(),
  rationale: z.string().trim().min(1).max(2000),
  learnings: text(2000),
  follow_up_exp_id: z
    .string()
    .regex(/^EX-\d{3}$/)
    .nullable(),
  reason,
});

/**
 * POST ab/admin/experiments/:expId/rollout (BF34a #15 Rollout Control).
 * The first promote names the shipped variant; later steps keep it.
 */
export const rolloutBody = z.strictObject({
  action: z.enum(['promote', 'halt', 'resume']),
  winner_variant_id: z.string().trim().min(1).max(16).optional(),
  comment: text(500),
  reason,
});
export type RolloutBody = z.infer<typeof rolloutBody>;

/** PUT ab/admin/autostop-rules/:ruleId (threshold editor). */
export const autostopRuleBody = z.strictObject({
  threshold: z.string().trim().min(1).max(120),
  action: z.string().trim().min(1).max(80),
  reason: z.string().trim().min(1).max(500),
});

export const expIdParam = z.string().regex(/^EX-\d{3}$/, 'exp_id is EX-###');
