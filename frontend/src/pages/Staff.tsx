import { useEffect, useState } from "react";
import { useSelector } from "react-redux";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import MenuItem from "@mui/material/MenuItem";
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
  type NewStaff,
  type StaffRow,
} from "../features/staff/staff.service";

const ROLES = Object.values(StaffRole);

/** "What each role can do" (Admin canvas ADM-47; Prosperity is Live Ops, Ashish 2026-10-22). */
const ROLE_INFO: [number, string][] = [
  [StaffRole.ADMIN, "Everything, incl. staff, season calendar, kill switch and audit export"],
  [StaffRole.LIVE_OPS, "Modes, popups, maintenance, versions, Prosperity Index, events, drops, deals, auctions, Battle Passes, campaigns"],
  [StaffRole.DESIGN, "Economy values, rank rules, Daily Reward; proposes scoring changes"],
  [StaffRole.MARKETING, "Creates campaigns and templates; reads live ops"],
  [StaffRole.VIEWER, "Read-only"],
  [StaffRole.LEAD, "Approves campaigns, deals, rollouts and ranked activation; reads the audit log"],
  [StaffRole.SUPPORT, "Reports, appeals, tickets; grants Rename Cards; no RC or RG changes"],
  [StaffRole.QA, "Gives RC, RG and items to test accounts only; cannot set the Test account flag (Admin only)"],
];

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

  const run = async (action: () => Promise<{ data: { message: string } }>) => {
    setBusy(true);
    try {
      toast.success((await action()).data.message);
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
        <Button variant="contained" onClick={() => setAdding({ ...EMPTY })}>
          Add staff
        </Button>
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
          <p className="text-sm">Loading…</p>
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
                    <td className="py-2">
                      <TextField select size="small" value={row.role} sx={{ width: 150 }}
                        disabled={busy || self} helperText="One role per person"
                        onChange={(event) =>
                          void run(() => setStaffRole(row.id, Number(event.target.value)))}>
                        {ROLES.map((role) => (
                          <MenuItem key={role} value={role}>{STAFF_ROLE_LABELS[role]}</MenuItem>
                        ))}
                      </TextField>
                    </td>
                    <td className="py-2">{formatPushDate(row.lastSignIn)}</td>
                    <td className="py-2">
                      <Chip size="small" color={row.active ? "success" : "default"}
                        label={row.active ? "Active" : "Deactivated"} />
                      {row.passwordReset && (
                        <Chip size="small" variant="outlined" sx={{ ml: 1 }} label="New password due" />
                      )}
                    </td>
                    <td className="py-2 whitespace-nowrap">
                      {!self && (
                        <>
                          <Button size="small" disabled={busy || !row.username}
                            onClick={() => void reset(row)}>
                            Reset password
                          </Button>
                          <Button size="small" disabled={busy}
                            onClick={() => void run(() => setStaffActive(row.id, !row.active))}>
                            {row.active ? "Deactivate" : "Activate"}
                          </Button>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        <p className="text-sm text-slate-500 mt-3">
          Reset gives a one-time password the person changes at next sign-in. Sign-in is
          username and password only. Staff accounts are hidden from player lists.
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
      </Paper>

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
