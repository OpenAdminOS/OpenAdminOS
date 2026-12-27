import { useEffect, useState } from "react";

import type { EnterpriseStatus } from "@openadminos/agent-sdk";

/** Only the newest reply may affect the chip, settings or schedule controls. */
export function useEnterpriseStatus(): EnterpriseStatus | undefined {
  const [status, setStatus] = useState<EnterpriseStatus | undefined>({ active: false });

  useEffect(() => {
    const bridge = window.openAdminOS;
    if (!bridge?.getEnterpriseStatus) return;
    let revision = 0;
    const refresh = () => {
      const read = ++revision;
      bridge.getEnterpriseStatus?.().then(
        (next) => {
          if (read === revision) setStatus(next);
        },
        () => {
          if (read === revision) setStatus(undefined);
        },
      );
    };
    refresh();
    const unsubscribe = bridge.onEnterpriseStatusChanged?.(refresh);
    return () => {
      revision++;
      unsubscribe?.();
    };
  }, []);

  return status;
}
