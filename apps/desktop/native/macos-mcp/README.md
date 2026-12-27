# macOS MCP desktop helper

OpenAdminOS starts `oaos-macos-mcp` over private stdio. The helper adds native refusals and an on-screen Stop control. Electron owns approvals, policy, audit and session limits. This package prepares the native helper for host integration.

macOS 14 or later is required for single-window capture with ScreenCaptureKit. A hello on an older OS returns `macos-too-old`.

```text
// TODO(ugur): confirm macOS 14 minimum for macOS MCP
```

## Build and test

Use the Swift 6 toolchain and a macOS SDK. From the repository root:

```sh
swift test --package-path apps/desktop/native/macos-mcp
npm run build:macos-mcp-helper -w @openadminos/desktop
node scripts/smoke-macos-mcp-helper.mjs apps/desktop/electron/native/macos-mcp/oaos-macos-mcp
```

The build uses the runner's architecture and copies the binary to the app's native resources. It skips non-macOS hosts and missing Swift toolchains. Set `OPENADMINOS_REQUIRE_MACOS_MCP_HELPER=1` to fail on a skip. The macOS release package includes the binary in `Contents/Resources/native/macos-mcp/`, signs it with hardened runtime and includes it in app notarization.

Run the smoke from SSH with `OPENADMINOS_EXPECT_MACOS_TCC_DENIED=1` to require both permission refusals. The Swift tests run without Accessibility or Screen Recording. In an unlocked graphical session where the test process already has permission to post input, set `OPENADMINOS_TEST_MACOS_HID=1` for the private-source HID idle probe. Keep physical input idle during the probe.

## Live check

Use an unlocked macOS test machine. Quit TextEdit with all documents closed and open Terminal. The script checks that the Terminal window cannot be read. Grant Accessibility and Screen Recording to the process running the standalone helper, then restart that process before testing. The helper launches TextEdit and checks for a blank document.

Build the helper locally using the prerequisites above. From an interactive terminal at the repository root, run:

```sh
npm run build:macos-mcp-helper -w @openadminos/desktop
node scripts/live-check-desktop-helper.mjs apps/desktop/electron/native/macos-mcp/oaos-macos-mcp
```

Leave the keyboard and mouse idle during the automated steps. At each manual prompt, press Enter to arm the check and wait for the action instruction. Type `s` and press Enter to skip that check. The script allows 120 seconds to respond to each prompt and 120 seconds for the expected event.

| Prompt | Expected result |
| --- | --- |
| Move the mouse now | A physical mouse movement of more than a few pixels sends `real-input`. |
| Click Stop on the overlay pill | The visible native Stop button sends `overlay-stop`. |
| Lock the screen, then unlock it | Locking sends `session-locked`. Unlock to continue. |
| Close the target window | Close the TextEdit test window and discard the marker when prompted. The helper sends `target-closed`. |

The stop shortcut belongs to the app, not the helper, so it is checked in the app, not by this script.

If the test window is still open at cleanup, the script tries Command+W. The current helper refuses that key combination. Close the test window by hand and discard the marker when asked.

The script writes `live-check-macos-<timestamp>.json` and a matching Markdown summary to the current directory. The reports contain versions, step timings, outcomes and refusal codes. Window text, capture bytes and user names are excluded. This check is run by hand and is never part of CI. Ugur reviews a full pass from both platforms before a platform is added to `VERIFIED_DESKTOP_CONTROL_PLATFORMS`.

## macOS permissions and behavior

TCC attributes the packaged helper to OpenAdminOS as its responsible process because the app bundle spawns it. The helper checks Accessibility and Screen Recording without prompting. Enable the required permission for OpenAdminOS in System Settings under Privacy and Security, then start a new session. Standalone builds launched for testing use the test process's permission context.

Window IDs are decimal `CGWindowID` strings. The helper lists layer-zero Quartz windows from regular apps. If it can read an app’s Accessibility window list (`kAXWindows`), it keeps only Quartz windows with a matching position, size and title (when Quartz supplies one). This can omit windows on other Spaces, as well as minimized or full-screen windows that the app leaves out of its Accessibility list. If the Accessibility list cannot be read, the helper falls back to Quartz. Listed windows that are blocked, hidden or off-screen are marked unavailable and their titles are masked. Accessibility snapshots and input also reject minimized windows.

App IDs and the `image` and `processImage` fields use bundle IDs. The catalog searches `/Applications`, `/System/Applications` and `~/Applications`. Launch opens a listed app bundle and revalidates its identity. Window and element bounds use Quartz desktop coordinates, which are logical points on Retina displays. Capture dimensions and capture outlines are in image pixels.

The helper uses window position, size and the published title when available to match a Quartz window to a unique Accessibility window. It omits secure field names and values. Input requires a current foreground snapshot, except for bringing a window forward and launching a listed app. Finder file items use live Accessibility URLs or absolute filenames and local metadata. Unresolved items require manual input. Scripts, aliases and symlinks are refused. Folders and regular files are available for the host to review. The host owns typed approval for installers and executables. Finder typing, Delete and Backspace require manual input.

The frame follows the target and the Stop pill accepts clicks. The helper checks HID idle counters every 100 ms and uses private event sources for its own input. It has no Input Monitoring permission requirement. A lock, target closure, physical input during an active target, or Stop pauses native input for the rest of the host session. Review mode suppresses input and physical input reports during a local approval.

Browsers are blocked. Only the OpenAdminOS host can opt into read-only browser inspection for Nova, subject to IT blocks. Terminals, scripting hosts, System Settings, security and consent UI, IDEs, password managers, and OpenAdminOS remain blocked.

## Standalone MCP mode

`desktop_list_displays` reports bounds, work areas, orientation and backing scale in desktop points. `desktop_window` requests minimize, maximize, restore, set-bounds or close for a previously listed window. Set-bounds requires `x`, `y`, `width` and `height`. Maximize uses the display's usable area. Restore can undo minimizing or maximizing a window from this helper session. Close lets the app handle unsaved changes. Standalone clients must set `OAOS_MCP_ALLOW_WINDOW_CLOSE=1` to enable it. OpenAdminOS prompts before window operations and requires typing `CLOSE WINDOW` for close.

Configure the local helper with an explicit tool allowlist and a writable JSONL audit file. Standalone startup refuses missing settings and any list left empty after exclusions. The helper accepts a standard MCP `initialize` request over stdio. A private hello cannot switch modes or change the launch filters and audit settings. The client handles approvals and decides where tool results go. Captures appear as PNG images in clients that support image results.

In Claude Code, run the following command with your binary and audit paths. Use a private local directory for the log.

```sh
claude mcp add --transport stdio oaos-desktop -- "/absolute/path/to/oaos-macos-mcp" --tools desktop_list_windows,desktop_snapshot,desktop_find --audit-log "/Users/admin/Library/Logs/OpenAdminOS/claude.jsonl"
```

For Claude Desktop, add this entry to `~/Library/Application Support/Claude/claude_desktop_config.json`. For Cursor, use `.cursor/mcp.json` in your project or `~/.cursor/mcp.json` for all projects. Restart the client after editing its configuration.

```json
{
  "mcpServers": {
    "oaos-desktop": {
      "command": "/absolute/path/to/oaos-macos-mcp",
      "args": ["--tools", "desktop_list_windows,desktop_snapshot,desktop_find", "--audit-log", "/Users/admin/Library/Logs/OpenAdminOS/claude.jsonl"]
    }
  }
}
```

| Argument | Behavior |
| --- | --- |
| `serve` | Optional first argument. |
| `--tools <csv>` | Required. Allow only the listed tools. Falls back to `OAOS_MCP_TOOLS`. |
| `--exclude-tools <csv>` | Remove the listed tools after applying the allowlist. Falls back to `OAOS_MCP_EXCLUDE_TOOLS`. |
| `--audit-log <path>` | Required. Append one JSON line per call, including an outcome and a SHA-256 hash for captures. Falls back to `OAOS_MCP_AUDIT_LOG`. |
| `--version` or `-v` | Print the helper version and exit. |
| `--help` or `-h` | Print usage and exit. |
| `--host` | Require the OpenAdminOS hello and nonce. Uses host policy and rejects standalone flags. |

Tool filter names are case-insensitive. Command-line values take precedence over their environment defaults. Audit logs omit typed text, window titles, accessibility elements, and image bytes. If the helper cannot write the configured audit log, it withholds the result and blocks further calls until restart. A tool may already have run. Check the target before retrying.

The native frame and Stop control appear when the helper sends input to a window. Standalone mode also blocks windows belonging to the helper's ancestor MCP client apps so an agent cannot approve its own permission prompts. Physical input, Stop, screen lock, or target closure pauses further input. If `desktop_focus` is enabled, unlock the screen and confirm with the user before using it to resume. Browser windows are blocked in standalone mode. Open installers and executables manually.

For a standalone client, grant Accessibility and Screen Recording to the responsible app shown in System Settings.

## OpenAdminOS host protocol

OpenAdminOS starts the helper with `--host`. Each line is a UTF-8 JSON object. The first line is an OpenAdminOS hello:

```json
{"oaos":"hello","nonce":"<32 random bytes, unpadded base64url>","blockedApps":["com.example.app"],"parentPid":1234}
```

The parent sends JSON-RPC 2.0 `initialize` with MCP version `2025-06-18`, then `notifications/initialized`, then `tools/list`. The initialize result includes `_meta.oaosPermissions` with `accessibility` of `granted` or `denied` and `screenRecording` of `granted`, `denied` or `unknown`. The nonce-protected `oaos/permissions` request returns the current status in the same `_meta.oaosPermissions` shape. Each tool call sends `params.name`, `params.arguments` and `params._meta.oaosNonce`. Launch can also include `params._meta.expectedImage` with the expected bundle ID.

Results return ordinary MCP text and `result.structuredContent`. Captures have a short text status and place the base64 PNG only in structured content. Replies carry the request ID. Errors have a JSON-RPC `error.code`, recovery text in `error.message` and a stable refusal name in `error.data.code`. Stderr is reserved for startup and transport diagnostics.

The parent sends `notifications/oaos/overlay` with `params.windowId` to show the frame and pill and `notifications/oaos/overlay-clear` to hide them. The nonce-protected `oaos/review-pending` request takes a Boolean `params.pending` and returns `{ok: true}`. The helper exits on `notifications/oaos/stop`, stdin close or parent exit. The helper sends `notifications/oaos/event`:

| `params.type` | Other fields |
| --- | --- |
| `real-input` | `device` is `keyboard` or `mouse`. |
| `session-locked` | None. |
| `target-closed` | `windowId` is the overlay target. |
| `overlay-stop` | None. |
| `log` | `level: "error"`, stable `code` and recovery `message`. |

| Tool | Arguments | Structured content |
| --- | --- | --- |
| `desktop_list_windows` | None | `{windows}` with ID, title, optional app name, process image, elevation, bounds and availability. |
| `desktop_snapshot` | `windowId`, optional `mode`, `baseSnapshotId`, `parentElementId`, `maxDepth` | Full tree by default. See [snapshots and find](../../../../packaging/desktop-mcp/README.md#snapshots-and-find) for incremental and scoped reads. |
| `desktop_find` | `windowId`, optional `text`, `role`, `match`, `parentElementId`, `maxDepth`, `timeoutMs` | Fresh snapshot filtered to matching elements. |
| `desktop_capture` | `windowId`, optional numeric `outline` | `{mimeType: "image/png", png, width, height}` with optional outline bounds and at most 1,600 pixels on the long edge. |
| `desktop_focus` | `windowId` | `{ok: true}`. |
| `desktop_invoke` | `windowId`, `elementId` | `{ok: true}`. |
| `desktop_type` | `windowId`, `elementId`, `text` | `{ok: true}`. A direct value set also returns `caret: "end"` if the caret moved to the end or `caret: "unchanged"` if the move was unsupported or failed. |
| `desktop_key` | `windowId`, `key` | `{ok: true}`. Keys are Enter, Tab, Shift+Tab, Escape, Left, Right, Up, Down, Home, End, PageUp, PageDown, Space, Delete and Backspace. |
| `desktop_scroll` | `windowId`, optional `elementId`, `direction` | `{ok: true}`. Directions are up, down, left and right. |
| `desktop_list_apps` | None | `{apps}` with `appId`, `name` and `image`. |
| `desktop_launch` | `appId` | `{ok: true}`. |
