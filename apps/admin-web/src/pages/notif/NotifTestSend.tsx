import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import Button from "@mui/material/Button";
import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";
import { Toggle } from "../../features/game-config/components/fields";
import { canPush } from "../../features/push-notification/push-access";
import { formatPushDate } from "../../features/push-notification/push-notification.type";
import {
  Badge,
  ConfirmDialog,
  LoadState,
  NotifPage,
  PageHeader,
  Panel,
  PhonePreview,
  Table,
} from "../../features/notif/components/NotifUi";
import { attempt, useLoad, useRole } from "../../features/notif/notifHooks";
import {
  addTestDevice,
  fetchCatalog,
  fetchTemplates,
  fetchTestDevices,
  fetchTestSendQuota,
  removeTestDevice,
  testSend,
} from "../../features/notif/services/notif.service";
import { fillVars, type NotifTemplate, type TestSendResult } from "../../features/notif/notif.type";

/** ADM-23b Test send: allow-listed test devices only, 20 per staff member per hour; no guardrails, no analytics. */
const NotifTestSend = () => {
  const [params] = useSearchParams();
  const role = useRole();
  const canTest = canPush(role, "test");
  const catalog = useLoad(fetchCatalog);
  const devices = useLoad(fetchTestDevices);
  const quota = useLoad(fetchTestSendQuota);
  const [nt, setNt] = useState(params.get("nt") ?? "");
  const [variant, setVariant] = useState(params.get("variant") ?? "A");
  const [fetched, setFetched] = useState<NotifTemplate[]>([]);
  const [vars, setVars] = useState<Record<string, string>>({});
  const [picked, setPicked] = useState<string[]>([]);
  const [player, setPlayer] = useState("");
  const [label, setLabel] = useState("");
  const [result, setResult] = useState<TestSendResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<{ id: string; label: string } | null>(null);
  // Only devices still on the list can be sent to (a removed one would get the game's 400).
  const live = picked.filter((id) => devices.data?.some((d) => d.id === id));

  const item = catalog.data?.find((i) => i.id === nt) ?? null;
  useEffect(() => {
    if (nt) void attempt(async () => setFetched((await fetchTemplates(nt)).data.data));
  }, [nt]);
  const templates = fetched.filter((t) => t.nt === nt);

  /** The approved English template for this variant, else the GDD copy. */
  const template = templates.find((t) => t.variant === variant && t.locale === "en" && t.status === "approved");
  const gdd = item?.variants.find((v) => v.variant === variant);
  const copy = template ? { title: template.title, body: template.body } : gdd ? { title: gdd.title, body: gdd.body } : null;
  const variantChoices = [...new Set([...(item?.variants.map((v) => v.variant) ?? []), ...templates.map((t) => t.variant)])].sort();

  const q = quota.data;
  const quotaText = q
    ? `${q.remaining} of ${q.limit} left this hour${q.resets_at ? ` · resets ${new Date(q.resets_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : ""}`
    : "— of 20 left this hour";

  /** The test-send request body; shown in the Payload panel until a send returns (SX-56). */
  const request = {
    ...(template ? { template_id: template.id } : { nt, variant }),
    variables: Object.fromEntries(Object.entries(vars).filter(([, v]) => v.trim())),
    device_ids: live,
  };

  const send = async () => {
    setBusy(true);
    await attempt(async () => {
      const res = await testSend(request);
      setResult(res.data.data);
    }, "Test sent");
    void quota.reload();
    setBusy(false);
  };

  const add = async () => {
    setBusy(true);
    const ok = await attempt(() => addTestDevice(player.trim(), label.trim()), "Test device added");
    setBusy(false);
    if (ok) {
      setPlayer("");
      setLabel("");
      void devices.reload();
    }
  };

  const remove = async () => {
    if (!removing) return;
    setBusy(true);
    const ok = await attempt(() => removeTestDevice(removing.id), "Removed");
    setBusy(false);
    if (ok) {
      setPicked((ids) => ids.filter((x) => x !== removing.id));
      setRemoving(null);
      void devices.reload();
    }
  };

  return (
    <NotifPage>
      <PageHeader
        crumb="Notifications · Templates"
        crumbTo="/push-notifications/templates"
        title={`Test send${nt ? ` · ${nt}` : ""}`}
        sub="Sends to allow-listed test devices only. 20 per staff member per hour."
      />
      <LoadState of={devices} what="test devices" />
      <LoadState of={catalog} what="the NT catalog" />
      <div className="flex flex-wrap items-start gap-5">
        <div className="flex-[2_1_560px] min-w-0 flex flex-col gap-4">
          <Panel label="Devices" right={<span className="text-sm text-slate-500">{quotaText}</span>}>
            <Table head={["Device", "Owner", "Send", ""]}>
              {(devices.data ?? []).map((d) => {
                const on = picked.includes(d.id);
                const dev = d.devices[0];
                return (
                  <tr key={d.id}>
                    <td className="font-bold">{d.label}</td>
                    <td>
                      {dev ? `${dev.platform} · ${dev.app_version ?? "?"} · seen ${formatPushDate(dev.last_seen_at)}` : <span className="text-red-700">No push token yet</span>}
                    </td>
                    <td>
                      <Toggle label={on ? "On" : "Off"} checked={on} disabled={!canTest}
                        onChange={(next) => setPicked(next ? [...picked, d.id] : picked.filter((x) => x !== d.id))} />
                    </td>
                    <td className="text-right">
                      <Button size="small" color="error" disabled={!canTest || busy}
                        onClick={() => setRemoving({ id: d.id, label: d.label })}>Remove</Button>
                    </td>
                  </tr>
                );
              })}
              {devices.data?.length === 0 && <tr><td colSpan={4} className="text-slate-500">No test devices yet.</td></tr>}
            </Table>
            <div className="flex flex-wrap items-center gap-2">
              <TextField size="small" label="Player ID" value={player} onChange={(e) => setPlayer(e.target.value)} sx={{ width: 180 }}
                slotProps={{ htmlInput: { maxLength: 12 } }} />
              <TextField size="small" label="Device label" value={label} onChange={(e) => setLabel(e.target.value)} sx={{ width: 240 }}
                slotProps={{ htmlInput: { maxLength: 64 } }} />
              <Button variant="outlined" disabled={!canTest || busy || !/^\d{6,12}$/.test(player.trim()) || !label.trim()} onClick={() => void add()}>
                Add test device
              </Button>
            </div>
          </Panel>
          <Panel label="Variables">
            <div className="flex flex-wrap gap-3">
              <TextField select size="small" label="Notification type" sx={{ minWidth: 300 }} value={nt}
                onChange={(e) => { setNt(e.target.value); setVariant("A"); setVars({}); }}>
                {(catalog.data ?? []).filter((i) => i.push).map((i) => <MenuItem key={i.id} value={i.id}>{i.id} · {i.name}</MenuItem>)}
              </TextField>
              <TextField select size="small" label="Variant" sx={{ width: 120 }} value={variantChoices.includes(variant) ? variant : ""}
                disabled={!variantChoices.length} onChange={(e) => setVariant(e.target.value)}>
                {variantChoices.map((v) => <MenuItem key={v} value={v}>{v}</MenuItem>)}
              </TextField>
              {template ? <Badge tone="ok">template v{template.version}</Badge> : copy ? <Badge>GDD copy</Badge> : nt ? <Badge tone="bad">No copy</Badge> : null}
            </div>
            <div className="flex flex-wrap gap-3">
              {(item?.variables ?? []).map((v) => (
                <TextField key={v} size="small" label={v} value={vars[v] ?? ""} onChange={(e) => setVars({ ...vars, [v]: e.target.value })}
                  slotProps={{ htmlInput: { maxLength: 120 } }} />
              ))}
            </div>
            <Button variant="contained" sx={{ alignSelf: "flex-start" }} disabled={!canTest || busy || !copy || live.length === 0 || (q != null && q.remaining < live.length)}
              onClick={() => void send()}>Send test</Button>
          </Panel>
        </div>
        <div className="flex-[1_1_400px] min-w-0 flex flex-col gap-4">
          <Panel label="Payload">
            <pre className="whitespace-pre-wrap [overflow-wrap:anywhere] max-w-full overflow-x-auto rounded-sm border border-slate-200 bg-slate-50 p-3 text-xs">
              {JSON.stringify(result ? result.payload : request, null, 2)}
            </pre>
            <p className="text-sm text-slate-500">
              {result
                ? "Payload of the last test send."
                : "Request to send (not sent yet): template_id, variables, device_ids. Returns the delivery result."}
            </p>
            {result && (
              <ul className="text-sm">
                {result.results.map((r) => (
                  <li key={r.device_id}>
                    {r.label}: <b>{r.outcome}</b>{r.reason ? ` (${r.reason})` : ""}
                  </li>
                ))}
                {!result.transport_live && <li className="text-amber-700">FCM is off on this server (stub transport): nothing reached a phone.</li>}
              </ul>
            )}
            <PhonePreview pushes={[{ title: copy ? fillVars(copy.title, vars) : "", body: copy ? fillVars(copy.body, vars) : "" }]} />
          </Panel>
        </div>
      </div>
      <ConfirmDialog open={!!removing} title={`Remove ${removing?.label ?? ""}`} confirmLabel="Remove" busy={busy}
        onClose={() => setRemoving(null)} onConfirm={() => void remove()}>
        The device leaves the test allow-list; add it again with its Player ID to use it.
      </ConfirmDialog>
    </NotifPage>
  );
};

export default NotifTestSend;
