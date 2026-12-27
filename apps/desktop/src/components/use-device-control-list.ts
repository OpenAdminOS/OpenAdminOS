import { useEffect, useState } from "react";

import { ipcErrorMessage } from "../shared/ipc-error";

export function useDeviceControlList<T>(list: (() => Promise<T[]>) | undefined) {
  const [items, setItems] = useState<T[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!list) return;
    let active = true;
    let request = 0;
    const update = async () => {
      const current = ++request;
      try {
        const next = await list();
        if (!active || current !== request) return;
        setItems(next);
        setError(null);
      } catch (caught) {
        if (active && current === request) setError(ipcErrorMessage(caught));
      }
    };
    const unsubscribe = window.openAdminOS?.onDeviceControlStateChanged?.(() => void update());
    void update();
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [list, retry]);

  return { items, error, reload: () => setRetry((count) => count + 1) };
}
