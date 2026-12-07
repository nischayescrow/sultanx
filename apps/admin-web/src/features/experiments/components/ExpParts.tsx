import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import PassDraftBar from "../../battle-pass/components/PassDraftBar";
import { AB_KEY, type AbConfig, type AbRiskTier, type AbState, type CollisionIssue } from "../experiments.type";
import { STATE_COLOR, STATE_LABEL, TIER_LABEL } from "../experiments.logic";
import type { ExperimentsData } from "../useExperimentsData";
import RingLoader from "../../../components/common/loader/RingLoader";

/** A section the board draws that is not stored yet: a short muted note naming the blocker. */
export const StubNote = ({ children }: { children: ReactNode }) => (
  <p className="text-xs text-slate-500 italic">{children}</p>
);

export const TierChip = ({ tier }: { tier: AbRiskTier | null }) => (
  <Chip
    size="small"
    label={tier ? TIER_LABEL[tier] : "Not set"}
    color={tier === "high" ? "error" : tier === "medium" ? "warning" : "default"}
    variant={tier ? "filled" : "outlined"}
  />
);

export const StateChip = ({ state }: { state: AbState }) => (
  <Chip size="small" label={STATE_LABEL[state]} color={STATE_COLOR[state]} />
);

export const SectionTitle = ({ children }: { children: ReactNode }) => (
  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">{children}</p>
);

export const Issues = ({ issues, empty }: { issues: CollisionIssue[]; empty: string }) =>
  issues.length === 0 ? (
    <Alert severity="success">{empty}</Alert>
  ) : (
    <div className="flex flex-col gap-2">
      {issues.map((issue) => (
        <Alert key={issue.text} severity={issue.level === "error" ? "error" : "warning"}>
          {issue.text}
        </Alert>
      ))}
    </div>
  );

/**
 * Header, role note and the draft bar shared by the nine Experiments pages
 * (DriftGame `ab` key). `children` gets the registry being worked on.
 */
const ExpPage = ({
  data,
  title,
  subtitle,
  actions,
  children,
}: {
  data: ExperimentsData;
  title: string;
  subtitle: string;
  actions?: ReactNode;
  children: (ab: AbConfig) => ReactNode;
}) => {
  const { loaded, failed, detail, working, draft, canEdit, canApprove } = data;
  if (failed && !loaded) return <p className="p-6">The experiments could not be loaded.</p>;
  if (!loaded || !working || !detail) return <RingLoader />;
  return (
    <div className="flex-1 flex flex-col p-6 gap-4">
      <div
        className="p-4 rounded-sm flex flex-wrap justify-between gap-3"
        style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)" }}
      >
        <div>
          <p className="text-sm text-slate-500">Experiments · {title}</p>
          <p className="text-xl font-bold">{title}</p>
          <p className="text-sm text-slate-600">{subtitle}</p>
        </div>
        <div className="flex gap-2 items-start">
          <Button component={Link} to="/audit" variant="outlined">
            Audit log
          </Button>
          {actions}
        </div>
      </div>
      {!canEdit && <Alert severity="info">Your role can view the experiments but not change them.</Alert>}
      {detail.active.invalid && (
        <Alert severity="warning">The live experiment registry is invalid; the game serves its default instead.</Alert>
      )}
      {draft && (
        <PassDraftBar
          configKey={AB_KEY}
          draft={draft.row}
          canEdit={canEdit}
          canApprove={canApprove}
          onDone={() => void data.reload()}
        />
      )}
      {children(working)}
    </div>
  );
};

export default ExpPage;
