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
  Note,
  NotifPage,
  PageHeader,
  Table,
  Tbd,
} from "../../features/notif/components/NotifUi";
import { useLoad, useRole } from "../../features/notif/notifHooks";
import { fetchGuardrails } from "../../features/notif/services/notif.service";
import { toRiyadhInput } from "../../features/game-config/datetime";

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
    ["Daily push cap", v(gr && `${gr.daily_cap} per player`), "Transactional exempt", "notif_guardrails"],
    ["Weekly push cap", v(gr && `${gr.weekly_cap} per player`), "Standard", "notif_guardrails"],
    ["Fatigued cap", v(gr && `${gr.weekly_cap_fatigued} per week`), "SG-16", "notif_guardrails"],
    ["Overlap cap", v(gr && `${gr.weekly_cap_overlap} per week`), "Only when drop week and season end overlap", "notif_guardrails"],
    ["Quiet hours", v(gr && `${gr.quiet_hours.start} – ${gr.quiet_hours.end} local`), "All players", "notif_guardrails"],
    ["Ramadan window", v(fixed && `${fixed.ramadan_window.start} – ${fixed.ramadan_window.end} local`), "SG-14 fasting geos, Ramadan dates", null],
    ["Ramadan dates", d ? (ram ? `${toRiyadhInput(ram.from).slice(0, 10)} → ${toRiyadhInput(ram.to).slice(0, 10)} (Riyadh)${ram.geos.length ? ` · ${ram.geos.join(", ")}` : " · all geos"}` : "Not set") : v(undefined), "Remote config (shared live-ops calendar)", "calendar_windows"],
    ["Dedupe", v(fixed && `${fixed.dedupe_hours.daily} h daily · ${fixed.dedupe_hours.other} h others`), "Same NT to the same player", null],
    ["Priority", v(fixed && `One winner per ${fixed.priority_slot_hours}-hour slot`), fixed?.priority ?? "", null],
    ["Uninstall guard", "Over 0.1% within 24 h → auto-pause", "Per campaign (needs the analytics uninstall signal)", null],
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
      <Note warn>
        GDD conflict: the Campaign Builder says caps are hard-coded on the server; Guardrail Config says caps and quiet hours are tunable
        without a deploy. Built as tunable within the GDD values (never above them).
      </Note>
    </NotifPage>
  );
};

export default NotifGuardrails;
