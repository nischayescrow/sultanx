import { ROLE_LABEL } from "../lib/access/role-labels";
import { useMemo } from "react";
import { Link } from "react-router-dom";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Paper from "@mui/material/Paper";
import PassDraftBar from "../features/battle-pass/components/PassDraftBar";
import { changedPassIds, monthLabel, passStatus, seasonOf } from "../features/battle-pass/battle-pass.logic";
import type { PassStatus } from "../features/battle-pass/battle-pass.type";
import { useBattlePassData } from "../features/battle-pass/useBattlePassData";
import RingLoader from "../components/common/loader/RingLoader";
import AuditLogButton from "../features/audit/components/AuditLogButton";

const STATUS_COLOR: Record<PassStatus, "default" | "info" | "success" | "warning"> = {
  draft: "default",
  scheduled: "info",
  live: "success",
  grace: "warning",
  ended: "default",
};

const APPROVERS: [string, string][] = [
  ["Which item goes at which tier", ROLE_LABEL.lead],
  ["Item art", ROLE_LABEL.art],
  ["Review before scheduling", ROLE_LABEL.design],
  ["Prices and changes to a live pass", ROLE_LABEL.lead],
];

/**
 * ADM-40a Battle Passes (DriftGame `battle_passes` key): one pass per calendar
 * month, with status, Season and Premium price. A pass added or changed here
 * is a draft until it is approved (Rules #24) and made live.
 */
const BattlePasses = () => {
  const { loaded, detail, active, draft, working, seasons, canEdit, canApprove, serverNow, reload } =
    useBattlePassData();
  const liveIds = useMemo(() => new Set(active?.passes.map((p) => p.id) ?? []), [active]);
  // Passes the saved draft adds or changes, while that draft still needs approval and has none.
  const waiting = useMemo(
    () =>
      draft && !!draft.row.approvalRequired && !draft.row.approvedAt
        ? new Set(changedPassIds(draft.payload, active))
        : new Set<string>(),
    [draft, active],
  );

  if (!loaded || !working || !detail) return <RingLoader />;

  const now = serverNow();
  const rows = [...working.passes].sort((a, b) => a.month.localeCompare(b.month));

  return (
    <div className="flex-1 flex flex-col p-6 gap-4">
      <div
        className="p-4 rounded-sm flex flex-wrap justify-between gap-3"
        style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)" }}
      >
        <div>
          <p className="text-sm text-slate-500">Live ops · Battle Pass</p>
          <p className="text-xl font-bold">Battle Passes</p>
          <p className="text-sm text-slate-600">
            One pass per calendar month, two per ranked season. Name, theme, dates, tier items and prices are
            live-ops config.
          </p>
        </div>
        <div className="flex gap-2 items-start">
          <AuditLogButton />
          <Button component={Link} to="/battle-passes/edit?new=1" variant="contained" disabled={!canEdit}>
            New pass
          </Button>
        </div>
      </div>

      {draft && <PassDraftBar draft={draft.row} canEdit={canEdit} canApprove={canApprove} baseVersion={detail?.active.version} onDone={() => void reload()} />}

      <Paper className="p-4 overflow-x-auto">
        <table className="w-full text-sm" aria-label="Battle Passes">
          <thead>
            <tr className="text-left text-slate-500">
              <th className="py-1 pr-4">Pass</th>
              <th className="py-1 pr-4">Name</th>
              <th className="py-1 pr-4">Season</th>
              <th className="py-1 pr-4">Month</th>
              <th className="py-1 pr-4">Theme</th>
              <th className="py-1 pr-4">Status</th>
              <th className="py-1 pr-4">Premium</th>
              <th className="py-1" />
            </tr>
          </thead>
          <tbody>
            {rows.map((pass) => {
              const status = passStatus(pass, liveIds, working.grace_days, now);
              const season = seasonOf(pass.month, seasons);
              return (
                <tr key={pass.id} className="border-t border-slate-100 align-middle">
                  <td className="py-2 pr-4 font-semibold whitespace-nowrap">
                    {pass.id}
                    {pass.test_rewards && <Chip size="small" label="Test rewards" sx={{ ml: 1 }} />}
                  </td>
                  <td className="py-2 pr-4">{pass.name.en}</td>
                  <td className="py-2 pr-4">{season?.label ?? "—"}</td>
                  <td className="py-2 pr-4 whitespace-nowrap">{monthLabel(pass.month)}</td>
                  <td className="py-2 pr-4">{pass.theme}</td>
                  <td className="py-2 pr-4">
                    <Chip size="small" label={status.label} color={STATUS_COLOR[status.status]} />
                    {waiting.has(pass.id) && (
                      <Chip size="small" color="warning" variant="outlined" label="Waiting for approval" sx={{ ml: 1 }} />
                    )}
                  </td>
                  <td className="py-2 pr-4 whitespace-nowrap">{pass.prices.premium_rg.toLocaleString("en-US")} RG</td>
                  <td className="py-2 text-right">
                    <Button size="small" component={Link} to={`/battle-passes/edit?id=${encodeURIComponent(pass.id)}`}>
                      Edit
                    </Button>
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && (
              <tr>
                <td colSpan={8} className="py-3 text-slate-500">
                  No passes yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Paper>

      <div className="flex flex-wrap gap-4">
        <Paper className="p-4 flex-1 min-w-80 flex flex-col gap-2">
          <p className="font-semibold">Status flow</p>
          <div className="flex flex-wrap items-center gap-2">
            <Chip size="small" label="Draft" />
            <span className="text-slate-500">→</span>
            <Chip size="small" color="info" label="Scheduled" />
            <span className="text-slate-500">→</span>
            <Chip size="small" color="success" label="Live" />
            <span className="text-slate-500">→</span>
            <Chip size="small" color="warning" label={`Grace · ${working.grace_days} days`} />
            <span className="text-slate-500">→</span>
            <Chip size="small" label="Ended" />
          </div>
          <p className="text-sm text-slate-600">
            Starts on the 1st at 00:00 server clock and ends at month end. The grace week overlaps the next pass's
            first week: BPXP frozen, purchases only.
          </p>
        </Paper>
        <Paper className="p-4 flex-1 min-w-80 flex flex-col gap-1">
          <p className="font-semibold">Who approves</p>
          {APPROVERS.map(([what, who]) => (
            <div key={what} className="flex justify-between gap-4 text-sm">
              <span className="text-slate-600">{what}</span>
              <b>{who}</b>
            </div>
          ))}
        </Paper>
      </div>
    </div>
  );
};

export default BattlePasses;
