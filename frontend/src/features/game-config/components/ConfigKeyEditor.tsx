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
import ReasonDialog from "../../../components/ui/ReasonDialog";
import {
  apiError,
  formatPushDate,
} from "../../push-notification/push-notification.type";
import {
  activateGameConfigVersion,
  createGameConfigDraft,
  fetchGameConfigKey,
  fetchGameConfigVersion,
} from "../services/game-config.service";
import type {
  ConfigIssue,
  ConfigKeyDetail,
  ConfigVersionRow,
} from "../game-config.type";
import { diffPayloads, type PayloadChange } from "../config-diff";
import { httpStatus } from "../datetime";

export type ConfigFormProps<T> = {
  value: T;
  onChange: (next: T) => void;
  disabled: boolean;
};

type Pending =
  | { kind: "save"; activate: boolean }
  | { kind: "activate"; version: number; rollback: boolean }
  | null;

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

/**
 * Editor for one DriftGame remote config key: live version, form, changes
 * against live, save as draft or make live (with a reason), history with
 * activate and roll back. The server validates with DriftGame's schemas.
 */
function ConfigKeyEditor<T>({
  configKey,
  title,
  intro,
  renderForm,
  allowJson = true,
}: {
  configKey: string;
  title: string;
  intro?: ReactNode;
  renderForm?: (props: ConfigFormProps<T>) => ReactNode;
  allowJson?: boolean;
}) {
  const role = useSelector((state: RootState) => state.user.data?.role);
  const [detail, setDetail] = useState<ConfigKeyDetail<T> | null>(null);
  const [working, setWorking] = useState<T | null>(null);
  const [jsonMode, setJsonMode] = useState(!renderForm);
  const [jsonText, setJsonText] = useState("");
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [issues, setIssues] = useState<ConfigIssue[]>([]);
  const [pending, setPending] = useState<Pending>(null);
  const [busy, setBusy] = useState(false);
  const [viewing, setViewing] = useState<{ row: ConfigVersionRow; payload: T } | null>(null);

  const load = async () => {
    try {
      const res = await fetchGameConfigKey<T>(configKey);
      const data = res.data.data;
      setDetail(data);
      setWorking(structuredClone(data.active.payload));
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

  const confirm = async (reason: string) => {
    if (!pending) return;
    setBusy(true);
    try {
      if (pending.kind === "save") {
        const draft = await createGameConfigDraft(configKey, working, reason);
        const version = draft.data.data.version;
        if (pending.activate) {
          await activateGameConfigVersion(configKey, version, reason);
          toast.success(`v${version} is live`);
        } else {
          toast.success(`Draft v${version} saved`);
        }
      } else {
        const res = await activateGameConfigVersion(configKey, pending.version, reason);
        toast.success(res.data.message);
      }
      setPending(null);
      await load();
    } catch (error) {
      onServerError(error);
      setPending(null);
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
    return <p className="p-6">Loading…</p>;
  }

  const live = detail.active;
  const draftRows = detail.versions.filter((row) => row.status === "draft");

  return (
    <div className="flex flex-col gap-4">
      <div
        className="p-4 rounded-sm flex flex-wrap justify-between gap-3"
        style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)" }}
      >
        <div>
          <p className="text-xl font-bold">{title}</p>
          <p className="text-sm text-slate-600">{detail.description}</p>
          {intro && <div className="text-sm mt-2">{intro}</div>}
        </div>
        <div className="flex flex-col items-end gap-1 text-sm">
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
      {canEdit && draftRows.length > 0 && (
        <Alert
          severity="warning"
          action={
            <Button
              color="inherit"
              size="small"
              onClick={() =>
                setPending({ kind: "activate", version: draftRows[0].version, rollback: false })
              }
            >
              Make v{draftRows[0].version} live
            </Button>
          }
        >
          Draft v{draftRows[0].version} is saved but not live.
        </Alert>
      )}

      <Paper className="p-4 flex flex-col gap-4">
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
          renderForm({ value: working, onChange: setWorking, disabled: !canEdit })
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

        <div>
          <p className="font-semibold text-sm mb-1">Changes against the live version</p>
          <ChangeList changes={changes} />
        </div>

        {canEdit && (
          <div className="flex flex-wrap gap-2 justify-end">
            <Button
              disabled={changes.length === 0 || busy}
              onClick={() => {
                setWorking(structuredClone(live.payload));
                setJsonText(JSON.stringify(live.payload, null, 2));
                setIssues([]);
              }}
            >
              Discard changes
            </Button>
            <Button
              variant="outlined"
              disabled={changes.length === 0 || !!jsonError || busy}
              onClick={() => setPending({ kind: "save", activate: false })}
            >
              Save as draft
            </Button>
            <Button
              variant="contained"
              disabled={changes.length === 0 || !!jsonError || busy}
              onClick={() => setPending({ kind: "save", activate: true })}
            >
              Save and make live
            </Button>
          </div>
        )}
      </Paper>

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
                  <td className="py-1.5 whitespace-nowrap">
                    <Button size="small" onClick={() => void view(row)}>
                      View
                    </Button>
                    {canEdit && row.status !== "active" && (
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
            : pending?.kind === "activate" && pending.rollback
              ? `Roll back to v${pending.version}`
              : `Make v${pending?.kind === "activate" ? pending.version : ""} live`
        }
        confirmLabel={pending?.kind === "save" && !pending.activate ? "Save draft" : "Make live"}
        onClose={() => setPending(null)}
        onConfirm={(reason) => void confirm(reason)}
      >
        {pending?.kind === "save" ? (
          <ChangeList changes={changes} />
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
