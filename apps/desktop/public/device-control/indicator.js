const activity = document.querySelector("#activity");
const status = document.querySelector("#status");
const stop = document.querySelector("#stop");

window.portalIndicator.onState(({ title, mode, shortcutAvailable }) => {
  activity.textContent = title;
  const shortcut = navigator.platform.startsWith("Mac") ? "Cmd+Option+Shift+X" : "Ctrl+Alt+Shift+X";
  status.textContent = shortcutAvailable
    ? `${mode === "read" ? "Read only" : "Read and write"} · ${shortcut}`
    : "Shortcut unavailable. Use Stop.";
  stop.disabled = false;
});

stop.addEventListener("click", async () => {
  stop.disabled = true;
  try {
    await window.portalIndicator.stop();
  } catch {
    status.textContent = "Could not stop portal control. Try Stop again or close the managed browser.";
    stop.disabled = false;
  }
});
