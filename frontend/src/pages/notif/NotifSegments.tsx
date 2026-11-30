import { useState } from "react";
import Button from "@mui/material/Button";
import {
  Badge,
  LoadState,
  NotifPage,
  PageHeader,
  Panel,
  Table,
  Tbd,
} from "../../features/notif/components/NotifUi";
import { attempt, useLoad } from "../../features/notif/notifHooks";
import { fetchSegmentPreview, fetchSegments } from "../../features/notif/services/notif.service";
import type { SegmentPreview } from "../../features/notif/notif.type";

const COPY = {
  preview: "Preview",
  sampleNote: "Up to 20 sample players. Ids are pseudonymised (a one-way hash).",
};

/** ADM-27 Segments: read-only segment logic from the GDD, resolved in DriftGame (no Firebase Audiences). */
const NotifSegments = () => {
  const segs = useLoad(fetchSegments);
  const [busy, setBusy] = useState<string | null>(null);
  const [shown, setShown] = useState<SegmentPreview | null>(null);

  const open = async (id: string) => {
    setBusy(id);
    await attempt(async () => setShown((await fetchSegmentPreview(id)).data.data));
    setBusy(null);
  };

  return (
    <NotifPage>
      <PageHeader crumb="Notifications · Segments" title="Segments" sub="Read-only segment logic from the GDD." />
      <LoadState of={segs} what="segments" />
      <Table head={["ID", "Segment", "Logic", "Source", "Refresh", "Players", ""]}>
        {(segs.data ?? []).map((s) => (
          <tr key={s.id}>
            <td className="font-bold whitespace-nowrap">{s.id}</td>
            <td>{s.name}</td>
            <td className="text-slate-600">{s.logic}</td>
            <td>{s.source}</td>
            <td>{s.refresh}</td>
            <td className="text-right">
              {s.available ? (s.players ?? 0).toLocaleString() : <span title={s.missing ?? ""}><Tbd>[N]</Tbd> <Badge>Not yet</Badge></span>}
            </td>
            <td className="text-right">
              <Button size="small" variant="outlined" disabled={!s.available || busy === s.id} onClick={() => void open(s.id)}>{COPY.preview}</Button>
            </td>
          </tr>
        ))}
      </Table>
      {shown && (
        <Panel label={`Preview · ${shown.id} ${shown.name}`} right={<Button size="small" onClick={() => setShown(null)}>Close</Button>}>
          <p>
            Players in segment: <b>{shown.count == null ? "—" : shown.count.toLocaleString()}</b>
          </p>
          <div className="flex flex-wrap gap-2">
            {shown.sample.length === 0 && <span className="text-slate-500">No sample available.</span>}
            {shown.sample.map((id) => (
              <span key={id} className="rounded-sm border border-slate-300 px-2 py-0.5 font-mono text-xs">{id}</span>
            ))}
          </div>
          <p className="text-sm text-slate-500">{COPY.sampleNote}</p>
        </Panel>
      )}
      <p className="text-sm text-slate-500">
        &quot;Not yet&quot; segments need data the game does not store yet (hover for what is missing); campaigns cannot target them.
      </p>
    </NotifPage>
  );
};

export default NotifSegments;
