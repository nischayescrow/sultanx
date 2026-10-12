import { useEffect, useRef, useState } from "react";

type Props = {
  title: string;
  body: string;
  cta?: string;
};

const overflows = (node: HTMLElement | null) =>
  !!node &&
  (node.scrollWidth > node.clientWidth + 1 || node.scrollHeight > node.clientHeight + 1);

const ArabicPhonePreview = ({ title, body, cta }: Props) => {
  const titleRef = useRef<HTMLParagraphElement>(null);
  const bodyRef = useRef<HTMLParagraphElement>(null);
  const [clipped, setClipped] = useState(false);

  useEffect(() => {
    setClipped(overflows(titleRef.current) || overflows(bodyRef.current));
  }, [title, body, cta]);

  return (
    <div className="flex flex-col gap-2">
      <div
        dir="rtl"
        className="w-[320px] max-w-full rounded-2xl border border-slate-300 bg-slate-50 px-4 py-3"
      >
        <p ref={titleRef} className="font-semibold line-clamp-2 overflow-hidden">
          {title || "Arabic title"}
        </p>
        <p ref={bodyRef} className="mt-1 text-sm line-clamp-4 overflow-hidden whitespace-pre-wrap">
          {body || "Arabic body"}
        </p>
        {cta && <p className="mt-2 text-sm font-semibold text-primary">{cta}</p>}
      </div>
      {clipped && (
        <p className="text-sm text-amber-700">
          This Arabic text is wider than a phone notification and may be cut off.
        </p>
      )}
    </div>
  );
};

export default ArabicPhonePreview;
