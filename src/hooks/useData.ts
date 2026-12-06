import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { dataBus } from '../services/lifecycle';

/** Loads non-financial data; reloads on focus and after any write (dataBus). */
export function useData<T>(loader: () => Promise<T>, deps: any[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const seq = useRef(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const load = useCallback(async () => {
    const my = ++seq.current;
    try {
      const v = await loader();
      if (my === seq.current) {
        setData(v);
        setError(null);
      }
    } catch (e: any) {
      if (my === seq.current) setError(e?.message ?? String(e));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  useEffect(() => dataBus.on(() => { load(); }), [load]);
  const refresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);
  return { data, error, reload: load, refresh, refreshing };
}
