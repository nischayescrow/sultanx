import { useEffect, useState } from "react";
import CircularProgress from "@mui/material/CircularProgress";
import toast from "react-hot-toast";
import { fetchSegments, previewSegment } from "../services/push-notification.service";
import { apiError } from "../push-notification.type";

type Segment = {
  id: string;
  name: string;
  rule: string;
  source: string;
  refresh: string;
  example: string;
  available: boolean;
};

type Preview = Segment & {
  count: number | null;
  players: {
    id: string;
    playerId: string;
    firstName: string | null;
    lastName: string | null;
  }[];
  note: string | null;
};

const SegmentManager = () => {
  const [segments, setSegments] = useState<Segment[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetchSegments()
      .then((res) => setSegments(res.data.data ?? []))
      .catch((error) => {
        if (error?.response?.status !== 401) toast.error(apiError(error));
      });
  }, []);

  const open = async (segment: Segment) => {
    setOpenId(segment.id);
    setPreview(null);
    setLoading(true);
    try {
      const res = await previewSegment(segment.id);
      setPreview(res.data.data);
    } catch (error: any) {
      if (error?.response?.status !== 401) toast.error(apiError(error));
      setOpenId(null);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-slate-600">
        Segment rules are read-only. A count is shown only when it can be
        computed from the player record. Other rules stay listed with their
        definition.
      </p>
      {segments.map((segment) => (
        <div key={segment.id} className="rounded-md border border-slate-200">
          <button
            type="button"
            className="w-full text-left px-4 py-3 flex flex-wrap items-center gap-2"
            onClick={() => (openId === segment.id ? setOpenId(null) : open(segment))}
          >
            <span className="font-semibold">{segment.id}</span>
            <span>{segment.name}</span>
            <span className="text-xs text-slate-500 sm:ml-auto">
              {segment.available ? "Count on open" : "Count unavailable"}
            </span>
          </button>
          {openId === segment.id && (
            <div className="px-4 pb-4 text-sm flex flex-col gap-2 border-t border-slate-100 pt-3">
              <p>{segment.rule}</p>
              <p className="text-slate-500">
                {segment.source} · {segment.refresh} · {segment.example}
              </p>
              {loading && <CircularProgress size={18} />}
              {preview && preview.id === segment.id && (
                <>
                  <p className="font-semibold">
                    {preview.count == null
                      ? "Count unavailable"
                      : `${preview.count} players`}
                  </p>
                  {preview.note && <p className="text-slate-600">{preview.note}</p>}
                  {preview.players.length > 0 && (
                    <ul className="flex flex-col gap-1">
                      {preview.players.map((player) => (
                        <li key={player.id}>
                          {`${player.firstName ?? ""} ${player.lastName ?? ""}`.trim() ||
                            player.playerId}{" "}
                          <span className="text-slate-500">{player.playerId}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
};

export default SegmentManager;
