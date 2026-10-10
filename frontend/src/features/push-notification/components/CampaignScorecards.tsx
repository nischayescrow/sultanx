import { useEffect, useState } from "react";
import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";
import toast from "react-hot-toast";
import { fetchMeasuredCampaigns, fetchScorecard } from "../services/push-notification.service";
import { apiError, statusLabel, type PushCampaign } from "../push-notification.type";

type Scorecard = {
  id: string;
  titleEn: string;
  ntId: string | null;
  status: number;
  audienceLabel: string;
  targeted: number;
  accepted: number;
  failed: number;
  skipped: Record<string, number>;
  usedFallbackZone: boolean;
  opened: number | null;
  deepLinkLanded: number | null;
  conversion: number | null;
  holdoutUplift: number | null;
};

const empty = (value: number | null) => (value == null ? "—" : String(value));

const CampaignScorecards = () => {
  const [campaigns, setCampaigns] = useState<PushCampaign[]>([]);
  const [selected, setSelected] = useState("");
  const [card, setCard] = useState<Scorecard | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    fetchMeasuredCampaigns()
      .then((res) => {
        const rows = res.data.data ?? [];
        setCampaigns(rows);
        if (rows[0]) setSelected(rows[0].id);
      })
      .catch((error) => {
        if (error?.response?.status !== 401) toast.error(apiError(error));
      })
      .finally(() => setLoaded(true));
  }, []);

  useEffect(() => {
    if (!selected) return;
    fetchScorecard(selected)
      .then((res) => setCard(res.data.data))
      .catch((error) => {
        if (error?.response?.status !== 401) toast.error(apiError(error));
      });
  }, [selected]);

  return (
    <div className="flex flex-col gap-4 max-w-3xl">
      <p className="text-sm text-slate-600">
        Counts come from Firebase handoff and the send log. Test sends are
        excluded. Opens, deep-link landings, conversion, and holdout uplift
        stay empty until the game reports them.
      </p>
      {loaded && campaigns.length === 0 && (
        <p className="text-sm text-slate-500">No measured campaigns yet.</p>
      )}
      {campaigns.length > 0 && (
      <TextField
        select
        label="Campaign"
        value={selected}
        onChange={(event) => setSelected(event.target.value)}
        sx={{ maxWidth: 480 }}
      >
        {campaigns.map((campaign) => (
          <MenuItem key={campaign.id} value={campaign.id}>
            {campaign.titleEn} · {statusLabel(campaign.status)}
          </MenuItem>
        ))}
      </TextField>
      )}
      {card && (
        <div className="flex flex-col gap-3">
          <p className="font-semibold">
            {card.ntId ? `${card.ntId} · ` : ""}
            {card.audienceLabel}
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Metric label="Targeted" value={String(card.targeted)} />
            <Metric label="Firebase accepted" value={String(card.accepted)} />
            <Metric label="Failed" value={String(card.failed)} />
            <Metric label="Opened" value={empty(card.opened)} />
            <Metric label="Deep link landed" value={empty(card.deepLinkLanded)} />
            <Metric label="Conversion" value={empty(card.conversion)} />
            <Metric label="Holdout uplift" value={empty(card.holdoutUplift)} />
          </div>
          <div>
            <p className="text-sm font-semibold mb-1">Skipped</p>
            <ul className="text-sm text-slate-700">
              {Object.entries(card.skipped).map(([reason, count]) => (
                <li key={reason}>
                  {reason}: {count}
                </li>
              ))}
            </ul>
          </div>
          {card.usedFallbackZone && (
            <p className="text-sm text-slate-600">
              Quiet hours used the fallback timezone. Players do not have a timezone stored.
            </p>
          )}
        </div>
      )}
    </div>
  );
};

const Metric = ({ label, value }: { label: string; value: string }) => (
  <div className="rounded-md border border-slate-200 px-3 py-2">
    <p className="text-xs uppercase text-slate-500">{label}</p>
    <p className="text-xl font-bold">{value}</p>
  </div>
);

export default CampaignScorecards;
