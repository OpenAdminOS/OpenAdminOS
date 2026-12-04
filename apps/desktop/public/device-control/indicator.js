const activity = document.querySelector("#activity");
const status = document.querySelector("#status");
const stop = document.querySelector("#stop");

window.portalIndicator.onState(({ title, mode, shortcutAvailable }) => {
  activity.textContent = title;
  const shortcut = shortcutAvailable ? "Ctrl or Command + Alt + Shift + X" : "Stop shortcut unavailable";
  status.textContent = `${mode === "read" ? "Read only" : "Read and write"} · ${shortcut}`;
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
