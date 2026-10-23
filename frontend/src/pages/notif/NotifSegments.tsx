import {
  Badge,
  LoadState,
  NotifPage,
  PageHeader,
  Table,
  Tbd,
} from "../../features/notif/components/NotifUi";
import { useLoad } from "../../features/notif/notifHooks";
import { fetchSegments } from "../../features/notif/services/notif.service";

/** ADM-27 Segments: read-only segment logic from the GDD, resolved in DriftGame (no Firebase Audiences). */
const NotifSegments = () => {
  const segs = useLoad(fetchSegments);
  return (
    <NotifPage>
      <PageHeader crumb="Notifications · Segments" title="Segments" sub="Read-only segment logic from the GDD." />
      <LoadState of={segs} what="segments" />
      <Table head={["ID", "Segment", "Logic", "Source", "Refresh", "Players"]}>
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
          </tr>
        ))}
      </Table>
      <p className="text-sm text-slate-500">
        &quot;Not yet&quot; segments need data the game does not store yet (hover for what is missing); campaigns cannot target them.
      </p>
    </NotifPage>
  );
};

export default NotifSegments;
