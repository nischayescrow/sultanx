import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { EmptyNumbersContext, type ReportEmptyNumber } from "./emptyNumbersContext";

/**
 * BF68 item 4: number boxes that were emptied report to this provider, and the
 * page that owns the Save buttons turns them off while any box is empty. A box
 * outside a provider still stays empty (it never becomes 0) but cannot block Save.
 */
export const EmptyNumbersProvider = ({
  onChange,
  children,
}: {
  /** True while at least one number box under this provider is empty. */
  onChange: (anyEmpty: boolean) => void;
  children: ReactNode;
}) => {
  const empty = useRef(new Set<string>());
  const last = useRef(false);
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  });
  const report = useMemo<ReportEmptyNumber>(
    () => (id, isEmpty) => {
      if (isEmpty) empty.current.add(id);
      else empty.current.delete(id);
      const any = empty.current.size > 0;
      if (any !== last.current) {
        last.current = any;
        onChangeRef.current(any);
      }
    },
    [],
  );
  return <EmptyNumbersContext.Provider value={report}>{children}</EmptyNumbersContext.Provider>;
};
