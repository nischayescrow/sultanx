import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useSelector } from "react-redux";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Paper from "@mui/material/Paper";
import Switch from "@mui/material/Switch";
import FormControlLabel from "@mui/material/FormControlLabel";
import TextField from "@mui/material/TextField";
import toast from "react-hot-toast";
import type { RootState } from "../../../store/store";
import { STAFF_ROLE_KEYS } from "../../../lib/access/permissions";
import MyDialog from "../../../components/ui/MyDialog";
import ReasonDialog, { type ReasonExtras } from "../../../components/ui/ReasonDialog";
import {
  apiError,
  formatPushDate,
} from "../../push-notification/push-notification.type";
import {
  activateGameConfigVersion,
  approveGameConfigVersion,
  createGameConfigDraft,
  fetchGameConfigKey,
  fetchGameConfigVersion,
} from "../services/game-config.service";
import type {
  ConfigIssue,
  ConfigKeyDetail,
  ConfigVersionRow,
} from "../game-config.type";
import { approveBlockReason, canGiveLeadApproval } from "../approval";
import { diffPayloads, type PayloadChange } from "../config-diff";
import FormErrorBoundary from "./FormErrorBoundary";
import {
  ChecksPanel,
  REVIEW_COPY,
  ReviewRows,
  type ConfigCheck,
  type ReviewInfo,
} from "./ReviewPanels";
import { httpStatus } from "../datetime";
import { joinReason } from "../reason";
import { EmptyNumbersProvider } from "./EmptyNumbers";
import RingLoader from "../../../components/common/loader/RingLoader";

export type ConfigFormProps<T> = {
  value: T;
  onChange: (next: T) => void;
  disabled: boolean;
  /**
   * A live switch (row 41, e.g. Elimination Turn off / on): applies `apply` to
   * the payload that is live now and makes it live at once (one admin, no
   * second approval, optional reason, audit row). Unsaved edits on the page
   * are kept, with the same change applied. Resolves true when it went live.
   */
  liveSwitch?: (apply: (payload: T) => T, reason: string) => Promise<boolean>;
  /** The payload live now (what players have). A live switch reads its state from this, not `value`. */
  live?: T;
  /**
   * A form whose own Checks panel must pass before saving (ADM-06b "Checks
   * before scheduling") reports here whether one fails; while it does, both
   * Save buttons are off. The game still checks every save.
   */
  onBlocked?: (blocked: boolean) => void;
};

type Pending =
  | { kind: "save"; activate: boolean }
  | { kind: "activate"; version: number; rollback: boolean }
  | { kind: "approve"; version: number; why: string }
  | null;

/**
 * Keys whose game route refuses a save without a reason (DriftGame
 * `CONFIG_REGISTRY[key].reasonRequired`, config/keys/registry.ts). Every other
 * key takes an optional reason (Lobby Config #10). The game still enforces it.
 */
export const REASON_REQUIRED_KEYS: readonly string[] = [
  "ab_roles",
  "notif_guardrails",
  "calendar_windows",
  "account_privacy",
  "legal",
  "bot_skill",
  "matchmaking",
];

/** Waiting for LEAD sign-off before it may go live. */
const awaitsApproval = (row: ConfigVersionRow) =>
  !!row.approvalRequired && !row.approvedAt;

const STATUS_COLOR: Record<string, "success" | "default" | "warning"> = {
  active: "success",
  draft: "warning",
  retired: "default",
};

const ChangeList = ({ changes }: { changes: PayloadChange[] }) =>
  changes.length === 0 ? (
    <p className="text-sm text-slate-500">No differences from the live version.</p>
  ) : (
    <ul className="text-xs font-mono flex flex-col gap-1 max-h-72 overflow-y-auto">
      {changes.map((change) => (
        <li key={change.path} className="break-all">
          <span className="font-semibold">{change.path}</span>:{" "}
          <span className="text-red-700 line-through">{change.before}</span>{" "}
          → <span className="text-green-700">{change.after}</span>
        </li>
      ))}
    </ul>
  );

/** A check function that throws (half-typed value) shows one failed line instead of breaking the page. */
function safeChecks<T>(checks: (value: T) => ConfigCheck[], value: T): ConfigCheck[] {
  try {
    return checks(value);
  } catch {
    return [{ ok: false, text: "Checks cannot run on this value yet" }];
  }
}

/**
 * Editor for one DriftGame remote config key: live version, form, changes
 * against live, save as draft or make live (with a reason), history with
 * activate and roll back. DriftGame validates every change and asks for LEAD
 * approval where the admin decisions require it (Prosperity, rank carry %,
 * ranked activation, High-tier A/B); only LEAD approves here (BF61).
 */
function ConfigKeyEditor<T>({
  configKey,
  title,
  intro,
  renderForm,
  allowJson = true,
  requireGddRef = false,
  onSaved,
  checks,
  review,
}: {
  configKey: string;
  title: string;
  intro?: ReactNode;
  renderForm?: (props: ConfigFormProps<T>) => ReactNode;
  allowJson?: boolean;
  /** Design values (economy, rank): saving needs the GDD reference. */
  requireGddRef?: boolean;
  /** After a save, approval or activation goes through (a page refreshing its summary of the live values). */
  onSaved?: () => void;
  /** The board's "Checks" panel, worked out from the edited value. */
  checks?: (value: T) => ConfigCheck[];
  /** The board's "Review change" rows for this key. */
  review?: ReviewInfo;
}) {
  const role = useSelector((state: RootState) => state.user.data?.role);
  const me = useSelector((state: RootState) => state.user.data?.id);
  const [detail, setDetail] = useState<ConfigKeyDetail<T> | null>(null);
  const [working, setWorking] = useState<T | null>(null);
  const [jsonMode, setJsonMode] = useState(!renderForm);
  const [jsonText, setJsonText] = useState("");
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [issues, setIssues] = useState<ConfigIssue[]>([]);
  const [pending, setPending] = useState<Pending>(null);
  const [busy, setBusy] = useState(false);
  const [viewing, setViewing] = useState<{ row: ConfigVersionRow; payload: T } | null>(null);
  // Set by the form (`onBlocked`) while one of its own checks fails.
  const [formBlocked, setFormBlocked] = useState(false);
  // BF68 item 4: a number box the user emptied (it keeps no value, so Save stays off).
  const [numberEmpty, setNumberEmpty] = useState(false);
  // Bumped when the whole payload is replaced (load, open a draft, reset): the form restarts with full boxes.
  const [formEpoch, setFormEpoch] = useState(0);

  const load = async () => {
    try {
      const res = await fetchGameConfigKey<T>(configKey);
      const data = res.data.data;
      setDetail(data);
      setWorking(structuredClone(data.active.payload));
      setFormEpoch((n) => n + 1);
      setJsonText(JSON.stringify(data.active.payload, null, 2));
      setJsonError(null);
      setIssues([]);
    } catch (error) {
      if (httpStatus(error) !== 401) toast.error(apiError(error));
    }
  };

  useEffect(() => {
    void load();
  }, [configKey]);

  const roleKey = STAFF_ROLE_KEYS[role ?? -1];
  const canEdit =
    !!detail && !detail.readOnly && !!roleKey && detail.editors.includes(roleKey);
  // BF61 (Ashish 2026-12-14, Lobby Config #11, ADM-47): only LEAD gives LEAD
  // approvals (ADMIN no longer), and never on a version the same login
  // drafted (the game refuses both: CONFIG_NOT_APPROVER / CONFIG_SELF_APPROVAL).
  const canApprove = canGiveLeadApproval(roleKey);
  const blockOf = (row: ConfigVersionRow) => approveBlockReason(row, roleKey, me);

  const changes = useMemo(
    () => (detail && working ? diffPayloads(detail.active.payload, working) : []),
    [detail, working],
  );

  const setFromJson = (text: string) => {
    setJsonText(text);
    try {
      setWorking(JSON.parse(text) as T);
      setJsonError(null);
    } catch (error) {
      setJsonError(error instanceof Error ? error.message : "Invalid JSON");
    }
  };

  const toggleJson = (on: boolean) => {
    if (on && working) setJsonText(JSON.stringify(working, null, 2));
    setJsonMode(on);
  };

  const onServerError = (error: unknown) => {
    const data = (error as { response?: { data?: { issues?: unknown } } })?.response?.data;
    setIssues(Array.isArray(data?.issues) ? (data.issues as ConfigIssue[]) : []);
    if (httpStatus(error) !== 401) toast.error(apiError(error));
  };

  const confirm = async (typed: string, extras: ReasonExtras) => {
    if (!pending) return;
    const reason = joinReason(typed, extras.gddRef);
    const password = extras.password ?? "";
    setBusy(true);
    try {
      if (pending.kind === "save") {
        const base = detail?.active.version;
        const draft = await createGameConfigDraft(configKey, working, reason, base);
        const { version, approvalRequired } = draft.data.data;
        // BF61: the drafter never approves its own change; another LEAD
        // login signs it off, then it goes live.
        if (pending.activate && approvalRequired) {
          toast.success(`Draft v${version} saved; it needs LEAD approval from another login (${approvalRequired})`);
        } else if (pending.activate) {
          await activateGameConfigVersion(configKey, version, reason, base);
          toast.success(`v${version} is live`);
        } else {
          toast.success(`Draft v${version} saved`);
        }
      } else if (pending.kind === "approve") {
        const res = await approveGameConfigVersion(
          configKey,
          pending.version,
          reason,
          password,
        );
        toast.success(res.data.message);
      } else {
        const res = await activateGameConfigVersion(configKey, pending.version, reason, detail?.active.version);
        toast.success(res.data.message);
      }
      setPending(null);
      await load();
      onSaved?.();
    } catch (error) {
      onServerError(error);
      setPending(null);
    } finally {
      setBusy(false);
    }
  };

  const liveSwitch = async (apply: (payload: T) => T, reason: string): Promise<boolean> => {
    setBusy(true);
    try {
      const fresh = (await fetchGameConfigKey<T>(configKey)).data.data;
      // BF68 B2: the unsaved edits on this page were made on top of the version it loaded. If
      // another version is live now, switching would leave those edits on an older copy: refuse.
      if (detail && fresh.active.version !== detail.active.version) {
        toast.error("Someone saved a newer version. Reload and make your change again.");
        return false;
      }
      const base = fresh.active.version;
      const draft = await createGameConfigDraft(configKey, apply(structuredClone(fresh.active.payload)), reason, base);
      const { version, approvalRequired } = draft.data.data;
      if (approvalRequired) {
        toast.error(`Saved as draft v${version}: it needs LEAD approval (${approvalRequired})`);
        return false;
      }
      await activateGameConfigVersion(configKey, version, reason, base);
      const keep = working;
      const res = await fetchGameConfigKey<T>(configKey);
      const next = keep ? apply(structuredClone(keep)) : structuredClone(res.data.data.active.payload);
      setDetail(res.data.data);
      setWorking(next);
      setFormEpoch((n) => n + 1);
      setJsonText(JSON.stringify(next, null, 2));
      toast.success(`v${version} is live`);
      onSaved?.();
      return true;
    } catch (error) {
      onServerError(error);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const view = async (row: ConfigVersionRow) => {
    try {
      const res = await fetchGameConfigVersion<T>(configKey, row.version);
      setViewing({ row, payload: res.data.data.payload });
    } catch (error) {
      if (httpStatus(error) !== 401) toast.error(apiError(error));
    }
  };

  if (!detail || working === null) {
    return <RingLoader />;
  }

  const live = detail.active;
  const draftRows = detail.versions.filter((row) => row.status === "draft");
  const latestDraft = draftRows[0];

  return (
    <div className="flex flex-col gap-4">
      <div
        className="p-4 rounded-sm flex flex-wrap justify-between gap-3"
        style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)" }}
      >
        <div className="flex-1 min-w-[16rem]">
          <p className="text-xl font-bold">{title}</p>
          <p className="text-sm text-slate-600">{detail.description}</p>
          {intro && <div className="text-sm mt-2">{intro}</div>}
        </div>
        {/* QA-003: status stays top-right; when it wraps under the text (narrow screens) it lines up left. */}
        <div className="shrink-0 flex flex-col items-start sm:items-end gap-1 text-sm">
          <Chip
            color="success"
            label={live.version === 0 ? "Live: game default" : `Live: v${live.version}`}
          />
          <span className="text-slate-500">
            Edited by {detail.editors.join(", ")}
            {detail.readOnly ? " · changed from the game server" : ""}
          </span>
        </div>
      </div>

      {live.invalid && (
        <Alert severity="error">
          The live version does not pass the game's checks, so the game is using
          its default instead. Save a corrected version.
        </Alert>
      )}
      {detail.readOnly && (
        <Alert severity="info">
          This setting is shown read-only. The game server changes it so players
          get the live alert; edit it there for now.
        </Alert>
      )}
      {!detail.readOnly && !canEdit && (
        <Alert severity="info">
          Your role can view this setting but not change it.
        </Alert>
      )}
      {latestDraft && awaitsApproval(latestDraft) && (
        <Alert
          severity="warning"
          action={
            canApprove ? (
              <Button
                color="inherit"
                size="small"
                disabled={!!blockOf(latestDraft)}
                onClick={() =>
                  setPending({
                    kind: "approve",
                    version: latestDraft.version,
                    why: latestDraft.approvalRequired ?? "",
                  })
                }
              >
                Approve v{latestDraft.version}
              </Button>
            ) : undefined
          }
        >
          Draft v{latestDraft.version} needs LEAD approval before it can go live
          ({latestDraft.approvalRequired}).
          {blockOf(latestDraft) && ` ${blockOf(latestDraft)}`}
        </Alert>
      )}
      {canEdit && latestDraft && !awaitsApproval(latestDraft) && (
        <Alert
          severity="warning"
          action={
            <Button
              color="inherit"
              size="small"
              onClick={() =>
                setPending({ kind: "activate", version: latestDraft.version, rollback: false })
              }
            >
              Make v{latestDraft.version} live
            </Button>
          }
        >
          Draft v{latestDraft.version} is saved but not live
          {latestDraft.approvedBy ? ` (approved by ${latestDraft.approvedBy})` : ""}.
        </Alert>
      )}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px] items-start">
      <Paper className="p-4 flex flex-col gap-4 min-w-0">
        {renderForm && allowJson && (
          <FormControlLabel
            control={
              <Switch checked={jsonMode} onChange={(event) => toggleJson(event.target.checked)} />
            }
            label="Edit as JSON"
          />
        )}
        {jsonMode || !renderForm ? (
          <TextField
            multiline
            minRows={14}
            value={jsonText}
            onChange={(event) => setFromJson(event.target.value)}
            disabled={!canEdit}
            error={!!jsonError}
            helperText={jsonError ?? " "}
            slotProps={{ htmlInput: { style: { fontFamily: "monospace", fontSize: 13 } } }}
          />
        ) : (
          <FormErrorBoundary resetKey={working}>
            <EmptyNumbersProvider key={formEpoch} onChange={setNumberEmpty}>
              {renderForm({
                value: working,
                onChange: setWorking,
                disabled: !canEdit,
                liveSwitch,
                live: live.payload,
                onBlocked: setFormBlocked,
              })}
            </EmptyNumbersProvider>
          </FormErrorBoundary>
        )}

        {issues.length > 0 && (
          <Alert severity="error">
            <p className="font-semibold">The game would reject this:</p>
            <ul className="list-disc pl-5">
              {issues.map((issue, index) => (
                <li key={`${issue.path}-${index}`}>
                  <span className="font-mono">{issue.path || "(whole setting)"}</span>:{" "}
                  {issue.message}
                </li>
              ))}
            </ul>
          </Alert>
        )}

      </Paper>

      <div className="flex flex-col gap-4 xl:sticky xl:top-4">
        {checks && working !== null && <ChecksPanel checks={safeChecks(checks, working)} />}
        <Paper className="p-4 flex flex-col gap-3">
          <p className="font-semibold">{REVIEW_COPY.review}</p>
          {changes.length === 0 ? (
            <p className="text-sm text-slate-500">{REVIEW_COPY.noChanges}</p>
          ) : (
            <ChangeList changes={changes} />
          )}
          <p className="text-xs text-slate-500">
            {REASON_REQUIRED_KEYS.includes(configKey)
              ? REVIEW_COPY.reasonRequiredNote
              : REVIEW_COPY.reasonNote}
          </p>
          <ReviewRows
            rows={[
              { label: REVIEW_COPY.applies, value: review?.applies ?? REVIEW_COPY.defaultApplies },
              { label: REVIEW_COPY.logged, value: REVIEW_COPY.loggedValue },
              ...(review?.whoEdits ? [{ label: REVIEW_COPY.whoEdits, value: review.whoEdits }] : []),
              {
                label: REVIEW_COPY.approval,
                value:
                  review?.approval ??
                  (detail.approvalRules ? REVIEW_COPY.approvalLead : REVIEW_COPY.approvalNone),
              },
              ...(review?.review ? [{ label: REVIEW_COPY.reviewBy, value: review.review }] : []),
              ...(review?.rows ?? []),
            ]}
          />
        {canEdit && (
          <div className="flex flex-wrap gap-2 justify-end">
            <Button
              disabled={changes.length === 0 || busy}
              onClick={() => {
                setWorking(structuredClone(live.payload));
                setFormEpoch((n) => n + 1);
                setJsonText(JSON.stringify(live.payload, null, 2));
                setIssues([]);
              }}
            >
              Discard changes
            </Button>
            <Button
              variant="outlined"
              disabled={changes.length === 0 || !!jsonError || busy || formBlocked || numberEmpty}
              onClick={() => setPending({ kind: "save", activate: false })}
            >
              Save as draft
            </Button>
            <Button
              variant="contained"
              disabled={changes.length === 0 || !!jsonError || busy || formBlocked || numberEmpty}
              onClick={() => setPending({ kind: "save", activate: true })}
            >
              Save and make live
            </Button>
          </div>
        )}
        {canEdit && formBlocked && changes.length > 0 && (
          <p className="text-xs text-red-700 text-right">Fix the ✕ checks to save.</p>
        )}
        {canEdit && numberEmpty && (
          <p className="text-xs text-red-700 text-right">A number box is empty: enter a number to save.</p>
        )}
        </Paper>
      </div>
      </div>

      <Paper className="p-4">
        <p className="font-semibold mb-2">History</p>
        {detail.versions.length === 0 ? (
          <p className="text-sm text-slate-500">
            Nothing saved yet; the game is using its built-in default.
          </p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-slate-500">
                <th className="py-1">Version</th>
                <th className="py-1">Status</th>
                <th className="py-1">Reason</th>
                <th className="py-1">Saved</th>
                <th className="py-1">Made live</th>
                <th className="py-1">Approval</th>
                <th className="py-1" />
              </tr>
            </thead>
            <tbody>
              {detail.versions.map((row) => (
                <tr key={row.version} className="border-t border-slate-100 align-top">
                  <td className="py-1.5">v{row.version}</td>
                  <td className="py-1.5">
                    <Chip size="small" label={row.status} color={STATUS_COLOR[row.status] ?? "default"} />
                  </td>
                  <td className="py-1.5 max-w-72">{row.reason ?? "—"}</td>
                  <td className="py-1.5">
                    {formatPushDate(row.createdAt)}
                    {row.createdBy ? ` · ${row.createdBy}` : ""}
                  </td>
                  <td className="py-1.5">
                    {formatPushDate(row.activatedAt)}
                    {row.activatedBy ? ` · ${row.activatedBy}` : ""}
                  </td>
                  <td className="py-1.5">
                    {row.approvedAt ? (
                      `${formatPushDate(row.approvedAt)}${row.approvedBy ? ` · ${row.approvedBy}` : ""}`
                    ) : awaitsApproval(row) && row.status !== "active" ? (
                      <Chip size="small" color="warning" label="Needs LEAD" />
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="py-1.5 whitespace-nowrap">
                    <Button size="small" onClick={() => void view(row)}>
                      View
                    </Button>
                    {canApprove && row.status !== "active" && awaitsApproval(row) && (
                      <Button
                        disabled={!!blockOf(row)}
                        title={blockOf(row) ?? undefined}
                        size="small"
                        onClick={() =>
                          setPending({
                            kind: "approve",
                            version: row.version,
                            why: row.approvalRequired ?? "",
                          })
                        }
                      >
                        Approve
                      </Button>
                    )}
                    {canEdit && row.status !== "active" && !awaitsApproval(row) && (
                      <Button
                        size="small"
                        onClick={() =>
                          setPending({
                            kind: "activate",
                            version: row.version,
                            rollback: row.status === "retired",
                          })
                        }
                      >
                        {row.status === "retired" ? "Roll back" : "Make live"}
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Paper>

      <ReasonDialog
        open={!!pending}
        busy={busy}
        title={
          pending?.kind === "save"
            ? pending.activate
              ? "Save and make live"
              : "Save as draft"
            : pending?.kind === "approve"
              ? `Approve v${pending.version}`
              : pending?.kind === "activate" && pending.rollback
                ? `Roll back to v${pending.version}`
                : `Make v${pending?.kind === "activate" ? pending.version : ""} live`
        }
        confirmLabel={
          pending?.kind === "save" && !pending.activate
            ? "Save draft"
            : pending?.kind === "approve"
              ? "Approve"
              : "Make live"
        }
        askPassword={pending?.kind === "approve"}
        askGddRef={requireGddRef && pending?.kind === "save"}
        reasonRequired={REASON_REQUIRED_KEYS.includes(configKey)}
        onClose={() => setPending(null)}
        onConfirm={(reason, extras) => void confirm(reason, extras)}
      >
        {pending?.kind === "save" ? (
          <ChangeList changes={changes} />
        ) : pending?.kind === "approve" ? (
          <p className="text-sm">
            Sign-off for: {pending.why}. Live Ops can then make it live.
          </p>
        ) : (
          <p className="text-sm">
            The game picks this up within 5 minutes. Matches already running
            keep the settings they started with.
          </p>
        )}
      </ReasonDialog>

      <MyDialog
        open={!!viewing}
        onClose={() => setViewing(null)}
        headerText={viewing ? `${configKey} v${viewing.row.version}` : ""}
      >
        {viewing && (
          <div className="w-[min(820px,92vw)] p-6 flex flex-col gap-4">
            <div>
              <p className="font-semibold text-sm mb-1">Differences from the live version</p>
              <ChangeList changes={diffPayloads(live.payload, viewing.payload)} />
            </div>
            <pre className="text-xs bg-slate-50 border border-slate-200 rounded-md p-3 overflow-x-auto max-h-96">
              {JSON.stringify(viewing.payload, null, 2)}
            </pre>
          </div>
        )}
      </MyDialog>
    </div>
  );
}

export default ConfigKeyEditor;
