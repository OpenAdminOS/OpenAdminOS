type QuitHost = {
  stopNovaCall(): Promise<void> | undefined;
  stopDeviceControl(): Promise<void> | undefined;
  quit(): void;
};

/** Only one listener may resume quit. A second request must wait for both stops. */
export function beforeQuit(host: QuitHost) {
  let state: "running" | "stopping" | "ready" = "running";
  return (event: { preventDefault(): void }) => {
    if (state === "ready") return;
    if (state === "stopping") {
      event.preventDefault();
      return;
    }

    state = "stopping";
    const capture = host.stopNovaCall();
    const control = host.stopDeviceControl()?.catch(error => console.error("[device-control] Stop on quit failed", error));
    if (!capture && !control) {
      state = "ready";
      return;
    }
    event.preventDefault();
    void Promise.all([capture, control]).then(() => {
      state = "ready";
      host.quit();
    });
  };
}
