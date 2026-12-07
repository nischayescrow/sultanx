import CircularProgress from "@mui/material/CircularProgress";

/**
 * Ring shown while a page or panel waits for data (replaces the plain "Loading…" text, UX2).
 * Always centred in its box (QA-002): `md` fills a page area, `sm` a panel or table row,
 * `inline` sits next to text (left-aligned, no padding).
 */
const RingLoader = ({
  size = "md",
  label = "Loading",
  className = "",
}: {
  size?: "sm" | "md" | "inline";
  label?: string;
  className?: string;
}) => {
  const sm = size !== "md";
  const box =
    size === "md" ? "justify-center p-6 min-h-24" : size === "sm" ? "justify-center py-4 min-h-16" : "";
  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex items-center ${box} ${className}`}
    >
      <CircularProgress size={sm ? 18 : 28} thickness={sm ? 5 : 4} aria-hidden />
      <span className="sr-only">{label}…</span>
    </div>
  );
};

export default RingLoader;
