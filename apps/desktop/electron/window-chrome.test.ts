import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const main = readFileSync(new URL("./main.ts", import.meta.url), "utf8");

it("stops Nova capture before hiding the bubble even if a rapid reopen suppresses the hide event", () => {
  const hide = main.match(/function hideNovaBubble\(\) \{([\s\S]*?)\n\}/)?.[1];
  assert.ok(hide);
  assert.match(hide, /stopNovaCall\(\);[\s\S]*"nova-bubble-hidden"[\s\S]*novaBubble\?\.hide\(\)/);
  assert.match(main, /bubble\.on\("hide", stopCall\)/);
  assert.match(main, /bubble\.on\("close", stopCall\)/);
});

describe("Linux window startup", () => {
  it("clears spellchecker languages as soon as Electron is ready", () => {
    assert.match(
      main,
      /const readyForWindows = app\.whenReady\(\)\.then\(\(\) => \{\s*if \(process\.platform === "linux"\) \{\s*(?:\/\/[^\n]*\n\s*)*try \{\s*session\.defaultSession\.setSpellCheckerLanguages\?\.\(\[\]\);/,
    );
  });

  it("waits for window readiness before opening the normal or reset recovery window", () => {
    const startup = main.split('app.on("second-instance"')[1];
    assert.ok(startup);
    const normalStartup = startup.split("const initializing = readyForWindows.then(async () => {")[1];
    assert.ok(normalStartup);
    assert.match(normalStartup, /registerStorelessIpcHandlers\(\);[\s\S]*await createWindow\(\{ show: true, route: LOCAL_RESET_INCOMPLETE_ROUTE/);
    assert.match(normalStartup, /registerIpcHandlers\(readDevicePolicy\);[\s\S]*await launchMainWindow\(smokeRoute, "startup"\)/);
  });

  it("waits for application initialization before handling a second instance", () => {
    const secondInstance = main.split('app.on("second-instance"')[1].split("const initializing =")[0];
    assert.match(secondInstance, /await waitForStartup\(background\)[\s\S]*requestMainWindow\(\);/);
    assert.match(main, /const waitForStartup = desktopStartup\(initializing,/);
  });

  it("listens for Finder activation before recovery and uses the visible launch path", () => {
    const early = main.split("const initializing = readyForWindows.then")[0];
    assert.match(early, /app\.on\("activate", \(\) => void handleLaunchRequest\(false, false\)\)/);
    assert.match(early, /async function handleLaunchRequest[\s\S]*await waitForStartup\(background\)[\s\S]*requestMainWindow\(\);/);
  });
});

/**
 * The Windows title-bar overlay is painted by the OS, not by CSS, so its
 * colors come from the tested native appearance map. If main.ts bypasses
 * that map, the window-control strip can drift from the app chrome.
 */
describe("windows title bar overlay", () => {
  it("paints the overlay in the renderer's background color", () => {
    assert.match(
      main,
      /titleBarOverlay:\s*\{[^}]*color:\s*initialThemeColors\.background/,
    );
  });

  it("paints the window control glyphs in the muted text color", () => {
    assert.match(
      main,
      /symbolColor:\s*initialThemeColors\.textMuted/,
    );
  });

  it("uses the 52 pixel shell row for native window controls", () => {
    assert.match(main, /titleBarOverlay:\s*\{[^}]*height:\s*52/);
    assert.match(main, /setTitleBarOverlay\(\{[^}]*height:\s*52/);
    assert.match(main, /trafficLightPosition:\s*\{\s*x:\s*18,\s*y:\s*18\s*\}/);
  });

  it("opens each window on the current system background so launch does not flash", () => {
    assert.match(
      main,
      /NATIVE_THEME_COLORS\[nativeTheme\.shouldUseDarkColors \? "dark" : "light"\]/,
    );
    const backgrounds = main.match(/backgroundColor:\s*initialThemeColors\.background/g);
    assert.ok(
      (backgrounds?.length ?? 0) >= 2,
      "main and companion windows should use the system theme background",
    );
  });
});
