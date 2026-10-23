import { useCallback, useEffect, useState } from "react";
import { useSelector } from "react-redux";
import toast from "react-hot-toast";
import type { RootState } from "../../store/store";
import { gameError } from "./notif.type";

/** Data hooks and write helpers of the ADM-22…29 pages. */

export const useRole = () => useSelector((state: RootState) => state.user.data?.role);

/** Loads once (and on `reload()`); errors other than 401 become a toast. */
export function useLoad<T>(load: () => Promise<{ data: { data: T } }>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const res = await load();
      setData(res.data.data);
    } catch (error) {
      if (status(error) !== 401) toast.error(gameError(error));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { data, setData, loading, reload };
}

export const status = (error: unknown) =>
  (error as { response?: { status?: number } } | null)?.response?.status;

/** Runs a write; shows the game's error, returns whether it worked. */
export async function attempt(run: () => Promise<unknown>, done?: string): Promise<boolean> {
  try {
    await run();
    if (done) toast.success(done);
    return true;
  } catch (error) {
    if (status(error) !== 401) toast.error(gameError(error));
    return false;
  }
}

