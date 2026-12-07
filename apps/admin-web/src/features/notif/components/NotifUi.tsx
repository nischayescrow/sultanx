import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import Button from "@mui/material/Button";
import MyDialog from "../../../components/ui/MyDialog";
import { canOpenPath } from "../../../lib/navigation/nav.config";
import { useRole } from "../notifHooks";
import RingLoader from "../../../components/common/loader/RingLoader";

/** Shared pieces of the ADM-22…29 pages (board layout: page header, panels, key/value rows, phone preview). */

export const NotifPage = ({ children }: { children: ReactNode }) => (
  <div className="flex-1 flex flex-col gap-5 p-6">{children}</div>
);

/** .adm-ph: crumb, title, sub line and the actions on the right. */
export const PageHeader = ({
  crumb,
  crumbTo,
  title,
  sub,
  actions,
}: {
  crumb: string;
  crumbTo?: string;
  title: ReactNode;
  sub?: ReactNode;
  actions?: ReactNode;
}) => (
  <div
    className="p-4 rounded-sm flex flex-wrap items-end gap-4"
    style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)" }}
  >
    <div className="flex-1 min-w-[320px] flex flex-col gap-1">
      {crumbTo ? (
        <Link to={crumbTo} className="text-xs font-bold uppercase tracking-widest text-amber-700 underline">
          {crumb}
        </Link>
      ) : (
        <span className="text-xs font-bold uppercase tracking-widest text-amber-700">{crumb}</span>
      )}
      <p className="text-xl font-bold">{title}</p>
      {sub && <p className="text-slate-600">{sub}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
  </div>
);

/** .pnl with its .lbl heading and an optional right-hand note. */
export const Panel = ({
  label,
  right,
  children,
  tone,
}: {
  label: ReactNode;
  right?: ReactNode;
  children: ReactNode;
  tone?: "hi" | "warn";
}) => (
  <section
    className={`flex flex-col gap-3 rounded-md border p-4 ${
      tone === "warn" ? "border-red-300" : tone === "hi" ? "border-amber-400 shadow" : "border-slate-200"
    }`}
  >
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-xs font-bold uppercase tracking-widest text-amber-700">{label}</span>
      <span className="flex-1" />
      {right}
    </div>
    {children}
  </section>
);

export const Kv = ({ k, v }: { k: ReactNode; v: ReactNode }) => (
  <div className="flex items-baseline justify-between gap-4 border-b border-slate-100 py-2 last:border-b-0">
    <span className="text-slate-600">{k}</span>
    <b className="text-right">{v}</b>
  </div>
);

/** Board placeholder look ("[N]", "[STATE]") for a value the game cannot give yet. */
export const Tbd = ({ children }: { children: ReactNode }) => (
  <span className="text-slate-400 font-semibold">{children}</span>
);

export const Badge = ({
  children,
  tone = "dim",
}: {
  children: ReactNode;
  tone?: "ok" | "bad" | "info" | "acc" | "dim";
}) => {
  const cls = {
    ok: "text-emerald-700 border-emerald-500",
    bad: "text-red-700 border-red-500",
    info: "text-cyan-700 border-cyan-500",
    acc: "text-amber-700 border-amber-500",
    dim: "text-slate-500 border-slate-400",
  }[tone];
  return (
    <span className={`inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 text-xs font-bold uppercase tracking-wider whitespace-nowrap ${cls}`}>
      {children}
    </span>
  );
};

/** .note: an info or warning line. */
export const Note = ({ children, warn }: { children: ReactNode; warn?: boolean }) => (
  <div
    className={`rounded-md border px-4 py-3 text-sm ${
      warn ? "border-red-300 bg-red-50 text-red-800" : "border-cyan-300 bg-cyan-50 text-cyan-900"
    }`}
  >
    {children}
  </div>
);

/** .phone .push: a push as it shows on the device (title, body; Arabic right-to-left). */
export const PhonePreview = ({ pushes }: { pushes: { title: string; body: string; rtl?: boolean }[] }) => (
  <div className="flex flex-col gap-2 rounded-2xl border border-slate-300 bg-slate-900 p-4 max-w-md">
    {pushes.map((p, i) => (
      <div key={i} dir={p.rtl ? "rtl" : "ltr"} className="flex gap-3 rounded-xl bg-white/10 p-3 text-white">
        <i className="h-12 w-12 flex-none rounded-lg bg-gradient-to-b from-amber-300 to-amber-600" aria-hidden />
        <div className="flex flex-col gap-0.5 min-w-0">
          <b className="truncate">{p.title || "—"}</b>
          <span className="text-slate-300 text-sm">{p.body || "—"}</span>
        </div>
      </div>
    ))}
  </div>
);

/** .tabs between the two Analytics boards (ADM-28a / 28b); a board the role cannot open is left out. */
export const AnalyticsTabs = ({ on }: { on: "score" | "health" }) => {
  const role = useRole();
  return (
    <div className="flex gap-2">
      {[
        ["score", "Scorecards", "/push-notifications/scorecards"],
        ["health", "Category health", "/push-notifications/category-health"],
      ]
        .filter(([, , to]) => canOpenPath(role, to))
        .map(([id, label, to]) => (
          <Link
            key={id}
            to={to}
            className={`rounded-md border px-4 py-2 text-sm font-bold uppercase tracking-wider ${
              on === id ? "border-transparent bg-amber-500 text-amber-950" : "border-amber-300 text-slate-600"
            }`}
          >
            {label}
          </Link>
        ))}
    </div>
  );
};

/**
 * What a `useLoad` result is doing while it has nothing to show: a ring loader, or the game's error with Retry.
 * Pages render it above data that would otherwise look empty or default (an empty monitor, "Sending").
 */
export const LoadState = ({
  of,
  what,
}: {
  of: { loading: boolean; error: string | null; data: unknown; reload: () => unknown };
  what: string;
}) => {
  if (of.error)
    return (
      <Note warn>
        <div className="flex flex-wrap items-center gap-3">
          <span className="flex-1">
            Could not load {what}: {of.error}.{of.data != null ? " Showing the last values loaded." : ""}
          </span>
          <Button size="small" color="error" variant="outlined" disabled={of.loading} onClick={() => void of.reload()}>
            Retry
          </Button>
        </div>
      </Note>
    );
  if (of.loading && of.data == null) return <RingLoader label={`Loading ${what}`} />;
  return null;
};

/** Yes/no confirmation for a step the game cannot undo (archive a template, remove a test device). */
export const ConfirmDialog = ({
  open,
  title,
  confirmLabel,
  busy,
  children,
  onClose,
  onConfirm,
}: {
  open: boolean;
  title: string;
  confirmLabel: string;
  busy?: boolean;
  children: ReactNode;
  onClose: () => void;
  onConfirm: () => void;
}) => (
  <MyDialog open={open} onClose={() => !busy && onClose()} headerText={title}>
    <div className="w-[min(520px,92vw)] p-6 flex flex-col gap-4">
      <div className="text-slate-600">{children}</div>
      <div className="flex justify-end gap-2">
        <Button disabled={busy} onClick={onClose}>Keep</Button>
        <Button variant="contained" color="error" disabled={busy} onClick={onConfirm}>{confirmLabel}</Button>
      </div>
    </div>
  </MyDialog>
);

/** Table shell matching the other admin tables. */
export const Table = ({ head, children }: { head: ReactNode[]; children: ReactNode }) => (
  <div className="overflow-x-auto rounded-md border border-slate-200">
    <table className="w-full border-collapse text-sm">
      <thead className="bg-slate-50">
        <tr>
          {head.map((h, i) => (
            <th key={i} className="px-3 py-2 text-left text-xs font-bold uppercase tracking-wider text-slate-500">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="[&_td]:px-3 [&_td]:py-2 [&_tr]:border-t [&_tr]:border-slate-100">{children}</tbody>
    </table>
  </div>
);
