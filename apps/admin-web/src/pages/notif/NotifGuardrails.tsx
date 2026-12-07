import { useState, type ReactNode } from "react";
import Button from "@mui/material/Button";
import ConfigKeyEditor from "../../features/game-config/components/ConfigKeyEditor";
import { canPush } from "../../features/push-notification/push-access";
import {
  CalendarWindowsForm,
  NotifGuardrailsForm,
  type CalendarWindowsConfig,
  type NotifGuardrailsConfig,
} from "../../features/notif/components/GuardrailForms";
import {
  LoadState,
  NotifPage,
  PageHeader,
  Table,
  Tbd,
} from "../../features/notif/components/NotifUi";
import { useLoad, useRole } from "../../features/notif/notifHooks";
import { fetchGuardrails } from "../../features/notif/services/notif.service";
import { toRiyadhInput } from "../../features/game-config/datetime";

/** View-only GDD rules (Notifications › Guardrails; reply #26): [value, scope]. */
const GDD_RULES = {
  fatigue: ["SG-16: suppress all P1 / P2 for 14 days", "Per player · recovers on any organic session + open"],
  optOut: ["Economy · Progression · LiveOps · Social · Monetization · System", "Player toggles in Settings · System messages always reach the Inbox"],
  lapsed: ["3 consecutive unopened win-backs → stop all push", "Per player · Inbox only on return"],
  urgency: ["Countdown / urgency copy only for real expiring states", "Global · the review linter blocks it on non-expiring content"],
} as const;

type Editing = "notif_guardrails" | "calendar_windows" | null;

/**
 * ADM-29 Guardrails: caps, quiet hours, priority, dedupe and the Ramadan window. Caps and quiet hours
 * (`notif_guardrails`) and the Ramadan dates (`calendar_windows`) edit through the game config API;
 * the Ramadan send window, dedupe, priority slot and uninstall guard are fixed GDD rules.
 */
const NotifGuardrails = () => {
  const role = useRole();
  const canEdit = canPush(role, "guardrailWrite");
  const g = useLoad(fetchGuardrails);
  const [editing, setEditing] = useState<Editing>(null);

  const d = g.data;
  const gr = d?.guardrails;
  const ram = d?.calendar_windows.ramadan;
  const fixed = d?.fixed_rules;
  const v = (x: ReactNode | undefined) => x ?? <Tbd>[VALUE]</Tbd>;
  const rows: [string, ReactNode, string, Editing][] = [
    ["Daily push cap", v(gr && `${gr.daily_cap} per player`), "GDD maximum 2 · lower only · transactional exempt", "notif_guardrails"],
    ["Weekly push cap", v(gr && `${gr.weekly_cap} per player`), "GDD maximum 6 · lower only", "notif_guardrails"],
    ["Fatigued cap", v(gr && `${gr.weekly_cap_fatigued} per week`), "GDD maximum 4 · SG-16", "notif_guardrails"],
    ["Overlap cap", v(gr && `${gr.weekly_cap_overlap} per week`), "GDD maximum 8 · only when drop week and season end overlap", "notif_guardrails"],
    ["Quiet hours", v(gr && `${gr.quiet_hours.start} – ${gr.quiet_hours.end} local`), "All players · GDD 23:00–09:00", "notif_guardrails"],
    ["Opt-out window", v(gr && `${gr.opt_out_window_h ?? 24} h after a push`), "Opt-outs counted against a campaign on the live monitor · default 24 h", "notif_guardrails"],
    ["Ramadan window", v(fixed && `${fixed.ramadan_window.start} – ${fixed.ramadan_window.end} local`), "SG-14 fasting geos, Ramadan dates", null],
    ["Ramadan dates", d ? (ram ? `${toRiyadhInput(ram.from).slice(0, 10)} → ${toRiyadhInput(ram.to).slice(0, 10)} (Riyadh)${ram.geos.length ? ` · ${ram.geos.join(", ")}` : " · all geos"}` : "Not set") : v(undefined), "Remote config (shared live-ops calendar)", "calendar_windows"],
    ["Dedupe", v(fixed && `${fixed.dedupe_hours.daily} h daily · ${fixed.dedupe_hours.other} h others`), "Same NT to the same player", null],
    ["Priority", v(fixed && `One winner per ${fixed.priority_slot_hours}-hour slot`), fixed?.priority ?? "", null],
    ["Error spike", v(gr && `Over ${gr.error_spike_fail_pct ?? 5}% failed in ${gr.error_spike_window_min ?? 15} min → auto-pause`), `Counted once ${(gr?.error_spike_min_sends ?? 500).toLocaleString()} sends went out in the window · Resume is manual`, "notif_guardrails"],
    ["Uninstall guard", "Over 0.1% within 24 h → auto-pause", "Per campaign (needs the analytics uninstall signal)", null],
    ["Fatigue auto-throttle", GDD_RULES.fatigue[0], GDD_RULES.fatigue[1], null],
    ["Category opt-out", GDD_RULES.optOut[0], GDD_RULES.optOut[1], null],
    ["Lapsed hard stop", GDD_RULES.lapsed[0], GDD_RULES.lapsed[1], null],
    ["No fake urgency", GDD_RULES.urgency[0], GDD_RULES.urgency[1], null],
    [
      "Kill switch",
      d ? (d.kill_switch.global_enabled ? "Sending is on" : "Sending stopped") : v(undefined),
      "Global and per-category flags, checked before every send batch · change it on the Kill switch page",
      null,
    ],
  ];

  return (
    <NotifPage>
      <PageHeader crumb="Notifications · Guardrails" title="Guardrails" sub="Caps, quiet hours, priority, dedupe and the Ramadan window." />
      <LoadState of={g} what="guardrails" />
      <Table head={["Guardrail", "Value", "Scope", ""]}>
        {rows.map(([k, val, scope, key]) => (
          <tr key={k}>
            <td className="font-bold">{k}</td>
            <td>{val}</td>
            <td className="text-slate-600">{scope}</td>
            <td className="text-right">
              {key ? (
                <Button size="small" variant="outlined" disabled={!canEdit} onClick={() => setEditing(editing === key ? null : key)}>Edit</Button>
              ) : (
                <span className="text-xs text-slate-400">GDD rule</span>
              )}
            </td>
          </tr>
        ))}
      </Table>
      {editing === "notif_guardrails" && (
        <ConfigKeyEditor<NotifGuardrailsConfig>
          configKey="notif_guardrails"
          title="Caps and quiet hours"
          intro="The GDD values are upper bounds: a cap can be tightened here, never raised above them. Applies at the next send batch."
          renderForm={(props) => <NotifGuardrailsForm {...props} />}
          onSaved={() => void g.reload()}
        />
      )}
      {editing === "calendar_windows" && (
        <ConfigKeyEditor<CalendarWindowsConfig>
          configKey="calendar_windows"
          title="Ramadan dates"
          intro="The one shared live-ops calendar: Notifications, A/B testing and Live Ops read it."
          renderForm={(props) => <CalendarWindowsForm {...props} />}
          onSaved={() => void g.reload()}
        />
      )}
    </NotifPage>
  );
};

export default NotifGuardrails;
