const activity = document.querySelector("#activity");
const status = document.querySelector("#status");
const stop = document.querySelector("#stop");
let desktop = false;

window.portalIndicator.onState(({ title, mode, shortcutAvailable }) => {
  desktop = title.startsWith("Windows MCP is controlling ");
  document.body.classList.toggle("desktop", desktop);
  const modeLabel = mode === "read" ? "Read only" : "Read and write";
  const label = title === "Windows MCP is controlling this device" ? "Windows MCP is reading the window list" : title;
  activity.textContent = desktop ? `${label} · ${modeLabel}` : title;
  activity.title = activity.textContent;
  const shortcut = navigator.platform.startsWith("Mac") ? "Cmd+Option+Shift+X" : "Ctrl+Alt+Shift+X";
  status.textContent = shortcutAvailable
    ? desktop ? shortcut : `${modeLabel} · ${shortcut}`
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
