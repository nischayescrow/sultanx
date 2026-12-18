import { useEffect, useState } from "react";
import { useSelector } from "react-redux";
import { Link } from "react-router-dom";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import FormControlLabel from "@mui/material/FormControlLabel";
import MenuItem from "@mui/material/MenuItem";
import Radio from "@mui/material/Radio";
import RadioGroup from "@mui/material/RadioGroup";
import Paper from "@mui/material/Paper";
import TextField from "@mui/material/TextField";
import toast from "react-hot-toast";
import type { RootState } from "../store/store";
import MyDialog from "../components/ui/MyDialog";
import { STAFF_ROLE_LABELS, StaffRole } from "../lib/access/permissions";
import {
  apiError,
  formatPushDate,
} from "../features/push-notification/push-notification.type";
import {
  createStaff,
  fetchStaff,
  resetStaffPassword,
  setStaffActive,
  setStaffRole,
  updateStaffProfile,
  type NewStaff,
  type StaffRow,
} from "../features/staff/staff.service";
import RingLoader from "../components/common/loader/RingLoader";

const ROLES = Object.values(StaffRole);

/**
 * "What each role can do" (Admin canvas ADM-47; Lobby Config #11, Ashish
 * 2026-12-14: only Lead gives LEAD approvals; Admin = everything except LEAD
 * approvals; the same-login rule covers every approval).
 */
const ROLE_INFO: [number, string][] = [
  [
    StaffRole.ADMIN,
    "Everything except LEAD approvals (ranked activation, rank carry % changes, Prosperity, deals and prices, High-tier A/B tests, Battle Pass prices, live-pass changes)",
  ],
  [
    StaffRole.LIVE_OPS,
    "Modes, popups, maintenance, versions, events, drops, deals, auctions, Battle Passes, campaigns, item catalog (price changes need Lead sign-off); edits Prosperity, Lead approves; no audit log",
  ],
  [
    StaffRole.DESIGN,
    "Economy values, rank soft-reset carry % (drafts; Lead approves), Daily Reward; read-only on Prosperity; no audit log",
  ],
  [StaffRole.MARKETING, "Creates campaigns and templates; reads live ops"],
  [StaffRole.VIEWER, "Read-only"],
  [
    StaffRole.LEAD,
    "The only role that gives LEAD approvals: ranked activation (one Lead action, no draft), rank carry % changes, Prosperity, deals and prices, High-tier A/B tests, Battle Pass prices, live-pass changes; also campaigns and rollouts; reads the audit log",
  ],
  [StaffRole.SUPPORT, "Reports, appeals, tickets; grants Rename Cards; no RC or RG changes"],
  [StaffRole.QA, "Gives RC, RG and items to test accounts only; cannot set the Test account flag (Admin only)"],
];

/** Same rule as the BFF (CreateStaffDto / UpdateStaffProfileDto). */
const USERNAME = /^[A-Za-z0-9._@-]{3,60}$/;

/** Board copy for the ADM-47 edit panel and its "Review change" lines. */
const COPY = {
  editTitle: "Edit",
  usernameHelp: "Editable. Unique; used to sign in from the next sign-in.",
  nameHelp: "Shown in the audit log and approvals.",
  roleHelp: "One role per person.",
  resetHelp: "Reset gives a one-time password the person changes at next sign-in.",
  reviewTitle: "Review change",
  noChange: "No changes yet. Edit the name, username or role to review it here.",
  applies: "At the person's next page load",
  logged: "Who, old → new, when",
  whoEdits: "Admin only",
} as const;

/** Invited = a password was issued (new account or reset) and the person has not signed in since. */
const statusOf = (row: StaffRow) =>
  !row.active ? "Deactivated" : row.passwordReset && !row.lastSignIn ? "Invited" : "Active";

const EMPTY: NewStaff = { username: "", firstName: "", lastName: "", password: "", role: StaffRole.VIEWER };

/**
 * ADM-47 Staff and roles (ADMIN only, audited): who can sign in to the admin
 * site and with which shared role. Sign-in is username + password only.
 * There must always be at least one active Admin.
 */
const Staff = () => {
  const me = useSelector((state: RootState) => state.user.data?.id);
  const [rows, setRows] = useState<StaffRow[] | null>(null);
  const [roleFilter, setRoleFilter] = useState<number | null>(null);
  const [adding, setAdding] = useState<NewStaff | null>(null);
  const [oneTime, setOneTime] = useState<{ name: string; password: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<StaffRow | null>(null);
  /** SX-64: deactivating signs the person out at once, so it is confirmed first. */
  const [deactivating, setDeactivating] = useState<StaffRow | null>(null);
  const [newRole, setNewRole] = useState<number | null>(null);
  const [profile, setProfile] = useState({ firstName: "", lastName: "", username: "" });
  const startEdit = (row: StaffRow) => {
    setEditing(row);
    setNewRole(row.role);
    setProfile({
      firstName: row.firstName ?? "",
      lastName: row.lastName ?? "",
      username: row.username ?? "",
    });
  };

  const load = async () => {
    try {
      setRows((await fetchStaff()).data.data);
    } catch (error) {
      toast.error(apiError(error));
    }
  };

  useEffect(() => {
    void load();
  }, []);

  /** Patch one row in the list (SX-64: the saved values show before the reload ends). */
  const patchRow = (id: string, values: Partial<StaffRow>) =>
    setRows((prev) => prev?.map((r) => (r.id === id ? { ...r, ...values } : r)) ?? prev);

  const run = async (
    action: () => Promise<{ data: { message: string } }>,
    onSaved?: () => void,
  ) => {
    setBusy(true);
    try {
      toast.success((await action()).data.message);
      onSaved?.();
      await load();
      return true;
    } catch (error) {
      toast.error(apiError(error));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const reset = async (row: StaffRow) => {
    setBusy(true);
    try {
      const res = await resetStaffPassword(row.id);
      setOneTime({ name: row.name, password: res.data.data.oneTimePassword });
      await load();
    } catch (error) {
      toast.error(apiError(error));
    } finally {
      setBusy(false);
    }
  };

  const add = async () => {
    if (!adding) return;
    if (await run(() => createStaff(adding))) setAdding(null);
  };

  const shown = (rows ?? []).filter((r) => roleFilter === null || r.role === roleFilter);

  return (
    <div className="flex-1 flex flex-col gap-4 p-6">
      <div className="flex flex-wrap justify-between items-start gap-3">
        <div>
          <p className="text-sm text-slate-500">Staff</p>
          <p className="text-xl font-bold">Staff and roles</p>
          <p className="text-sm text-slate-600">
            Who can sign in to the admin site and what each role can do. Admin only; every
            change is in the audit log.
          </p>
        </div>
        <div className="flex gap-2">
          <Button component={Link} to="/audit" variant="outlined">
            Audit log
          </Button>
          <Button variant="contained" onClick={() => setAdding({ ...EMPTY })}>
            Add staff
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <Chip label="All" color={roleFilter === null ? "primary" : "default"}
          onClick={() => setRoleFilter(null)} />
        {ROLES.map((role) => (
          <Chip key={role} label={STAFF_ROLE_LABELS[role]}
            color={roleFilter === role ? "primary" : "default"}
            onClick={() => setRoleFilter(role)} />
        ))}
      </div>

      <Paper className="p-4 overflow-x-auto">
        {rows === null ? (
          <RingLoader size="sm" />
        ) : shown.length === 0 ? (
          <p className="text-sm text-slate-500">No staff accounts.</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-slate-500">
                <th className="py-1">Name</th>
                <th className="py-1">Username</th>
                <th className="py-1">Role</th>
                <th className="py-1">Last sign-in</th>
                <th className="py-1">Status</th>
                <th className="py-1" />
              </tr>
            </thead>
            <tbody>
              {shown.map((row) => {
                const self = row.id === me;
                return (
                  <tr key={row.id} className="border-t border-slate-100 align-top">
                    <td className="py-2">{row.name}{self ? " (you)" : ""}</td>
                    <td className="py-2">{row.username ?? "—"}</td>
                    <td className="py-2">{STAFF_ROLE_LABELS[row.role] ?? row.roleName}</td>
                    <td className="py-2">{formatPushDate(row.lastSignIn)}</td>
                    <td className="py-2">
                      <Chip size="small" color={row.active ? (statusOf(row) === "Invited" ? "info" : "success") : "default"}
                        label={statusOf(row)} />
                      {row.passwordReset && statusOf(row) !== "Invited" && (
                        <Chip size="small" variant="outlined" sx={{ ml: 1 }} label="New password due" />
                      )}
                    </td>
                    <td className="py-2 whitespace-nowrap">
                      <Button size="small" onClick={() => startEdit(row)}>
                        Edit
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        <p className="text-sm text-slate-500 mt-3">
          Sign-in is username and password only. Staff accounts are hidden from player lists.
        </p>
      </Paper>

      <Paper className="p-4 flex flex-col gap-2">
        <p className="font-semibold">What each role can do</p>
        {ROLE_INFO.map(([role, text]) => (
          <div key={role} className="text-sm flex gap-3">
            <span className="w-24 shrink-0 font-semibold">{STAFF_ROLE_LABELS[role]}</span>
            <span>{text}</span>
          </div>
        ))}
        <Alert severity="warning" sx={{ mt: 1 }}>
          There must always be at least one active Admin. The last Admin cannot be deactivated
          or moved to another role.
        </Alert>
        <Alert severity="info">
          Only Lead gives LEAD approvals, Prosperity included. For every approval, the
          same login can never draft and approve one change.
        </Alert>
      </Paper>

      <MyDialog open={!!editing} onClose={() => setEditing(null)}
        headerText={editing ? `${COPY.editTitle} · ${editing.name}` : COPY.editTitle}>
        {editing && (() => {
          const self = editing.id === me;
          const roleChanged = newRole !== null && newRole !== editing.role;
          const edits = {
            firstName: profile.firstName.trim() !== (editing.firstName ?? "") ? profile.firstName.trim() : undefined,
            lastName: profile.lastName.trim() !== (editing.lastName ?? "") ? profile.lastName.trim() : undefined,
            username:
              editing.username && profile.username.trim() !== editing.username ? profile.username.trim() : undefined,
          };
          const profileChanged = Object.values(edits).some((v) => v !== undefined);
          const usernameOk = !edits.username || USERNAME.test(edits.username);
          // Only an edited name must be non-empty: a role-only change on an older account
          // with no last name stays possible.
          const namesOk =
            (edits.firstName === undefined || !!edits.firstName) &&
            (edits.lastName === undefined || !!edits.lastName);
          const changed = roleChanged || profileChanged;
          const lines = [
            edits.firstName !== undefined || edits.lastName !== undefined
              ? `Name ${editing.name} → ${[profile.firstName.trim(), profile.lastName.trim()].join(" ")}`
              : null,
            edits.username ? `Username ${editing.username} → ${edits.username}` : null,
            roleChanged ? `Role ${STAFF_ROLE_LABELS[editing.role]} → ${STAFF_ROLE_LABELS[newRole!]}` : null,
          ].filter(Boolean);
          const publish = async () => {
            if (profileChanged && !(await run(() => updateStaffProfile(editing.id, edits)))) return;
            if (
              roleChanged &&
              !(await run(() => setStaffRole(editing.id, newRole!), () =>
                patchRow(editing.id, { role: newRole!, roleName: STAFF_ROLE_LABELS[newRole!] })))
            ) return;
            setEditing(null);
          };
          return (
            <div className="w-[min(560px,92vw)] p-6 flex flex-col gap-4">
              <div className="grid grid-cols-2 gap-3">
                <TextField size="small" label="First name" value={profile.firstName} disabled={busy}
                  slotProps={{ htmlInput: { maxLength: 60 } }} helperText={COPY.nameHelp}
                  onChange={(e) => setProfile((p) => ({ ...p, firstName: e.target.value }))} />
                <TextField size="small" label="Last name" value={profile.lastName} disabled={busy}
                  slotProps={{ htmlInput: { maxLength: 60 } }} helperText=" "
                  onChange={(e) => setProfile((p) => ({ ...p, lastName: e.target.value }))} />
                <TextField size="small" label="Username" value={editing.username ? profile.username : "—"}
                  disabled={busy || !editing.username} error={!usernameOk}
                  helperText={usernameOk ? COPY.usernameHelp : "3–60 letters, digits, . _ @ or -"}
                  onChange={(e) => setProfile((p) => ({ ...p, username: e.target.value }))} />
              </div>
              <div>
                <p className="text-sm font-semibold">Role</p>
                <RadioGroup row value={newRole ?? editing.role}
                  onChange={(event) => setNewRole(Number(event.target.value))}>
                  {ROLES.map((role) => (
                    <FormControlLabel key={role} value={role} disabled={busy || self}
                      control={<Radio size="small" />} label={STAFF_ROLE_LABELS[role]} />
                  ))}
                </RadioGroup>
                <p className="text-xs text-slate-500">
                  {self ? "You cannot change your own role. " : ""}{COPY.roleHelp}
                </p>
              </div>
              {!self && (
                <div className="flex flex-col gap-1">
                  <div className="flex flex-wrap gap-2">
                    <Button variant="outlined" disabled={busy || !editing.username}
                      onClick={() => void reset(editing)}>
                      Reset password
                    </Button>
                    <Button variant="outlined" color={editing.active ? "error" : "primary"} disabled={busy}
                      onClick={() => {
                        // Deactivate asks first (SX-64); Activate stays one click.
                        if (editing.active) {
                          setDeactivating(editing);
                          return;
                        }
                        void run(() => setStaffActive(editing.id, true), () => patchRow(editing.id, { active: true }))
                          .then((ok) => { if (ok) setEditing(null); });
                      }}>
                      {editing.active ? "Deactivate" : "Activate"}
                    </Button>
                  </div>
                  <p className="text-xs text-slate-500">{COPY.resetHelp}</p>
                </div>
              )}
              <div className="rounded border border-slate-200 p-3 flex flex-col gap-2">
                <p className="font-semibold text-sm">{COPY.reviewTitle}</p>
                <p className="text-sm">
                  {changed ? `${editing.name} · ${lines.join(" · ")}` : COPY.noChange}
                </p>
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                  <dt className="text-slate-500">Applies</dt>
                  <dd>{COPY.applies}</dd>
                  <dt className="text-slate-500">Logged</dt>
                  <dd>{COPY.logged}</dd>
                  <dt className="text-slate-500">Who edits</dt>
                  <dd>{COPY.whoEdits}</dd>
                </dl>
              </div>
              <div className="flex justify-end gap-2">
                <Button onClick={() => startEdit(editing)} disabled={!changed || busy}>Discard</Button>
                <Button variant="contained" disabled={!changed || busy || !usernameOk || !namesOk}
                  onClick={() => void publish()}>
                  Publish
                </Button>
              </div>
            </div>
          );
        })()}
      </MyDialog>

      <MyDialog open={!!deactivating} onClose={() => setDeactivating(null)} headerText="Deactivate staff">
        {deactivating && (
          <div className="w-[min(480px,92vw)] p-6 flex flex-col gap-4">
            <p className="text-sm">
              Deactivate <b>{deactivating.name}</b>
              {deactivating.username ? ` (${deactivating.username})` : ""}? They are signed out and
              can't sign in until reactivated.
            </p>
            <div className="flex justify-end gap-2">
              <Button onClick={() => setDeactivating(null)} disabled={busy}>Cancel</Button>
              <Button variant="contained" color="error" disabled={busy}
                onClick={() => {
                  const row = deactivating;
                  void run(() => setStaffActive(row.id, false), () => patchRow(row.id, { active: false }))
                    .then((ok) => {
                      setDeactivating(null);
                      if (ok) setEditing(null);
                    });
                }}>
                Deactivate
              </Button>
            </div>
          </div>
        )}
      </MyDialog>

      <MyDialog open={!!adding} onClose={() => setAdding(null)} headerText="Add staff">
        {adding && (
          <div className="w-[min(520px,92vw)] p-6 flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-3">
              <TextField size="small" label="First name" value={adding.firstName}
                onChange={(e) => setAdding({ ...adding, firstName: e.target.value })} />
              <TextField size="small" label="Last name" value={adding.lastName}
                onChange={(e) => setAdding({ ...adding, lastName: e.target.value })} />
            </div>
            <TextField size="small" label="Username" value={adding.username}
              helperText="Unique. Used to sign in."
              onChange={(e) => setAdding({ ...adding, username: e.target.value.trim() })} />
            <TextField size="small" label="One-time password" type="password"
              value={adding.password}
              helperText="At least 10 characters; share it privately. They set their own at first sign-in."
              onChange={(e) => setAdding({ ...adding, password: e.target.value })} />
            <TextField select size="small" label="Role" value={adding.role}
              helperText="One role per person."
              onChange={(e) => setAdding({ ...adding, role: Number(e.target.value) })}>
              {ROLES.map((role) => (
                <MenuItem key={role} value={role}>{STAFF_ROLE_LABELS[role]}</MenuItem>
              ))}
            </TextField>
            <div className="flex justify-end gap-2">
              <Button onClick={() => setAdding(null)}>Cancel</Button>
              <Button variant="contained" disabled={busy || adding.password.length < 10
                || adding.username.length < 3 || !adding.firstName || !adding.lastName}
                onClick={() => void add()}>
                Add
              </Button>
            </div>
          </div>
        )}
      </MyDialog>

      <MyDialog open={!!oneTime} onClose={() => setOneTime(null)} headerText="One-time password">
        {oneTime && (
          <div className="w-[min(480px,92vw)] p-6 flex flex-col gap-3">
            <p className="text-sm">
              Give this to {oneTime.name} privately. It is shown only once; they set their own
              password when they next sign in.
            </p>
            <p className="font-mono text-lg select-all bg-slate-50 border border-slate-200 rounded-md p-3">
              {oneTime.password}
            </p>
            <div className="flex justify-end">
              <Button variant="contained" onClick={() => setOneTime(null)}>Done</Button>
            </div>
          </div>
        )}
      </MyDialog>
    </div>
  );
};

export default Staff;
