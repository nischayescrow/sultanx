import { useEffect, useState } from "react";
import Alert from "@mui/material/Alert";
import Chip from "@mui/material/Chip";
import Paper from "@mui/material/Paper";
import toast from "react-hot-toast";
import {
  DesignChangeButton,
  DesignChangeList,
} from "../features/game-config/components/DesignChangePanel";
import { fetchGameConfigKey } from "../features/game-config/services/game-config.service";
import { apiError } from "../features/push-notification/push-notification.type";
import RingLoader from "../components/common/loader/RingLoader";

/** A band of the `scoring` key (tenths of km/h or of a degree; `hi` inclusive). */
type Band = { lo: number; hi: number | null; value: number };

type ScoringPayload = {
  speed_points: Band[];
  angle_mult_x2: Band[];
  break_below_slip_ddeg: number | null;
  break_below_speed_dkmh: number | null;
};

const tenths = (n: number) => (n / 10).toString();

/**
 * Board labels in whole units (display only; the stored values and the
 * scoring logic are untouched). Bands are stored in tenths with an inclusive
 * `hi` and the next `lo` = hi + 1, so 400–599 reads "40–59" and 1001–1200
 * reads "100–120".
 */
const bandLabel = (band: Band, bands: Band[], unit: string, openWord: "and above" | "Above") => {
  const lo = Math.floor(band.lo / 10);
  if (band.hi === null) {
    return openWord === "Above" ? `Above ${lo}${unit}` : `${lo}${unit} and above`;
  }
  if (band.lo === 0) return `Below ${Math.floor((band.hi + 1) / 10)}${unit}`;
  const hi = Math.floor(band.hi / 10);
  const isLast = band === bands[bands.length - 1];
  if (isLast && openWord === "Above") return `Above ${lo}${unit}`;
  return `${lo}–${hi}${unit}`;
};

/** Tags the board puts on the best-multiplier band ("peak") and on the last, over-rotated band. */
const angleTag = (band: Band, bands: Band[]) => {
  const best = Math.max(...bands.map((b) => b.value));
  if (band.value === best) return " · peak";
  if (band === bands[bands.length - 1] && band.value < best) return " · over-rotation";
  return "";
};

/** Board copy (ADM-45). */
const SCORING_COPY = {
  source: "Source: Drift Scoring System (Drift Logic PDF) · Game Modes Structure #10–12, #33, #35.",
} as const;

/**
 * ADM-45 Scoring constants: the drift formula every mode uses, read-only.
 * Scoring changes only through a GDD design change: Design proposes, Ashish
 * reviews, Admin publishes (through a game release).
 */
const ScoringConstants = () => {
  const [scoring, setScoring] = useState<{ version: number; payload: ScoringPayload } | null>(
    null,
  );
  const [sent, setSent] = useState(0);

  useEffect(() => {
    fetchGameConfigKey<ScoringPayload>("scoring")
      .then((res) => setScoring(res.data.data.active))
      .catch((error) => toast.error(apiError(error)));
  }, []);

  return (
    <div className="flex-1 flex flex-col gap-4 p-6">
      <div className="flex flex-wrap justify-between items-start gap-3">
        <div>
          <p className="text-sm text-slate-500">Design config · Scoring</p>
          <p className="text-xl font-bold">Scoring constants</p>
          <p className="text-sm text-slate-600">
            The drift formula every mode uses: points per second = speed points × angle
            multiplier. Read-only here.
          </p>
        </div>
        {/* BF34b NEW-6 (fix 21): goes to Ashish; nothing changes here. */}
        <DesignChangeButton sourcePage="ADM-45" defaultDoc="Drift Scoring System"
          onSent={() => setSent((n) => n + 1)} />
      </div>
      <Alert severity="info">
        Locked. Scoring changes only through a GDD design change: Design proposes, Ashish
        reviews, Admin publishes. Same inputs always give the same score; no random
        multipliers in ranked.
      </Alert>
      {!scoring ? (
        <RingLoader size="sm" />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          <Paper className="p-4">
            <div className="flex justify-between items-center mb-2">
              <p className="font-semibold">Speed points</p>
              <Chip size="small" label={`Live: v${scoring.version}`} />
            </div>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-slate-500">
                  <th className="py-1">Speed while drifting</th>
                  <th className="py-1">Points per second</th>
                </tr>
              </thead>
              <tbody>
                {scoring.payload.speed_points.map((band) => (
                  <tr key={band.lo} className="border-t border-slate-100">
                    <td className="py-1">{bandLabel(band, scoring.payload.speed_points, " km/h", "and above")}</td>
                    <td className="py-1">{band.value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Paper>
          <Paper className="p-4">
            <p className="font-semibold mb-2">Angle multiplier</p>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-slate-500">
                  <th className="py-1">Drift angle</th>
                  <th className="py-1">Multiplier</th>
                </tr>
              </thead>
              <tbody>
                {scoring.payload.angle_mult_x2.map((band) => (
                  <tr key={band.lo} className="border-t border-slate-100">
                    <td className="py-1">{bandLabel(band, scoring.payload.angle_mult_x2, "°", "Above")}{angleTag(band, scoring.payload.angle_mult_x2)}</td>
                    <td className="py-1">{(band.value / 2).toFixed(1)}×</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Paper>
          <Paper className="p-4 text-sm flex flex-col gap-1">
            <p className="font-semibold mb-1">A drift ends when</p>
            <span>Angle: below {tenths(scoring.payload.break_below_slip_ddeg ?? 0)}°</span>
            <span>Speed: below {tenths(scoring.payload.break_below_speed_dkmh ?? 0)} km/h</span>
            <span>Grip: the car regains full grip</span>
            <span>Collision: hits an obstacle</span>
            <span className="text-slate-500">An angle above 120° is not a break; it scores at 1.0×.</span>
          </Paper>
          <Paper className="p-4 text-sm flex flex-col gap-1">
            <p className="font-semibold mb-1">Shared rules</p>
            <span>Band edges: lower bound included, upper excluded</span>
            <span>Bonuses: no combo, chain or cleanliness bonus</span>
            <span>Car: scoring ignores the car (no pay-to-win)</span>
            <span>Authority: the server recomputes from telemetry</span>
          </Paper>
        </div>
      )}
      <DesignChangeList reloadKey={sent} />
      <p className="text-sm text-slate-500">{SCORING_COPY.source}</p>
    </div>
  );
};

export default ScoringConstants;
