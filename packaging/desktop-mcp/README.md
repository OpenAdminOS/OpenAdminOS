# Standalone desktop MCP helpers

Run the extracted binary as a local stdio server from your MCP client. On
Windows use `oaos-windows-mcp.exe`. On macOS 14 or later use
`oaos-macos-mcp`. Set `OAOS_MCP_TOOLS` to an explicit list of permitted tools
and `OAOS_MCP_AUDIT_LOG` to a writable local JSONL file. The Claude Desktop
bundle requires both fields. Optional `OAOS_MCP_EXCLUDE_TOOLS` removes tools
from that list. Startup fails if no tools remain or the audit file cannot be
opened. An audit failure during a call withholds the result and blocks further
calls until restart. Check the target before retrying an action.

For read-only window inspection, pass these arguments with your own audit path.

```text
--tools desktop_list_windows,desktop_snapshot,desktop_find --audit-log /path/to/desktop-mcp.jsonl
```

The client controls approvals and where it sends tool results. Run the binary
with `--help` to see all options.

## Snapshots and find

`desktop_snapshot` defaults to a full tree. To enable diffs, first call it with
`mode: "auto"` or `mode: "diff"` and keep the returned `snapshotId` and
`elements`. Pass that ID as `baseSnapshotId` on the next call for the same
window. The helper keeps one baseline. It returns a full tree if the base is
unavailable, or if `auto` finds the diff costs more than the full tree.

To apply a `diff`, truncate or extend the previous array to `elementCount`,
add `idOffset` to each retained element ID and parent ID, then replace or fill
each zero-based index in `patches` with its supplied `element`. Use the latest
IDs for subsequent actions, even when the diff has no patches.

Full snapshots and `desktop_find` accept `parentElementId` from the latest
read and `maxDepth` from 1 to 12, relative to the selected root. Find matches
`text` against names and values and `role` exactly, with case-insensitive
comparison. Set `match` to `contains` (default), `exact`, or `regex`.
`timeoutMs` sets a search budget of 1–3,000 ms. Regex searches default to a
2,000 ms budget.

## Wait, select and replace text

- `desktop_wait` takes `windowId` and at least one of `text` or `role`.
  It defaults to `condition: "present"` and a 2,000 ms budget. Use
  `condition: "absent"` to wait for no matches, and `timeoutMs` for a budget
  from 1 to 3,000 ms. Absence requires a complete read. A successful response
  uses the snapshot shape and includes fresh IDs for any matches.
- `desktop_select` takes a `windowId` and an `elementId` from the latest
  read. It uses the app's accessibility selection control, reports success
  only if the app confirms selection and excludes File Explorer and Finder.
- `desktop_type` accepts `clearFirst: true` to replace the entire value of
  a non-secure editable field. The helper uses a single native value write and
  verifies the readback. Unsupported controls are refused before input.

## Text, tables and OCR

`desktop_read` reads accessibility text from a listed window or the subtree
identified by `parentElementId` in the latest snapshot. Use `source: "article"`
to return the first accessible document inside that scope, including browser
content when the browser exposes it to accessibility. Use `source: "ocr"` for
on-device recognition of the window. macOS uses Apple Vision. The portable
Windows helper uses Tesseract OCR from its default Program Files installation.
A Windows helper with package identity can also use Windows OCR. OCR
requires the existing capture permissions and a secure-window check. It
returns text only. In OpenAdminOS, OCR is available in Chat with a local model
and shares the image capture limit of one window per 10 seconds and 20 per session.
Standalone clients receive the text and control where they send it.

`desktop_read_table` takes `windowId` and an `elementId` from the latest
snapshot. The app must expose a native table or grid. Results contain up to 12
rows and 8 cells per row. Masked cells return null, and `truncated` indicates
that data exceeded the read limits.

## Dry-run artifacts

The manually dispatched **Standalone desktop MCP release dry run** workflow
builds Windows x64, Windows ARM64 and universal macOS helpers. With signing
configured, it signs Windows executables and signs and notarizes the macOS
executable. The `allow_unsigned` input permits packaging validation when
signing credentials are unavailable. The workflow smoke tests the final
executables after that step, including both slices of the universal macOS helper.

The workflow artifact includes an `assets/` directory with a portable ZIP
for each Windows architecture, a universal macOS `.tar.gz` for Intel and
Apple Silicon, one Claude Desktop `.mcpb` per build, and `SHA256SUMS.txt`.
Select the corresponding CPU architecture when installing a Windows bundle.
From the assets directory, verify all six packages with
`sha256sum -c SHA256SUMS.txt` or `shasum -a 256 -c SHA256SUMS.txt` on macOS.

The `channels/` directory contains:

- Three winget 1.6 manifests for the x64 and ARM64 portable ZIPs.
- A Homebrew formula for the universal archive, requiring macOS Sonoma or later.
- MCP Registry `server.json` with stdio MCPB packages and portable archive
  links in publisher metadata.
- `dry-run-summary.json` with archive sizes, hashes, channel file paths and verification status for each target's signature and notarization.

Channel URLs are previews for the prospective `desktop-mcp-v<version>` tag.
Channel submissions remain in dry run until a standalone release tag is cut
and a separate publication step is authorized. The workflow retains its
output as GitHub Actions artifacts.

## Local packaging

From the repository root, use Node.js 22.15 or later:

```sh
node scripts/package-desktop-mcp.mjs --check
node scripts/package-desktop-mcp.mjs --dry-run --version 0.1.0 \
  --win-x64 /path/to/x64/oaos-windows-mcp.exe \
  --win-arm64 /path/to/arm64/oaos-windows-mcp.exe \
  --macos-universal /path/to/universal/oaos-macos-mcp --out ./desktop-mcp-dry-run
```

Use a fresh output directory for each run. Optional `--repo` and `--tag`
values change the preview URLs. The packaging version stamps the artifact names
and manifests and must match both native `CliOptions` declarations and the
checked-in templates. The workflow passes verified signing outcomes to the
packager. Local packaging records them as unverified by default.


Window captures can include a region using `x`, `y`, `width` and `height`,
measured from the upper-left of the window in Windows pixels or macOS points.
The region must fit inside the window. An optional `outline` uses an element ID
from the latest snapshot. `desktop_batch` can return distinct `snapshot`, `text`,
and `dialog` views from one accessibility read. Each view also requires its
individual tool to be enabled (`desktop_snapshot`, `desktop_read` or
`desktop_file_dialog`, respectively). `desktop_file_dialog` reports
recognized native dialog markers and whether the scan was truncated. For a
separate dialog, pass the dialog's own ID from `desktop_list_windows`. For an
attached macOS sheet, pass its host window ID. Use a fresh snapshot and the
existing accessibility tools to interact with the dialog. `desktop_list_processes`
returns IDs, application identifiers and window counts for available visible windows.

`desktop_shortcut` supports `find` and `select-all` in the focused window.
On macOS, use the app’s menu if the current layout does not expose a unique,
consistent mapping for that shortcut.
Set `OAOS_MCP_ALLOW_CLIPBOARD=1` for the standalone helper to enable
`desktop_clipboard`. Clipboard access supports plain text only, up to 2,000 UTF-16
code units. A write replaces the clipboard contents.
