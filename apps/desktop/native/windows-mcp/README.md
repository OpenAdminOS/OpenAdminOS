# Windows MCP desktop helper

Electron main starts `oaos-windows-mcp.exe` over private stdio. OpenAdminOS manages policy, approvals, audit, and session limits in Electron. The helper adds Windows-side refusals and an on-screen Stop control. It runs with the caller's privileges using an `asInvoker` manifest.

## Build and test

Use the .NET SDK pinned in `global.json` and the Visual Studio C++ x64 build tools with a Windows SDK to build Native AOT. The publish script restores dependencies in locked mode. From the repository root:

```sh
npm run build:windows-mcp-helper -w @openadminos/desktop
node scripts/smoke-windows-mcp-helper.mjs apps/desktop/electron/native/windows-mcp/oaos-windows-mcp.exe
```

The build copies only the executable into Electron's native resources. The build skips other platforms and missing SDKs. Set `OPENADMINOS_REQUIRE_WINDOWS_MCP_HELPER=1` to make a skip fail. The Windows release build uses this setting, signs the copied executable through the existing electron-builder Azure Trusted Signing hook, and checks the signature and protocol on the unpacked executable.

From this directory, the following commands build and run the Windows console tests without the native linker:

```sh
dotnet build OaosWindowsMcp.csproj -p:RestoreLockedMode=true
dotnet run --project tests/OaosWindowsMcp.Tests.csproj -p:RestoreLockedMode=true
```

On Linux, add `-p:EnableWindowsTargeting=true` to both commands. For an interactive smoke test on Windows, launch Notepad and a command console independently of the helper's parent. List windows, snapshot Notepad, decode and inspect its capture PNG, and confirm the command console has a masked title. Run this from an interactive Windows logon session so the fixtures and helper share the same desktop.

## Live check

Use an unlocked Windows test machine. Close all Notepad windows and turn off session restore for the test. Open a non-elevated Command Prompt or Windows Terminal window and leave it open. The script checks that its window cannot be read. Leave Notepad closed so the helper can launch a new blank document.

Build the helper locally using the prerequisites above. From an interactive terminal at the repository root, run:

```sh
npm run build:windows-mcp-helper -w @openadminos/desktop
node scripts/live-check-desktop-helper.mjs apps/desktop/electron/native/windows-mcp/oaos-windows-mcp.exe
```

Leave the keyboard and mouse idle during the automated steps. At each manual prompt, press Enter to arm the check and wait for the action instruction. Type `s` and press Enter to skip that check. The script allows 120 seconds to respond to each prompt and 120 seconds for the expected event. It closes the launching helper before the first armed manual check so fresh helper sessions can see cold-started Notepad.

| Prompt | Expected result |
| --- | --- |
| Move the mouse now | A physical mouse movement of more than a few pixels sends `real-input`. |
| Click Stop on the overlay pill | The visible native Stop button sends `overlay-stop`. |
| Lock the screen, then unlock it | Locking sends `session-locked`. Unlock to continue. |
| Close the target window | Close the Notepad test window and discard the marker when prompted. The helper sends `target-closed`. |

The stop shortcut belongs to the app, not the helper, so it is checked in the app, not by this script.

In live-check mode, the close key closes the launched window through UI Automation and falls back to the Alt+F4 keystroke if needed.

The script writes `live-check-windows-<timestamp>.json` and a matching Markdown summary to the current directory. The reports contain versions, step timings, outcomes and refusal codes. Window text, capture bytes and user names are excluded. This check is run by hand and is never part of CI. Ugur reviews a full pass from both platforms before a platform is added to `VERIFIED_DESKTOP_CONTROL_PLATFORMS`.

## Standalone MCP mode

`desktop_list_displays` reports bounds, work areas, orientation and DPI scaling in desktop pixels. `desktop_window` requests minimize, maximize, restore, set-bounds or close for a previously listed window. Set-bounds requires `x`, `y`, `width` and `height`. List windows again to confirm the result. Close lets the app handle unsaved changes. Standalone clients must set `OAOS_MCP_ALLOW_WINDOW_CLOSE=1` to enable it. OpenAdminOS prompts before window operations and requires typing `CLOSE WINDOW` for close. A Windows session disconnect pauses control. Reconnect before using `desktop_focus` to resume standalone control.

Configure the local helper with an explicit tool allowlist and a writable JSONL audit file. Standalone startup refuses missing settings and any list left empty after exclusions. The helper accepts a standard MCP `initialize` request over stdio. A private hello cannot switch modes or change the launch filters and audit settings. The client handles approvals and decides where tool results go. Captures appear as PNG images in clients that support image results.

In Claude Code, run the following command with your binary and audit paths. Use a private local directory for the log.

```sh
claude mcp add --transport stdio oaos-desktop -- "C:\Tools\oaos-windows-mcp.exe" --tools desktop_list_windows,desktop_snapshot,desktop_find --audit-log "C:\Users\admin\AppData\Local\OpenAdminOS\logs\claude.jsonl"
```

For Claude Desktop, add this entry to `%APPDATA%\Claude\claude_desktop_config.json`. For Cursor, use `.cursor/mcp.json` in your project or `~/.cursor/mcp.json` for all projects. Restart the client after editing its configuration.

```json
{
  "mcpServers": {
    "oaos-desktop": {
      "command": "C:\\Tools\\oaos-windows-mcp.exe",
      "args": ["--tools", "desktop_list_windows,desktop_snapshot,desktop_find", "--audit-log", "C:\\Users\\admin\\AppData\\Local\\OpenAdminOS\\logs\\claude.jsonl"]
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

The native frame and Stop control appear when the helper sends input to a window. Standalone mode also blocks windows belonging to the helper's ancestor MCP client processes so an agent cannot approve its own permission prompts. Physical input, Stop, screen lock, or target closure pauses further input. If `desktop_focus` is enabled, unlock the screen and confirm with the user before using it to resume. Browser windows are blocked in standalone mode. Open installers and executables manually.

## OpenAdminOS host protocol

OpenAdminOS starts the helper with `--host`. Each line is a UTF-8 JSON object. The first line is an OpenAdminOS hello, before JSON-RPC requests:

```json
{"oaos":"hello","nonce":"<32 random bytes, unpadded base64url>","blockedApps":["sample.exe"],"parentPid":1234}
```

The parent sends JSON-RPC 2.0 `initialize` with MCP version `2025-06-18`, then `notifications/initialized`, then `tools/list`. The latter returns descriptions and argument schemas. Each tool call sends `params.name`, `params.arguments` and `params._meta.oaosNonce`. The helper checks the nonce on every call. Read results use an object in `result.structuredContent` with ordinary MCP text content. For captures the text is a short status message and the PNG is present once in structured content. Replies carry the request ID. Errors use `error.code`, a recovery step in `error.message`, and a stable refusal name in `error.data.code`.

The parent can show the frame and pill with `notifications/oaos/overlay` and `params.windowId`, remove them with `notifications/oaos/overlay-clear`, or end the helper with `notifications/oaos/stop`. Closing stdin or the parent process also ends the helper. Electron uses the nonce-protected `oaos/review-pending` request with a Boolean `pending` to suspend native input during a local review. On launch it can supply `expectedImage` inside the private tool metadata to verify the app identity again before activation. Output on stderr is reserved for startup and transport diagnostics. The helper sends these `notifications/oaos/event` notifications:

| `params.type` | Other fields |
| --- | --- |
| `real-input` | `device` is `keyboard` or `mouse`. No keys or coordinates. |
| `session-locked` | None. |
| `target-closed` | `windowId` for the overlay target. |
| `overlay-stop` | None. |
| `log` | `level: "error"`, stable `code`, and recovery `message`. |

Physical input outside OpenAdminOS is reported once when it interrupts an overlay target. Without an overlay target, reports are limited to once per 500 ms. The helper suspends input during a local review and ignores review input and input while OpenAdminOS has focus. Mouse motion under 3 pixels is ignored. Injected input is ignored by both hooks. The frame follows the target. The pill sits on the target monitor and pressing Stop removes the overlay and suspends input. Physical input with an active target, lock, and target closure also suspend subsequent input for the rest of the host session.

## Tools and results

Window IDs are opaque and local to the helper process. Element IDs are numbers from the latest snapshot or find response and become stale when another snapshot replaces it or a mutation succeeds. Window and element bounds use desktop pixel coordinates. `desktop_find` returns the same shape as snapshot and uses a case-insensitive substring on name and value and an exact role match.

| Tool | Arguments | Structured content |
| --- | --- | --- |
| `desktop_list_windows` | None | `{windows}` with ID, title, app display name when available, process image, elevation, bounds, and availability. |
| `desktop_snapshot` | `windowId` | `{windowId, elements, truncated}`. Elements carry ID, optional parent ID, role, name, optional value, states, bounds, secure flag, and the filename, extension, item type and file kind of resolved Explorer items. |
| `desktop_find` | `windowId`, optional `text`, `role` | Fresh snapshot filtered to matching elements. |
| `desktop_capture` | `windowId`, optional numeric `outline` | `{mimeType: "image/png", png, width, height}` with standard base64. |
| `desktop_focus` | `windowId` | `{ok: true}`. |
| `desktop_invoke` | `windowId`, `elementId` | `{ok: true}`. |
| `desktop_type` | `windowId`, `elementId`, `text` | `{ok: true}`. A direct value set also returns `caret: "end"` if the caret moved to the end or `caret: "unchanged"` if the move was unsupported or failed. |
| `desktop_key` | `windowId`, `key` | `{ok: true}`. |
| `desktop_scroll` | `windowId`, optional `elementId`, `direction` | `{ok: true}`. Directions are up, down, left, and right. |
| `desktop_list_apps` | None | `{apps}` with `appId`, `name` and `image`. |
| `desktop_launch` | `appId` from AppsFolder | `{ok: true}`. |

The helper bounds request lines, result sizes, snapshot depth and count, field lengths, fallback typing, and capture dimensions. It currently omits optional signer information. The snapshot uses UI Automation control view and skips providers owned by another process. It preserves tree order and parent IDs. Selected, expanded, and toggled states are present when the corresponding UI Automation pattern has a Boolean state.

Capture uses `PrintWindow` with `PW_RENDERFULLCONTENT`, then scales the window-only bitmap to at most 1,600 pixels on the long edge. Windows.Graphics.Capture requires WinRT projections outside the dependency budget. Minimized windows and windows that cannot render into the bitmap return a capture refusal.

## Refusals

The block list covers shells, scripting hosts, administration consoles, security and consent windows, IDEs, password managers, and OpenAdminOS and its descendants, with an exception to the ancestry rule only for apps this helper started with `desktop_launch` and their descendants. Browsers are blocked. IT can add other process image names. Blocked and elevated windows appear as “Not available”. A failed process or token query makes the target unavailable. The helper will never ask for elevation.

For input, bring the window forward, take a fresh snapshot, and use the element ID from that snapshot. The helper checks window identity, foreground, and element bounds before acting. It refuses password fields, covered targets for pointer fallbacks, and keys with physically held modifiers. Input is restricted to Enter, Tab, Shift+Tab, Escape, Left, Right, Up, Down, Home, End, PageUp, PageDown, Space, Delete, and Backspace. Type accepts plain text. File Explorer opens resolved folders, allowlisted documents, and allowlisted images with host approval. For ZIPs, the helper lists entries without extracting them. The host requires typed confirmation for executables and installers. The helper checks names and types against the active Shell view even when extensions are hidden. It refuses scripts, shortcuts and unresolved items. Enter and Space require one focused item that passes the same check. Delete and Backspace require manual input. Explorer typing also requires manual input because the Search and Address controls expose the same edit ID and class. The helper has no shell, file, registry, process-control, or clipboard tools.

Start-menu entries come from AppsFolder. A classic shortcut needs an identifiable local executable and may carry no arguments. A packaged app needs a resolvable manifest executable. Windows can refuse activation for entries it cannot launch by AppUserModelID. Open those entries from Start and list windows.
