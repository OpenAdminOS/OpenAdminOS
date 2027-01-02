---
title: "Device health PowerShell skill"
description: "Check Intune sync times and compliance with a local model. Try six sample devices and export the skill for another host."
---

# Device health PowerShell skill

Ask which devices stopped syncing, how many are in each compliance state, or both. A model on your computer follows `SKILL.md` to choose the checks. Two read-only PowerShell scripts calculate the results. The sample needs no Microsoft sign-in.

## Set up a Windows Surface with Ollama

1. Start [Ollama](https://ollama.com/download/windows). Use a local chat model you already have or run `ollama pull openadminos/openadmin-8b` in PowerShell.
2. Install [Docker Desktop](https://docs.docker.com/desktop/setup/install/windows-install/) in its default location. Start it with **Linux containers**.
3. In OpenAdminOS, open **Agents > PowerShell skill**. Leave **Sample devices** selected. You can inspect the instructions and scripts under **Skill files**.
4. If the image is missing, choose **Copy setup command**. Run the copied command in PowerShell once to download the pinned Microsoft image. It uses the same local Docker Desktop engine as the skill, even if your terminal normally connects to a different engine. Select **Retry check**.
5. When you see **PowerShell isolation ready**, choose **Add and review**.

On **macOS**, install Docker Desktop in Applications and use Terminal for the setup command. The image includes PowerShell on both platforms.

On **Linux**, skip Docker. Use Debian or Ubuntu with PowerShell 7.5 or later at `/opt/microsoft/powershell/7/pwsh` and bubblewrap at `/usr/bin/bwrap`. Bubblewrap needs access to unprivileged user namespaces.

## Verify the sample

In **Review run**, choose your local Ollama model, select **No sync in 30 days** and choose **Start run**. The report uses six fictional devices as of 31 January 2026.

- **Two devices match.** `LAB-KIOSK` and `LAB-TABLET` last synced at least 30 days earlier. The tablet is exactly at the cutoff.
- **One sync time is unknown.** `LAB-PHONE` has no timestamp and is excluded from the two matches.

Choose **Run again**, then **Check both** and **Start run**. The report adds a compliance breakdown. Expect three compliant devices, one noncompliant, one in its grace period and one unknown. **Show raw** reveals the JSON behind the report.

## Check Intune devices

Open **Agents > PowerShell skill > Intune devices** and choose **Add and review**. Verify the active organization. Choose **Connect Intune** if prompted and review the `DeviceManagementManagedDevices.Read.All` permission.

OpenAdminOS reads device IDs, names, last sync times and compliance states from Microsoft Graph. The scripts run without network access or Microsoft credentials. The model receives your question and aggregate results. The app keeps the device list local.

## Start from Chat

After you add each version, its command opens **Review run** with your question filled in. Choose **Start run** to proceed.

```text
/device-health-sample Which devices have not synced in 30 days?
/intune-device-health How many devices are in each compliance state?
```

## Limits and troubleshooting

- **Missing PowerShell skill button.** Open **Agents** and look for **PowerShell skill**. If the button is missing, [check for updates](../getting-started/installation.md#update-checks).
- **No on-device model is ready.** Check `ollama list` and choose **Open provider settings > Refresh providers**. Hosted models, Ollama Cloud aliases and paired computers are excluded.
- **PowerShell isolation unavailable.** Check the local Docker engine and pinned image, or the Linux paths and namespace permissions. Select **Retry check**.
- **Invalid check.** Try a preset. Use up to 500 characters and one sync threshold from 1 to 3,650 whole days.
- **Inventory too large.** Above 100,000 devices or 1,000 Graph pages, the skill stops without reporting partial counts. Review the inventory in Intune.

Runs are manual. OpenAdminOS runs only the bundled, verified skill files. You cannot import custom scripts, schedule this skill or change devices.

## Export to Claude Code or Microsoft Foundry

Choose **Export skill folder** in **Agents > PowerShell skill**. The `intune-device-health` folder includes the instructions, scripts, sample records and `references/contract.md`. It excludes questions, credentials and Intune data.

Both hosts need a PowerShell 7.5 or later runner.

- **Claude Code** can discover the folder under `.claude/skills/intune-device-health/` in a project. Allow its shell to run the scripts.
- **Microsoft Foundry** needs an agent runtime with an approved runner. Register both scripts as read-only tools. Uploading the folder alone does not provision a runner.

Start with `fixtures/devices.json` and compare the results with the sample above. Follow `references/contract.md` for JSON input and output. For live checks, review the host’s data handling rules. It must authorize its own Graph access and supply the device snapshot.
