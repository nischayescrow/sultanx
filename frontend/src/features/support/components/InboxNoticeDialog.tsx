import { useState } from "react";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import toast from "react-hot-toast";
import MyDialog from "../../../components/ui/MyDialog";
import { apiError } from "../../push-notification/push-notification.type";
import { sendInboxNotice } from "../services/support.service";

const DEEPLINK = /^sultanx:\/\/[a-z0-9_-]+(\/[A-Za-z0-9_.-]+)*$/;

type Props = {
  open: boolean;
  /** Admin user ids (Mongo ids) to send to. */
  userIds: string[];
  onClose: () => void;
  onSent?: () => void;
};

/**
 * Admin or compensation notice to the player's Inbox (Notifications R17).
 * Players see it under "A note from the Sultan X team", kept 90 days.
 */
const InboxNoticeForm = ({ userIds, onClose, onSent }: Omit<Props, "open">) => {
  const [en, setEn] = useState("");
  const [ar, setAr] = useState("");
  const [deeplink, setDeeplink] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const linkOk = !deeplink || DEEPLINK.test(deeplink);
  const valid = en.trim() && ar.trim() && linkOk && reason.trim().length >= 3;

  const send = async () => {
    setBusy(true);
    try {
      const res = await sendInboxNotice({
        userIds,
        text: { en: en.trim(), ar: ar.trim() },
        deeplink: deeplink || undefined,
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
      <p className="text-sm text-slate-600">
        To {userIds.length} player{userIds.length === 1 ? "" : "s"}. Shown in the
        Inbox under “A note from the Sultan X team” for 90 days. This sends text
        only; grant items or currency separately.
      </p>
      <TextField label="Message (English)" multiline minRows={3} value={en}
        slotProps={{ htmlInput: { maxLength: 2000 } }} onChange={(e) => setEn(e.target.value)} />
      <TextField label="Message (Arabic)" multiline minRows={3} value={ar}
        slotProps={{ htmlInput: { maxLength: 2000, dir: "rtl" } }} onChange={(e) => setAr(e.target.value)} />
      <TextField label="Opens (optional)" placeholder="sultanx://store" value={deeplink}
        error={!linkOk} helperText={linkOk ? " " : "Use a sultanx:// route"}
        onChange={(e) => setDeeplink(e.target.value.trim())} />
      <TextField label="Reason (audit log)" value={reason} onChange={(e) => setReason(e.target.value)}
        helperText="For example the ticket number or incident" />
      <div className="flex justify-end gap-2">
        <Button onClick={onClose} disabled={busy}>Cancel</Button>
        <Button variant="contained" disabled={!valid || busy} onClick={() => void send()}>
          Send notice
        </Button>
      </div>
    </div>
  );
};

const InboxNoticeDialog = ({ open, ...props }: Props) => (
  <MyDialog open={open} onClose={props.onClose} headerText="Send Inbox notice">
    {open && <InboxNoticeForm {...props} />}
  </MyDialog>
);

export default InboxNoticeDialog;
