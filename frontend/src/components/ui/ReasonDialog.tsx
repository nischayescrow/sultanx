import { useState, type ReactNode } from "react";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import MyDialog from "./MyDialog";

type ReasonFormProps = {
  confirmLabel: string;
  busy?: boolean;
  children?: ReactNode;
  onClose: () => void;
  onConfirm: (reason: string) => void;
};

const ReasonForm = ({ confirmLabel, busy, children, onClose, onConfirm }: ReasonFormProps) => {
  const [reason, setReason] = useState("");
  const valid = reason.trim().length >= 3;
  return (
    <div className="w-[min(560px,92vw)] p-6 flex flex-col gap-4">
      {children}
      <TextField
        label="Reason"
        value={reason}
        onChange={(event) => setReason(event.target.value)}
        placeholder="Why is this changing? Kept in the audit log."
        multiline
        minRows={2}
        autoFocus
        slotProps={{ htmlInput: { maxLength: 1000 } }}
        helperText={valid ? " " : "At least 3 characters"}
      />
      <div className="flex justify-end gap-2">
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button
          variant="contained"
          disabled={!valid || busy}
          onClick={() => onConfirm(reason.trim())}
        >
          {confirmLabel}
        </Button>
      </div>
    </div>
  );
};

/**
 * Confirms a change with a reason. The reason goes into the permanent audit
 * log (Lobby_Config R10: recommended on every change; required here).
 */
const ReasonDialog = ({
  open,
  title,
  ...form
}: ReasonFormProps & { open: boolean; title: string }) => (
  <MyDialog open={open} onClose={form.onClose} headerText={title}>
    {/* Remounts on each open, so the reason starts empty. */}
    {open && <ReasonForm {...form} />}
  </MyDialog>
);

export default ReasonDialog;
