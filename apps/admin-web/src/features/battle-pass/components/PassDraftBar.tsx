import { ROLE_LABEL } from "../../../lib/access/role-labels";
import { useState } from "react";
import { useSelector } from "react-redux";
import type { RootState } from "../../../store/store";
import { STAFF_ROLE_KEYS } from "../../../lib/access/permissions";
import { approveBlockReason } from "../../game-config/approval";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import toast from "react-hot-toast";
import ReasonDialog, { type ReasonExtras } from "../../../components/ui/ReasonDialog";
import { apiError } from "../../push-notification/push-notification.type";
import { httpStatus } from "../../game-config/datetime";
import {
  activateGameConfigVersion,
  approveGameConfigVersion,
} from "../../game-config/services/game-config.service";
import type { ConfigVersionRow } from "../../game-config/game-config.type";
import { BATTLE_PASSES_KEY } from "../useBattlePassData";

type Pending = { kind: "approve" | "activate"; row: ConfigVersionRow } | null;

/**
 * The saved-but-not-live draft of the pass config: LEAD or Admin approves it
 * (Battle Pass S1 Rules #24: prices and any change to a live pass), then Live
 * Ops makes it live. Same calls as the config editors (approve, activate).
 */
const PassDraftBar = ({
  draft,
  canEdit,
  canApprove,
  onDone,
  configKey = BATTLE_PASSES_KEY,
  baseVersion,
}: {
  draft: ConfigVersionRow;
  canEdit: boolean;
  canApprove: boolean;
  onDone: () => void;
  /** The config key the draft belongs to (ADM-10 Live Events reuses this bar). */
  configKey?: string;
  /** The live version the page loaded (BF68 B2): going live is refused if another one is live by now. */
  baseVersion?: number;
}) => {
  const [pending, setPending] = useState<Pending>(null);
  const [busy, setBusy] = useState(false);
  const needsApproval = !!draft.approvalRequired && !draft.approvedAt;
  // BF61: LEAD only, never the login that drafted it.
  const role = useSelector((state: RootState) => state.user.data?.role);
  const me = useSelector((state: RootState) => state.user.data?.id);
  const block = approveBlockReason(draft, STAFF_ROLE_KEYS[role ?? -1], me);

  const confirm = async (reason: string, extras: ReasonExtras) => {
    if (!pending) return;
    setBusy(true);
    try {
      const res =
        pending.kind === "approve"
          ? await approveGameConfigVersion(configKey, pending.row.version, reason, extras.password ?? "")
          : await activateGameConfigVersion(configKey, pending.row.version, reason, baseVersion);
      toast.success(res.data.message);
      setPending(null);
      onDone();
    } catch (error) {
      if (httpStatus(error) !== 401) toast.error(apiError(error));
      setPending(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {needsApproval ? (
        <Alert
          severity="warning"
          action={
            canApprove ? (
              <Button color="inherit" size="small" disabled={!!block} onClick={() => setPending({ kind: "approve", row: draft })}>
                Approve v{draft.version}
              </Button>
            ) : undefined
          }
        >
          Draft v{draft.version} is waiting for {ROLE_LABEL.lead} approval before it can go live ({draft.approvalRequired}).
          {canApprove && block ? ` ${block}` : ""}
        </Alert>
      ) : (
        <Alert
          severity="info"
          action={
            canEdit ? (
              <Button color="inherit" size="small" onClick={() => setPending({ kind: "activate", row: draft })}>
                Make v{draft.version} live
              </Button>
            ) : undefined
          }
        >
          Draft v{draft.version} is saved but not live
          {draft.approvedBy ? ` (approved by ${draft.approvedBy})` : ""}.
        </Alert>
      )}
      <ReasonDialog
        open={!!pending}
        busy={busy}
        title={pending?.kind === "approve" ? `Approve v${pending.row.version}` : `Make v${pending?.row.version ?? ""} live`}
        confirmLabel={pending?.kind === "approve" ? "Approve" : "Make live"}
        askPassword={pending?.kind === "approve"}
        onClose={() => setPending(null)}
        onConfirm={(reason, extras) => void confirm(reason, extras)}
      >
        {pending?.kind === "approve" ? (
          <p className="text-sm">Sign-off for: {pending.row.approvalRequired}. Live Ops can then make it live.</p>
        ) : (
          <p className="text-sm">
            Players get it on the next config fetch. Rewards already claimed stay owned.
          </p>
        )}
      </ReasonDialog>
    </>
  );
};

export default PassDraftBar;
