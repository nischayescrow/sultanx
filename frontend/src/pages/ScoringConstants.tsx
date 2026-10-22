import { useEffect, useState } from "react";
import Alert from "@mui/material/Alert";
import Chip from "@mui/material/Chip";
import Paper from "@mui/material/Paper";
import toast from "react-hot-toast";
import { fetchGameConfigKey } from "../features/game-config/services/game-config.service";
import { apiError } from "../features/push-notification/push-notification.type";

/** A half-open band of the `scoring` key (tenths of km/h or of a degree). */
type Band = { lo: number; hi: number | null; value: number };

type ScoringPayload = {
  speed_points: Band[];
  angle_mult_x2: Band[];
  break_below_slip_ddeg: number | null;
  break_below_speed_dkmh: number | null;
};

const tenths = (n: number) => (n / 10).toString();

const bandLabel = (band: Band, unit: string) =>
  band.hi === null
    ? `${tenths(band.lo)}${unit} and up`
    : `${tenths(band.lo)}–${tenths(band.hi)}${unit}`;

/**
 * ADM-45 Scoring constants: the drift formula every mode uses, read-only.
 * Scoring changes only through a GDD design change: Design proposes, Ashish
 * reviews, Admin publishes (through a game release).
 */
const ScoringConstants = () => {
  const [scoring, setScoring] = useState<{ version: number; payload: ScoringPayload } | null>(
    null,
  );

  useEffect(() => {
    fetchGameConfigKey<ScoringPayload>("scoring")
      .then((res) => setScoring(res.data.data.active))
      .catch((error) => toast.error(apiError(error)));
  }, []);

  return (
    <div className="flex-1 flex flex-col gap-4 p-6">
      <div>
        <p className="text-sm text-slate-500">Design config · Scoring</p>
        <p className="text-xl font-bold">Scoring constants</p>
        <p className="text-sm text-slate-600">
          The drift formula every mode uses: points per second = speed points × angle
          multiplier. Read-only here.
        </p>
      </div>
      <Alert severity="info">
        Locked. Scoring changes only through a GDD design change: Design proposes, Ashish
        reviews, Admin publishes. Same inputs always give the same score; no random
        multipliers in ranked.
      </Alert>
      {!scoring ? (
        <p className="text-sm">Loading…</p>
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
                    <td className="py-1">{bandLabel(band, " km/h")}</td>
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
                    <td className="py-1">{bandLabel(band, "°")}</td>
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
    </div>
  );
};

export default ScoringConstants;
