# Running Intune device health on another host

Copy the whole `intune-device-health` directory, keeping the files together. A host that understands Agent Skills can discover `SKILL.md`. It also needs permission to invoke PowerShell 7.5 or later and pass the scripts JSON. Register the two fixed scripts with the host's approved runner if needed. No Graph module is required.

For example, Claude Code can use a project skill under `.claude/skills/intune-device-health/` when its shell has access to PowerShell. In Microsoft Foundry, use an agent runtime configured with a PowerShell runner. Uploading the skill alone does not provision that runtime. Check the host's data handling rules before using live data.

## Try the included sample

From the skill directory, run these commands in PowerShell.

```powershell
Get-Content -Raw ./fixtures/devices.json | pwsh -NoLogo -NoProfile -NonInteractive -File ./scripts/stale-sync.ps1
Get-Content -Raw ./fixtures/devices.json | pwsh -NoLogo -NoProfile -NonInteractive -File ./scripts/compliance.ps1
```

The sample uses six fictional devices at 2026-01-31 12:00 UTC. At 30 days, LAB-KIOSK and LAB-TABLET match. LAB-PHONE has no sync time. Three devices are compliant, one is noncompliant, one is in grace and one has unknown compliance.

## Connect a host

The host chooses the data source. Use the fixed fixture for a sample. For live results, the authorized host reads all pages of `GET /deviceManagement/managedDevices?$select=id,deviceName,lastSyncDateTime,complianceState` with `DeviceManagementManagedDevices.Read.All` and supplies the snapshot time in UTC. Stop on any incomplete read. Keep names and IDs in the host for display.

Send each script one UTF-8 JSON object on standard input and parse one JSON object from standard output. Reject failed processes and invalid or incomplete results. The scripts need no network, environment secrets or writes. Never pass a question, shell expression, token or account information as script input.

### stale-sync

Send `asOf` as an ISO 8601 UTC timestamp ending in Z, `days` as an integer from 1 through 3650, and a `devices` array with only `lastSyncDateTime` for each row. Timestamps need seconds and a time zone. Missing, invalid, minimum and future timestamps count as unknown. The cutoff is inclusive. A day is 24 hours.

```json
{"total":6,"days":30,"stale":2,"unknown":1,"indices":[1,3]}
```

Use the zero-based indices to look up devices in the original snapshot, in input order.

### compliance

Send a `devices` array with only `complianceState` for each row. Missing or unrecognized values count as `unknown`. Only observed states appear.

```json
{"total":6,"counts":{"compliant":3,"noncompliant":1,"unknown":1,"inGracePeriod":1}}
```

## Model integration

A host can expose each check as a separate read-only tool. OpenAdminOS asks the model for a JSON plan, validates the names and arguments, then runs the matching scripts in isolation. For a combined request the plan looks like this.

```json
{"tools":[{"name":"stale-sync","days":30},{"name":"compliance"}]}
```

Only the host supplies the snapshot. Show counts from the scripts separately from the model's interpretation. Give the model aggregate results only. Keep the row mapping local.
