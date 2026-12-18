import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import toast from "react-hot-toast";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Paper from "@mui/material/Paper";
import TextField from "@mui/material/TextField";
import ExpPage, { Issues, SectionTitle, TierChip } from "../../features/experiments/components/ExpParts";
import { collisionCheck, inState, pct } from "../../features/experiments/experiments.logic";
import { MdCheck } from "react-icons/md";
import ReasonDialog from "../../components/ui/ReasonDialog";
import { apiError } from "../../features/push-notification/push-notification.type";
import { fmtRiyadh, httpStatus } from "../../features/game-config/datetime";
import {
  AB_LAYER_MAX,
  ETHICS_CHECKLIST,
  TIER_APPROVERS,
  TIER_RULES,
  TIER_RULES_PREFIX,
  TIER_RULES_SUFFIX,
  TIER_RUNTIME_MIN,
  COLLISION_CLEAR_TEXT,
  REVIEW_COPY,
  type AbConfig,
  type CollisionIssue,
} from "../../features/experiments/experiments.type";
import { fetchAbCollisions, reviewAb, type AbCollision } from "../../features/experiments/governance";
import { useExpChange } from "../../features/experiments/useExpChange";
import { useExperimentsData, type ExperimentsData } from "../../features/experiments/useExperimentsData";

const asIssue = (c: AbCollision): CollisionIssue => ({
  level: c.severity === "block" ? "error" : "warning",
  text: c.message,
});

const Body = ({ data, ab }: { data: ExperimentsData; ab: AbConfig }) => {
  const change = useExpChange(data, ab);
  const queue = inState(ab, "review");
  const [picked, setPicked] = useState("");
  const exp = queue.find((e) => e.exp_id === picked) ?? queue[0];
  const expId = exp?.exp_id ?? null;
  const gov = expId ? data.govOf(expId) : null;
  // A test that is only in a draft has no live row: its saved spec and variant names come from `unregistered_specs`.
  const saved = expId ? data.specOf(expId) : null;
  const spec = saved?.spec ?? null;
  /** Verdicts are recorded only once the version with the test in review is live. */
  const draftOnly = !!saved && !saved.live;
  const [server, setServer] = useState<{ id: string; list: AbCollision[] } | null>(null);
  const [comment, setComment] = useState("");
  const [verdict, setVerdict] = useState<"approve" | "reject" | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!expId) return;
    let live = true;
    fetchAbCollisions(expId)
      .then((res) => {
        if (live) setServer({ id: expId, list: res.data.data });
      })
      .catch(() => {
        if (live) setServer(null);
      });
    return () => {
      live = false;
    };
  }, [expId, spec?.updated_at]);

  const sendVerdict = async (reason: string, password: string) => {
    if (!expId || !verdict) return;
    setBusy(true);
    try {
      await reviewAb(expId, { decision: verdict, comment: comment.trim(), reason, password });
      toast.success(verdict === "approve" ? `Approval recorded for ${expId}` : `Rejection recorded for ${expId}`);
      setVerdict(null);
      setComment("");
      await data.reloadGov();
    } catch (error) {
      if (httpStatus(error) !== 401) toast.error(apiError(error));
    } finally {
      setBusy(false);
    }
  };

  const serverIssues = server && server.id === expId ? server.list.map(asIssue) : null;
  const verdicts = spec?.approvals ?? [];

  return (
    <>
      <Alert severity="info">{TIER_RULES_PREFIX} {TIER_RULES.map((r) => r.text).join(" · ")}. {TIER_RULES_SUFFIX}</Alert>
      <Paper className="p-4 overflow-x-auto">
        <SectionTitle>Review queue</SectionTitle>
        <table className="w-full text-sm" aria-label="Review queue">
          <thead>
            <tr className="text-left text-slate-500">
              <th className="py-1 pr-4">Experiment</th>
              <th className="py-1 pr-4">Layer</th>
              <th className="py-1 pr-4">Tier</th>
              <th className="py-1 pr-4">{REVIEW_COPY.approvals}</th>
              <th className="py-1 pr-4">{REVIEW_COPY.submitted}</th>
              <th className="py-1" />
            </tr>
          </thead>
          <tbody>
            {queue.map((e) => {
              const g = data.govOf(e.exp_id);
              const yes = g?.spec?.approvals.filter((a) => a.decision === "approve").length ?? 0;
              return (
                <tr
                  key={e.exp_id}
                  className={`border-t border-slate-100 ${e.exp_id === expId ? "bg-slate-50" : ""}`}
                >
                  <td className="py-2 pr-4 font-semibold">
                    {e.exp_id} · {e.name}
                  </td>
                  <td className="py-2 pr-4">{e.layer}</td>
                  <td className="py-2 pr-4">
                    <TierChip tier={e.risk_tier} />
                  </td>
                  <td className="py-2 pr-4" title={g?.approval_gap ?? undefined}>
                    {g ? REVIEW_COPY.approvalsOf(g.approvals_count ?? yes, g.approvals_needed ?? null) : "—"}
                  </td>
                  <td className="py-2 pr-4">
                    {g?.spec?.submitted_at
                      ? `${g.spec.submitted_by_name ?? "—"} · ${fmtRiyadh(g.spec.submitted_at)}`
                      : "—"}
                  </td>
                  <td className="py-2 text-right">
                    <Button size="small" onClick={() => setPicked(e.exp_id)}>
                      Open
                    </Button>
                  </td>
                </tr>
              );
            })}
            {queue.length === 0 && (
              <tr>
                <td colSpan={6} className="py-3 text-slate-500">
                  Nothing is waiting for review. Submit a draft from the Builder.
                </td>
              </tr>
            )}
          </tbody>
        </table>
        {data.govFailed && (
          <Alert severity="warning" className="mt-3">
            The spec and approvals could not be loaded; the registry is shown alone.
          </Alert>
        )}
      </Paper>

      {exp && (
        <>
          <Paper className="p-4 flex flex-col gap-3">
            <div className="flex flex-wrap justify-between gap-2">
              <SectionTitle>{exp.exp_id} · spec</SectionTitle>
              <Button size="small" component={Link} to={`/experiments/builder?id=${exp.exp_id}`}>
                {data.canEdit ? "Edit in Builder" : "View in Builder"}
              </Button>
            </div>
            <dl className="grid grid-cols-[160px_1fr] gap-y-1 text-sm">
              <dt className="text-slate-500">Name</dt>
              <dd>{exp.name}</dd>
              <dt className="text-slate-500">Hypothesis</dt>
              <dd>
                {spec
                  ? `If ${spec.hypothesis.if}, then ${spec.hypothesis.then}, because ${spec.hypothesis.because}`
                  : "—"}
              </dd>
              <dt className="text-slate-500">Layer · unit</dt>
              <dd>
                {exp.layer} · {exp.unit}
              </dd>
              <dt className="text-slate-500">Risk tier</dt>
              <dd>
                <TierChip tier={exp.risk_tier} />
              </dd>
              <dt className="text-slate-500">Primary metric</dt>
              <dd>{spec?.primary_metric_id ?? "—"}</dd>
              <dt className="text-slate-500">Guardrails</dt>
              <dd>{spec?.guardrail_ids.length ? spec.guardrail_ids.join(", ") : "—"}</dd>
              <dt className="text-slate-500">Decision rule</dt>
              <dd>{spec?.decision_rule || "—"}</dd>
              <dt className="text-slate-500">Runtime</dt>
              <dd>{exp.risk_tier ? TIER_RUNTIME_MIN[exp.risk_tier] : "—"}</dd>
              <dt className="text-slate-500">Planned run</dt>
              <dd>
                {spec?.planned_start ? `${fmtRiyadh(spec.planned_start)} → ${fmtRiyadh(spec.planned_end)}` : "—"}
              </dd>
              <dt className="text-slate-500">Traffic</dt>
              <dd>
                {pct(exp.traffic_bp)} (layer max {pct(AB_LAYER_MAX[exp.layer])})
              </dd>
              <dt className="text-slate-500">Variants</dt>
              <dd>
                {exp.variants.map((v) => {
                  const name = saved?.variants.find((n) => n.id === v.id)?.name;
                  return (
                    <div key={v.id}>
                      {v.id}
                      {name ? ` · ${name}` : ""}
                      {v.control ? " (control)" : ""} · {pct(v.weight_bp)}
                      {Object.keys(v.params).length > 0 && (
                        <span className="text-slate-600"> · {JSON.stringify(v.params)}</span>
                      )}
                    </div>
                  );
                })}
              </dd>
            </dl>
            {saved && saved.gaps.length > 0 && (
              <Alert severity="warning">Spec missing: {saved.gaps.join(", ")}.</Alert>
            )}
            {draftOnly && (
              <Alert severity="info">
                This test is only in a draft of the registry. The saved spec is shown; verdicts open once that
                version is live in review.
              </Alert>
            )}
          </Paper>

          <Paper className="p-4 flex flex-col gap-2">
            <SectionTitle>Collision report</SectionTitle>
            <Issues
              issues={serverIssues ?? collisionCheck(exp, ab.experiments)}
              empty={COLLISION_CLEAR_TEXT}
            />
          </Paper>

          <Paper className="p-4 flex flex-col gap-3">
            <SectionTitle>Approvers · {exp.risk_tier ? exp.risk_tier : "tier not set"}</SectionTitle>
            {exp.risk_tier && (
              <p className="text-sm text-slate-600">
                Needed: {TIER_APPROVERS[exp.risk_tier].map((a) => `${a.who} (${a.does})`).join(" · ")}
              </p>
            )}
            <ul className="text-sm">
              {verdicts.map((a) => (
                <li key={a.by} className="flex flex-wrap justify-between gap-2 border-t border-slate-100 py-1.5">
                  <span>
                    <span className="font-semibold">{a.by_name ?? a.role}</span> · {a.role} ·{" "}
                    <span className={a.decision === "approve" ? "text-green-700" : "text-red-700"}>
                      {a.decision === "approve" ? "Approved" : "Rejected"}
                    </span>
                    {a.comment ? ` · “${a.comment}”` : ""}
                  </span>
                  <span className="text-slate-500">{fmtRiyadh(a.at)}</span>
                </li>
              ))}
              {verdicts.length === 0 && <li className="text-slate-500 py-1.5">No verdicts yet.</li>}
            </ul>
            {gov?.approval_gap && <Alert severity="info">{gov.approval_gap}</Alert>}
            {exp.risk_tier === "high" && (
              <>
                <SectionTitle>Ethics checklist</SectionTitle>
                <ul className="text-sm flex flex-col gap-1">
                  {ETHICS_CHECKLIST.map((c) => (
                    <li key={c} className="flex gap-2">
                      <MdCheck className="text-slate-400 shrink-0 mt-0.5" />
                      {c}
                    </li>
                  ))}
                </ul>
              </>
            )}
            <TextField
              label="Comment"
              size="small"
              multiline
              minRows={2}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              disabled={!data.canApprove}
              slotProps={{ htmlInput: { maxLength: 1000 } }}
            />
            <div className="flex flex-wrap gap-2">
              <Button variant="contained" disabled={!data.canApprove || draftOnly} onClick={() => setVerdict("approve")}>
                Approve
              </Button>
              <Button
                variant="outlined"
                color="error"
                disabled={!data.canApprove || draftOnly}
                onClick={() => setVerdict("reject")}
              >
                Reject
              </Button>
              <span className="grow" />
              <Button
                variant="outlined"
                disabled={!data.canApprove || !gov || !!gov.approval_gap}
                onClick={() =>
                  change.request(
                    exp,
                    { state: "approved" },
                    `Move ${exp.exp_id} to Approved`,
                    "The approvals are complete. The test moves to Approved in a new draft; it is not started yet.",
                  )
                }
              >
                Move to Approved
              </Button>
              <Button
                variant="text"
                color="error"
                disabled={!data.canEdit}
                onClick={() =>
                  change.request(
                    exp,
                    { state: "draft" },
                    `Send ${exp.exp_id} back to Draft`,
                    "The test goes back to Draft in a new draft so the spec can be fixed.",
                  )
                }
              >
                Send back to Draft
              </Button>
            </div>
          </Paper>
        </>
      )}
      <ReasonDialog
        open={!!verdict}
        busy={busy}
        askPassword
        title={`${verdict === "approve" ? "Approve" : "Reject"} ${expId ?? ""}`}
        confirmLabel={verdict === "approve" ? "Approve" : "Reject"}
        onClose={() => setVerdict(null)}
        onConfirm={(reason, extras) => void sendVerdict(reason, extras.password ?? "")}
      >
        <p className="text-sm">Your verdict is recorded with your name. A changed spec clears every verdict.</p>
      </ReasonDialog>
      {change.dialog}
    </>
  );
};

/** ADM-31 Review queue: spec, collisions, approvals by person (password), then the move to Approved via a draft. */
const ExpReview = () => {
  const data = useExperimentsData();
  return (
    <ExpPage data={data} title="Review queue" subtitle="Approve or send back the experiments submitted for review.">
      {(ab) => <Body data={data} ab={ab} />}
    </ExpPage>
  );
};

export default ExpReview;
