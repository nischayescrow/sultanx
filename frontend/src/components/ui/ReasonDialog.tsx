import { useState, type ReactNode } from "react";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import MyDialog from "./MyDialog";
import { GDD_REF_MAX, SERVER_REASON_MAX, reasonFits, typedReasonMax } from "../../features/game-config/reason";

/** What the reviewer typed besides the reason. */
export type ReasonExtras = { password?: string; gddRef?: string };

type ReasonFormProps = {
  confirmLabel: string;
  busy?: boolean;
  children?: ReactNode;
  /** Approvals and kill switches re-ask the password (decision 2026-10-22). */
  askPassword?: boolean;
  /** Economy and rank changes need the GDD row that holds the new value. */
  askGddRef?: boolean;
  /**
   * Longest reason the receiving API takes (default 500, what the config, A/B,
   * catalog and notification APIs accept). With a GDD reference the limit is
   * on the reason and the reference joined together.
   */
  maxReason?: number;
  /**
   * The receiving API refuses an empty reason (its key or route says so).
   * Otherwise the reason is optional and recommended (Lobby Config #10).
   */
  reasonRequired?: boolean;
  /** Extra fields in `children` are not valid yet (keeps the confirm button off). */
  confirmDisabled?: boolean;
  onClose: () => void;
  onConfirm: (reason: string, extras: ReasonExtras) => void;
};

const ReasonForm = ({
  confirmLabel,
  busy,
  children,
  askPassword,
  askGddRef,
  maxReason = SERVER_REASON_MAX,
  reasonRequired = false,
  confirmDisabled = false,
  onClose,
  onConfirm,
}: ReasonFormProps) => {
  const [reason, setReason] = useState("");
  const [password, setPassword] = useState("");
  const [gddRef, setGddRef] = useState("");
  const reasonOk = reasonRequired
    ? reason.trim().length >= 3
    : reason.trim().length === 0 || reason.trim().length >= 3;
  const fits = reasonFits(reason, askGddRef ? gddRef : undefined, maxReason);
  const valid =
    reasonOk &&
    fits &&
    (!askPassword || password.length > 0) &&
    (!askGddRef || gddRef.trim().length >= 3);
  return (
    <div className="w-[min(560px,92vw)] p-6 flex flex-col gap-4">
      {children}
      {askGddRef && (
        <TextField
          label="GDD reference (required)"
          value={gddRef}
          onChange={(event) => setGddRef(event.target.value)}
          placeholder="Doc › Sheet › Rule"
          helperText="The GDD row that already holds the new value."
          slotProps={{ htmlInput: { maxLength: GDD_REF_MAX } }}
        />
      )}
      <TextField
        label={reasonRequired ? "Reason (required)" : "Reason (optional, recommended)"}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
        placeholder="Why is this changing? Kept in the audit log."
        multiline
        minRows={2}
        autoFocus
        slotProps={{ htmlInput: { maxLength: typedReasonMax(maxReason, askGddRef ? gddRef : undefined) } }}
        error={!fits}
        helperText={
          !fits
            ? `Too long: the reason and the GDD reference together are at most ${maxReason} characters`
            : !reasonOk
              ? "At least 3 characters"
              : " "
        }
      />
      {askPassword && (
        <TextField
          label="Confirm with your password"
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          autoComplete="current-password"
        />
      )}
      <div className="flex justify-end gap-2">
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button
          variant="contained"
          disabled={!valid || busy || confirmDisabled}
          onClick={() =>
            onConfirm(reason.trim(), {
              password: askPassword ? password : undefined,
              gddRef: askGddRef ? gddRef.trim() : undefined,
            })
          }
        >
          {confirmLabel}
        </Button>
      </div>
    </div>
  );
};

/**
 * Confirms a change with a reason. The reason goes into the permanent audit
 * log. Lobby Config #10: optional but recommended; required only where the
 * receiving key or route says so (`reasonRequired`). An empty reason is
 * passed on as "" and the services leave it out of the request.
 */
const ReasonDialog = ({
  open,
  title,
  ...form
}: ReasonFormProps & { open: boolean; title: string }) => (
  <MyDialog open={open} onClose={form.onClose} headerText={title}>
    {/* Remounts on each open, so the fields start empty. */}
    {open && <ReasonForm {...form} />}
  </MyDialog>
);

export default ReasonDialog;
