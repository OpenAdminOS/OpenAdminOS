import { showMainWindow } from "./nova-window-ipc.js";

export type StartupFile = "openadminos.db" | "state.json";

// JSON and SQLite errors can contain fragments of tenant data. Only describe
// the operation and known error codes in the notice and startup log.
export function startupFailureMessage(file: StartupFile | undefined, error: unknown): string {
  if (!file) return "OpenAdminOS could not finish starting. Reopen the app. If this keeps happening, contact support.";
  const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
  const full = code === "ENOSPC" || code === "EDQUOT" ||
    (code === "ERR_SQLITE_ERROR" && error && typeof error === "object" && "errcode" in error && error.errcode === 13);
  const problem = full ? `There is not enough disk space to save ${file}.`
    : file === "state.json" && error instanceof SyntaxError
      ? "OpenAdminOS could not read state.json because it contains invalid JSON."
      : `OpenAdminOS could not open or save ${file}.`;
  return [
    problem,
    "Check free disk space and read and write access to the data folder, then reopen OpenAdminOS.",
    "Keep a copy of the folder before making repairs. If the file is damaged, restore a known good backup or contact support.",
  ].join("\n\n");
}

// A visible launch can reach a scheduler process before its store and IPC
// are ready. If startup fails, that launch still needs the recovery notice.
export function desktopStartup(
  initializing: Promise<void>,
  interactive: boolean,
  failed: (error: unknown, interactive: boolean) => void,
) {
  const ready = initializing.then(() => true, (error: unknown) => {
    failed(error, interactive);
    return false;
  });
  return (background: boolean) => {
    if (!background) interactive = true;
    return ready;
  };
}

type MainWindow = NonNullable<Parameters<typeof showMainWindow>[0]>;

// loadURL's promise only represents the initial navigation. A later reload
// replaces the preload and its listeners, so wait on the current document.
export function waitForMainFrame(contents: NodeJS.EventEmitter & { isLoadingMainFrame(): boolean }) {
  if (!contents.isLoadingMainFrame()) return;
  return new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      contents.off("did-finish-load", finish);
      contents.off("did-stop-loading", fail);
      contents.off("destroyed", fail);
      contents.off("render-process-gone", fail);
    };
    const finish = () => { cleanup(); resolve(); };
    const fail = () => {
      cleanup();
      reject(new Error("OpenAdminOS could not load its main window. Try again."));
    };
    contents.once("did-finish-load", finish);
    // On success did-finish-load comes first. Stopping without it means
    // the navigation failed or was cancelled.
    contents.once("did-stop-loading", fail);
    contents.once("destroyed", fail);
    contents.once("render-process-gone", fail);
  });
}

/** Serialize creation, including the asynchronous read of persisted bounds. */
export function mainWindowLauncher(host: {
  current(): MainWindow | null;
  loading(): Promise<void> | undefined;
  create(route: string | undefined, waitForLoad: boolean): Promise<MainWindow>;
  navigate(route: string): void;
}) {
  let pending = Promise.resolve();
  return (route?: string, mode: "startup" | "interactive" = "interactive"): Promise<void> => {
    const launch = pending.then(async () => {
      const current = host.current();
      if (mode === "startup" && (!current || current.isDestroyed())) {
        // The first window has its own ready-to-show and Linux timeout fallback.
        await host.create(route, false);
        return;
      }
      if (current && !current.isDestroyed()) await host.loading();
      await showMainWindow(host.current(), () => host.create(route, true), () => {
        if (route) host.navigate(route);
      });
    });
    // The caller handles this launch's error. A later request can retry.
    pending = launch.catch(() => {});
    return launch;
  };
}
