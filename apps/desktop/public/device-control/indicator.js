const activity = document.querySelector("#activity");
const status = document.querySelector("#status");
const stop = document.querySelector("#stop");
let desktop = false;

window.portalIndicator.onState(({ surface, mcpId, title, mode, shortcutAvailable, gateway }) => {
  desktop = surface === "desktop";
  document.body.classList.toggle("desktop", desktop);
  const modeLabel = mode === "read" ? "Read only" : "Read and write";
  activity.textContent = desktop || gateway ? `${title} · ${modeLabel}` : title;
  activity.title = activity.textContent;
  const shortcut = mcpId === "macos" ? "Cmd+Option+Shift+X" : "Ctrl+Alt+Shift+X";
  status.textContent = shortcutAvailable
    ? desktop || gateway ? shortcut : `${modeLabel} · ${shortcut}`
    : "Shortcut unavailable. Use Stop.";
  stop.disabled = false;
});

stop.addEventListener("click", async () => {
  stop.disabled = true;
  try {
    await window.portalIndicator.stop();
  } catch {
    status.textContent = desktop
      ? "Could not stop desktop control. Try Stop again."
      : "Could not stop portal control. Try Stop again or close the managed browser.";
    stop.disabled = false;
  }
});
