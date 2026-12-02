import { useEffect, useRef, useState } from 'react';

/** Run a synchronous but heavy computation after paint, keyed by a dependency string. */
export function useComputed<T>(fn: () => T, key: string, delay = 30): { data: T | null; busy: boolean } {
  const [state, setState] = useState<{ key: string; data: T | null }>({ key: '', data: null });
  const fnRef = useRef(fn);
  fnRef.current = fn;
  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(() => {
      const data = fnRef.current();
      if (!cancelled) setState({ key, data });
    }, delay);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [key, delay]);
  return { data: state.data, busy: state.key !== key };
}
