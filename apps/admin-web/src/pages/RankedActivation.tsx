import { ROLE_LABEL } from "../lib/access/role-labels";
import { useEffect, useState } from "react";
import { useSelector } from "react-redux";
import { Link } from "react-router-dom";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Paper from "@mui/material/Paper";
import TextField from "@mui/material/TextField";
import toast from "react-hot-toast";
import type { RootState } from "../store/store";
import MyDialog from "../components/ui/MyDialog";
import { StaffRole, canAccess } from "../lib/access/permissions";
import { apiError, formatPushDate } from "../features/push-notification/push-notification.type";
import {
  activateRanked,
  fetchRankedActivation,
  type RankedModeView,
  type RankedOverview,
} from "../features/game-config/ranked-activation";

/** Board copy for ADM-04 (Admin canvas config master, `ranked` view) + BF34b NEW-2. */
const COPY = {
  crumb: "Live config · Ranked activation",
  title: "Ranked activation",
  intro:
    `Royal Chase and Dune Hill Climb Mini pay RXP only after activation. ${ROLE_LABEL.lead} approves; the switch applies live through Lobby Config, with no app update.`,
  counting:
    "Both modes are post-launch. Counting starts the day a mode goes live. Before activation, RC, LXP and missions apply normally; only RXP is withheld.",
  rule: "4 weeks live or 50,000 matches, whichever comes first, and both rates under their limits.",
  approves: ROLE_LABEL.lead,
  /** Maulik §103 #3: the modes are not in the game's MATCH_MODES yet, so no match is counted. */
  noMatches: "No matches yet",
  /** Ashish 2026-11-30 #1 definitions (GMS #23–#25), as the ADM-04 board lists them. */
  measured: [
    ["Match-length variation", "Standard deviation ÷ mean of completed match times for the mode, over the measuring window."],
    ["Exploit reports", "Matches with a Cheating report or an anti-cheat hold (each match counted once) ÷ all matches in the mode."],
    ["Alert", `When the bar is met: an admin notice + one email per mode to ${ROLE_LABEL.lead}.`],
    ["Approval record", "Approver, time and metric snapshot, here and in the audit log (ADM-39)."],
  ],
} as const;

/** "6 weeks · 41,200 matches · exploit 0.4% · variation 12%" from the approval snapshot. */
const snapshotText = (s: Partial<RankedModeView["bar"]> | null | undefined) => {
  if (!s) return "—";
  const parts = [
    s.weeks_live != null ? `${s.weeks_live} weeks live` : null,
    s.matches != null ? `${s.matches.toLocaleString("en-US")} matches` : null,
    s.exploit_pct != null ? `exploit ${s.exploit_pct}%` : null,
    s.variation_pct != null ? `variation ${s.variation_pct}%` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : "—";
};

const n = (v: number | null | undefined, unit = "") =>
  v == null ? "—" : `${v.toLocaleString("en-US")}${unit}`;

const Check = ({ ok }: { ok: boolean }) => (
  <Chip size="small" variant="outlined" color={ok ? "success" : "default"} label={ok ? "Met" : "Not yet"} />
);

const ModeCard = ({
  mode,
  bar,
  canActivate,
  onActivate,
}: {
  mode: RankedModeView;
  bar: RankedOverview["bar"];
  canActivate: boolean;
  onActivate: (mode: RankedModeView) => void;
}) => {
  // BF68 item 8: the audit log is Admin and Lead only; no link to it for other roles.
  const showAudit = canAccess(useSelector((state: RootState) => state.user.data?.role), "audit");
  const b = mode.bar;
  const rows: [string, string, string, boolean][] = [
    // One either/or bar in the game (`checks.live_or_volume`), so one row: two rows sharing
    // one chip showed "Met" next to a weeks figure that was short of 4.
    [
      "Weeks live or matches",
      `${b.go_live_at ? `${n(b.weeks_live)} weeks (${n(b.days_live)} days)` : "Not live"} · ${
        b.matches > 0 ? `${n(b.matches)} matches` : COPY.noMatches
      }`,
      `${bar.weeks_live} weeks or ${n(bar.matches)} matches`,
      b.checks.live_or_volume,
    ],
    [
      "Exploit reports",
      b.exploit_pct == null ? "—" : `${b.exploit_pct}% (${n(b.exploit_matches)} matches)`,
      `Under ${bar.exploit_pct_below}% of matches`,
      b.checks.exploit,
    ],
    [
      "Match-length variation",
      b.variation_pct == null ? "—" : `${b.variation_pct}%`,
      `Under ${bar.variation_pct_below}%`,
      b.checks.variation,
    ],
  ];
  return (
    <Paper variant="outlined" sx={{ p: 2 }} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-semibold text-lg">{mode.name}</p>
        <Chip size="small" label="Post-launch" />
        {mode.ranked_enabled ? (
          <Chip size="small" color="success" label="Ranked" />
        ) : (
          <Chip size="small" variant="outlined" label={mode.live ? "Live · RXP withheld" : "Not live"} />
        )}
      </div>
      <div>
        <p className="text-sm font-semibold">Data bar</p>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-slate-500">
              <th className="py-1 pr-3 font-normal" />
              <th className="py-1 pr-3 font-normal">Now</th>
              <th className="py-1 pr-3 font-normal">Needed</th>
              <th className="py-1 font-normal" />
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, now, needed, ok]) => (
              <tr key={label} className="border-t border-slate-100">
                <td className="py-2 pr-3">{label}</td>
                <td className="py-2 pr-3 font-medium">{now}</td>
                <td className="py-2 pr-3 text-slate-600">{needed}</td>
                <td className="py-2"><Check ok={ok} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-xs text-slate-500 mt-1">
          {COPY.rule} Measured {formatPushDate(b.measured_at)}.
        </p>
      </div>
      {mode.alert && !mode.ranked_enabled && (
        <Alert severity="info">Bar met: the {ROLE_LABEL.lead} was alerted {formatPushDate(mode.alert.sent_at)}.</Alert>
      )}
      {mode.last_approval && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm rounded border border-slate-200 p-3">
          <dt className="text-slate-500">Approved by</dt>
          <dd>
            {mode.last_approval.approved_by_name ?? "—"}
            {mode.last_approval.approver_role ? ` · ${mode.last_approval.approver_role}` : ""}
          </dd>
          <dt className="text-slate-500">When</dt>
          <dd>{formatPushDate(mode.last_approval.approved_at)}</dd>
          <dt className="text-slate-500">Metric snapshot</dt>
          <dd>{snapshotText(mode.last_approval.snapshot)}</dd>
          <dt className="text-slate-500">Reason</dt>
          <dd>{mode.last_approval.reason ?? "—"}</dd>
          <dt className="text-slate-500">Lobby Config</dt>
          <dd>{mode.last_approval.lobby_version != null ? `v${mode.last_approval.lobby_version}` : "—"}</dd>
          {showAudit && (
            <>
              <dt className="text-slate-500">Audit log</dt>
              <dd>
                <Link to={`/audit?target=${encodeURIComponent(`ranked_activation:${mode.mode}`)}`} className="underline">
                  Open in ADM-39
                </Link>
              </dd>
            </>
          )}
        </dl>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm">
          <span className="text-slate-500">Approves</span> {COPY.approves}
        </p>
        <Button
          variant="contained"
          disabled={!canActivate || mode.ranked_enabled || !b.met}
          onClick={() => onActivate(mode)}
        >
          Activate ranked
        </Button>
      </div>
    </Paper>
  );
};

/**
 * ADM-04 Ranked activation (BF34b NEW-2, GMS #23–#25): the data bar per
 * post-launch mode and the approval. Read: Live Ops, Design, Lead; activate:
 * Lead (Bilkesh) only (BF61, Lobby Config #11). The game refuses until the bar is met, records
 * the approval (approver, time, reason, metric snapshot) and audits it.
 */
const RankedActivation = () => {
  const role = useSelector((state: RootState) => state.user.data?.role);
  // BF61 (Lobby Config #11): ranked activation is a LEAD approval (ADMIN no longer).
  const canActivate = role === StaffRole.LEAD;
  const [data, setData] = useState<RankedOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<RankedModeView | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      setData((await fetchRankedActivation()).data.data);
      setError(null);
    } catch (err) {
      setError(apiError(err));
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const activate = async () => {
    if (!confirm) return;
    setBusy(true);
    try {
      await activateRanked(confirm.mode, reason.trim());
      toast.success(`${confirm.name} is now ranked`);
      setConfirm(null);
      setReason("");
      await load();
    } catch (err) {
      toast.error(apiError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col gap-4 p-6">
      <div>
        <p className="text-sm text-slate-500">{COPY.crumb}</p>
        <p className="text-xl font-bold">{COPY.title}</p>
        <p className="text-sm text-slate-600">{COPY.intro}</p>
        <p className="text-sm text-slate-600">{COPY.counting}</p>
      </div>
      {error && <Alert severity="error">{error}</Alert>}
      {data && (
        <div className="grid gap-4 md:grid-cols-2">
          {data.modes.map((mode) => (
            <ModeCard key={mode.mode} mode={mode} bar={data.bar} canActivate={canActivate}
              onActivate={(m) => { setConfirm(m); setReason(""); }} />
          ))}
        </div>
      )}
      <Paper variant="outlined" sx={{ p: 2 }}>
        <p className="text-sm font-semibold">How the bar is measured</p>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm mt-1">
          {COPY.measured.map(([label, text]) => (
            <div key={label} className="contents">
              <dt className="text-slate-500">{label}</dt>
              <dd className="text-slate-700">{text}</dd>
            </div>
          ))}
        </dl>
      </Paper>

      <MyDialog open={!!confirm} onClose={() => setConfirm(null)}
        headerText={confirm ? `Activate ranked · ${confirm.name}` : "Activate ranked"}>
        {confirm && (
          <div className="w-[min(520px,92vw)] p-6 flex flex-col gap-3">
            <p className="text-sm">
              {confirm.name} starts paying RXP. The switch goes live through Lobby Config; the
              approval record keeps who, when, the reason and the numbers above.
            </p>
            <TextField label="Reason (approval record)" required multiline minRows={2} value={reason}
              slotProps={{ htmlInput: { maxLength: 500 } }} onChange={(e) => setReason(e.target.value)} />
            <div className="flex justify-end gap-2">
              <Button onClick={() => setConfirm(null)} disabled={busy}>Cancel</Button>
              <Button variant="contained" disabled={busy || !reason.trim()} onClick={() => void activate()}>
                Activate ranked
              </Button>
            </div>
          </div>
        )}
      </MyDialog>
    </div>
  );
};

export default RankedActivation;
