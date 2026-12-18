import { ROLE_LABEL } from "../../../lib/access/role-labels";
import type { ReactNode } from "react";
import Paper from "@mui/material/Paper";

/**
 * One line of a board's "Checks" panel (Admin canvas config boards 03, 05–07,
 * 41–44, 48). `ok: null` is an info line that is neither pass nor fail.
 */
export type ConfigCheck = { ok: boolean | null; text: string; detail?: string };

/** A label / value row of the "Review change" panel ("Applies", "Logged", …). */
export type ReviewRow = { label: string; value: ReactNode };

/** What a config page says in its "Review change" panel besides the changes. */
export type ReviewInfo = {
  /** When the change reaches players (board "Applies"). */
  applies?: string;
  /** Who may edit the key (board "Who edits"). */
  whoEdits?: string;
  /** Sign-off line (board "Approval" / "Live pass"). Defaults from the key's approval rule. */
  approval?: string;
  /** Design owner who reviews the values (board "Review"). */
  review?: string;
  /** Extra rows the board draws for this key. */
  rows?: ReviewRow[];
};

export const REVIEW_COPY = {
  checks: "Checks",
  review: "Review change",
  noChanges: "No changes yet. Edit a value to review it here.",
  applies: "Applies",
  logged: "Logged",
  loggedValue: "Who, old → new, when",
  whoEdits: "Who edits",
  approval: "Approval",
  reviewBy: "Review",
  reasonNote: "Reason (optional, recommended) is asked when you save.",
  reasonRequiredNote: "This setting needs a reason; it is asked when you save.",
  defaultApplies: "The game picks this up within 5 minutes · matches already running keep their settings",
  approvalLead: `${ROLE_LABEL.lead} approves before it goes live`,
  approvalNone: "One admin, no second approval",
} as const;

const MARK: Record<string, { sign: string; cls: string }> = {
  pass: { sign: "✓", cls: "text-green-700" },
  fail: { sign: "✕", cls: "text-red-700" },
  info: { sign: "i", cls: "text-slate-500" },
};

/** The board's "Checks" side panel: one tick or cross per rule. */
export const ChecksPanel = ({
  checks,
  title = REVIEW_COPY.checks,
}: {
  checks: ConfigCheck[];
  title?: string;
}) => (
  <Paper className="p-4 flex flex-col gap-2">
    <p className="font-semibold">{title}</p>
    <ul className="flex flex-col gap-1.5 text-sm">
      {checks.map((check, index) => {
        const mark = MARK[check.ok === null ? "info" : check.ok ? "pass" : "fail"];
        return (
          <li key={`${index}-${check.text}`} className="flex gap-2">
            <span className={`font-bold w-4 shrink-0 text-center ${mark.cls}`}>{mark.sign}</span>
            <span>
              {check.text}
              {check.detail && <span className="block text-xs text-slate-500">{check.detail}</span>}
            </span>
          </li>
        );
      })}
    </ul>
  </Paper>
);

/** Label / value rows, as drawn in the board's "Review change" panel. */
export const ReviewRows = ({ rows }: { rows: ReviewRow[] }) => (
  <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
    {rows.map((row) => (
      <div key={row.label} className="contents">
        <dt className="text-slate-500">{row.label}</dt>
        <dd>{row.value}</dd>
      </div>
    ))}
  </dl>
);
