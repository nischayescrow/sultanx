import { useState, type ReactNode } from "react";
import ReasonDialog from "../../components/ui/ReasonDialog";
import { withExperiment } from "./experiments.logic";
import type { AbConfig, AbExperiment } from "./experiments.type";
import type { ExperimentsData } from "./useExperimentsData";

type Pending = { exp: AbExperiment; patch: Partial<AbExperiment>; title: string; note: string } | null;

/**
 * One change to one experiment (pause, resume, ramp up, halt, approve, reject)
 * saved as a draft of the whole registry with the typed reason. The draft goes
 * live from the draft bar; High-tier changes first need LEAD / Admin approval.
 */
export function useExpChange(data: ExperimentsData, ab: AbConfig) {
  const [pending, setPending] = useState<Pending>(null);
  const [busy, setBusy] = useState(false);

  const confirm = async (reason: string) => {
    if (!pending) return;
    setBusy(true);
    const ok = await data.saveDraft(withExperiment(ab, { ...pending.exp, ...pending.patch }), reason);
    setBusy(false);
    if (ok) setPending(null);
  };

  const dialog: ReactNode = (
    <ReasonDialog
      open={!!pending}
      busy={busy}
      title={pending?.title ?? ""}
      confirmLabel="Save draft"
      onClose={() => setPending(null)}
      onConfirm={(reason) => void confirm(reason)}
    >
      <p className="text-sm">{pending?.note}</p>
    </ReasonDialog>
  );

  return {
    request: (exp: AbExperiment, patch: Partial<AbExperiment>, title: string, note: string) =>
      setPending({ exp, patch, title, note }),
    dialog,
  };
}
