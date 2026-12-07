import { useState } from "react";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import toast from "react-hot-toast";
import MyDialog from "../../../components/ui/MyDialog";
import ArabicField from "../../game-config/components/ArabicField";
import { apiError } from "../../push-notification/push-notification.type";
import { sendInboxNotice } from "../services/support.service";

type Props = {
  open: boolean;
  /** Admin user ids (Mongo ids) to send to. */
  userIds: string[];
  onClose: () => void;
  onSent?: () => void;
};

/**
 * Admin or compensation notice to the player's Inbox (Notifications R17).
 * NEW-13 (fix 28): staff title + body (EN, optional AR with "Convert from
 * English"), text only, reason required; logged in the audit log (ADM-39).
 * Kept 90 days. An empty Arabic field sends the English text (Phase 1).
 */
const InboxNoticeForm = ({ userIds, onClose, onSent }: Omit<Props, "open">) => {
  const [titleEn, setTitleEn] = useState("A note from the Sultan X team");
  const [titleAr, setTitleAr] = useState<string | null>(null);
  const [en, setEn] = useState("");
  const [ar, setAr] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const valid = titleEn.trim() && en.trim() && reason.trim().length >= 3;

  const send = async () => {
    setBusy(true);
    try {
      const res = await sendInboxNotice({
        userIds,
        title: { en: titleEn.trim(), ar: titleAr?.trim() || titleEn.trim() },
        text: { en: en.trim(), ar: ar?.trim() || en.trim() },
        reason: reason.trim(),
      });
      toast.success(res.data.message);
      onSent?.();
      onClose();
    } catch (error) {
      toast.error(apiError(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="w-[min(620px,92vw)] p-6 flex flex-col gap-3">
      <p className="text-sm font-semibold">Admin / compensation notice · text only</p>
      <p className="text-sm text-slate-600">
        To {userIds.length} Captain{userIds.length === 1 ? "" : "s"}. Shown in the
        Inbox for 90 days. This sends text only; grant items or currency separately.
      </p>
      <TextField size="small" label="Title · English" value={titleEn}
        slotProps={{ htmlInput: { maxLength: 120 } }} onChange={(e) => setTitleEn(e.target.value)} />
      <ArabicField label="Title" value={titleAr} english={titleEn} maxLength={120}
        onChange={setTitleAr} />
      <TextField label="Message · English" multiline minRows={3} value={en}
        slotProps={{ htmlInput: { maxLength: 2000 } }} onChange={(e) => setEn(e.target.value)} />
      <ArabicField label="Message" value={ar} english={en} maxLength={2000} multiline
        onChange={setAr} />
      <TextField label="Reason" required value={reason} onChange={(e) => setReason(e.target.value)}
        helperText="Logged in the audit log. For example the ticket number or incident" />
      <div className="flex justify-end gap-2">
        <Button onClick={onClose} disabled={busy}>Cancel</Button>
        <Button variant="contained" disabled={!valid || busy} onClick={() => void send()}>
          Send to Inbox
        </Button>
      </div>
      <p className="text-xs text-slate-500">
        No attachments (claimable items come with Inbox v2). Logged in ADM-39.
      </p>
    </div>
  );
};

const InboxNoticeDialog = ({ open, ...props }: Props) => (
  <MyDialog open={open} onClose={props.onClose} headerText="Send Inbox notice">
    {open && <InboxNoticeForm {...props} />}
  </MyDialog>
);

export default InboxNoticeDialog;
