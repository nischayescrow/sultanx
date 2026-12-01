import CircularProgress from "@mui/material/CircularProgress";

/**
 * Small ring shown while a page or panel waits for data (replaces the plain "Loading…" text, UX2).
 * `sm` is for inline spots (a table cell, a line in a panel); the default fills a page area.
 */
const RingLoader = ({
  size = "md",
  label = "Loading",
  className = "",
}: {
  size?: "sm" | "md";
  label?: string;
  className?: string;
}) => {
  const sm = size === "sm";
  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex items-center ${sm ? "py-1" : "justify-center p-6 min-h-24"} ${className}`}
    >
      <CircularProgress size={sm ? 18 : 28} thickness={sm ? 5 : 4} aria-hidden />
      <span className="sr-only">{label}…</span>
    </div>
  );
};

export default RingLoader;
