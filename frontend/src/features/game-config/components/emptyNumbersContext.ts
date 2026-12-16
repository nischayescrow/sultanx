import { createContext, useContext } from "react";

/** BF68 item 4: a number box reports here when it is emptied (id, empty?). */
export type ReportEmptyNumber = (id: string, empty: boolean) => void;

export const EmptyNumbersContext = createContext<ReportEmptyNumber | null>(null);

export const useReportEmptyNumber = (): ReportEmptyNumber | null => useContext(EmptyNumbersContext);
