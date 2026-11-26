import Alert from "@mui/material/Alert";
import Paper from "@mui/material/Paper";
import ExpPage from "../../features/experiments/components/ExpParts";
import { layerUsed, pct, sortExperiments } from "../../features/experiments/experiments.logic";
import { AB_LAYER_MAX, LAYER_INFO } from "../../features/experiments/experiments.type";
import { useExperimentsData } from "../../features/experiments/useExperimentsData";

/**
 * ADM-32 Layers: occupancy and traffic per assignment layer (DriftGame `ab`
 * key). Tests come from the registry; "Used" is the traffic of the running and
 * paused tests of a layer over the most one test may take there.
 */
const ExpLayers = () => {
  const data = useExperimentsData();
  return (
    <ExpPage data={data} title="Layers" subtitle="Occupancy and traffic per assignment layer.">
      {(ab) => (
        <>
          <Paper className="p-4 overflow-x-auto">
            <table className="w-full text-sm" aria-label="Layers">
              <thead>
                <tr className="text-left text-slate-500">
                  <th className="py-1 pr-4">Layer</th>
                  <th className="py-1 pr-4">Purpose</th>
                  <th className="py-1 pr-4">Tests</th>
                  <th className="py-1 pr-4">Traffic</th>
                  <th className="py-1 pr-4">Used</th>
                  <th className="py-1">Rule</th>
                </tr>
              </thead>
              <tbody>
                {LAYER_INFO.map((l) => {
                  const tests = l.id === "GH" ? [] : sortExperiments(ab.experiments.filter((e) => e.layer === l.id));
                  return (
                    <tr key={l.id} className="border-t border-slate-100 align-top">
                      <td className="py-2 pr-4 font-semibold">{l.id}</td>
                      <td className="py-2 pr-4">{l.name}</td>
                      <td className="py-2 pr-4">
                        {l.id === "GH" ? (
                          "None"
                        ) : tests.length === 0 ? (
                          <span className="text-slate-400">None in the registry</span>
                        ) : (
                          tests.map((e) => e.exp_id).join(" · ")
                        )}
                      </td>
                      <td className="py-2 pr-4">
                        {l.max}
                        {l.id !== "GH" && (
                          <span className="block text-xs text-slate-500">
                            Registry cap {pct(AB_LAYER_MAX[l.id])} per test
                          </span>
                        )}
                      </td>
                      <td className="py-2 pr-4 whitespace-nowrap">
                        {l.id === "GH" ? "—" : `${layerUsed(l.id, ab.experiments)}%`}
                      </td>
                      <td className="py-2">{l.rule}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Paper>
          <Alert severity="info">
            The 5% global holdout is checked first by the assignment service and is sticky forever.
          </Alert>
        </>
      )}
    </ExpPage>
  );
};

export default ExpLayers;
