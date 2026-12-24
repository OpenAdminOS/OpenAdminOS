---
status: published
title: "How to find inactive, stale and orphaned devices in Intune"
seo_title: "Find inactive, stale and orphaned devices in Intune"
slug: "find-inactive-stale-orphaned-devices-intune"
description: "How to tell inactive, stale, orphaned and unmanaged devices apart in Intune and Entra, and how a read-only AI agent can do the first pass."
published_at: "2026-12-24"
updated_at: "2026-12-24"
primary_keyword: "find inactive devices in Intune"
secondary_keywords:
  - "stale devices in Intune"
  - "orphaned devices in Intune"
  - "unmanaged devices in Entra"
  - "Intune device cleanup rules"
  - "AI agent for Intune devices"
---

# How to find inactive, stale and orphaned devices in Intune

Compare three records for the same device: the Intune managed device (`lastSyncDateTime`), the Microsoft Entra device object (`approximateLastSignInDateTime` and `isManaged`), and the Windows Autopilot registration. A device Intune has not synced with for a long time is inactive, a registered device with an old Entra activity timestamp is stale, a record whose counterpart is gone is orphaned, and an Entra device with `isManaged` set to false is unmanaged. An AI agent can do the first pass read-only, but deleting anything should stay a separate, confirmed step.

The Microsoft behavior in this guide was checked against Microsoft Learn on 2026-12-24. Microsoft changes these pages, so re-check the numbers before you build a policy on them.

## Four terms that get mixed up

The words overlap in Microsoft's own documentation. Intune's cleanup rule page, for example, says a device that does not check in is "considered stale or inactive". The useful question is which timestamp or record you are looking at.

| Term | Where to look | What it means |
| --- | --- | --- |
| Inactive | Intune managed device, `lastSyncDateTime` | The date and time the device last completed a successful sync with Intune |
| Stale | Entra device, `approximateLastSignInDateTime` | A registered device that has not accessed any cloud apps for a timeframe you define |
| Orphaned | Intune, Entra or Autopilot | In this guide: a record whose counterpart no longer exists. Microsoft uses the word for leftover records, but it is not a status field you can filter on |
| Unmanaged | Entra device, `isManaged` | `false` means the device is not managed by a Mobile Device Management (MDM) app |

## Step 1: find inactive devices from Intune

Start with Intune, because it holds the sync time. The Graph `managedDevice` resource describes `lastSyncDateTime` as the date and time the device last completed a successful sync with Intune, and it supports `$filter` with `lt` and `gt`. A request such as `GET /deviceManagement/managedDevices?$filter=lastSyncDateTime lt 2026-09-25T00:00:00Z` lists devices that have not synced in the 90 days before 2026-12-24.

Microsoft describes the estimated maintenance check-in for all platforms as about every 8 hours, so a gap measured in weeks says something. It does not say what. The same resource carries the fields that help you decide:

- `complianceState`, for example compliant or noncompliant.
- `managedDeviceOwnerType`, which is `company`, `personal` or `unknown`.
- `operatingSystem` and `osVersion`.
- `deviceEnrollmentType`, `enrolledDateTime` and `userPrincipalName`.

A laptop that is compliant, company-owned and 40 days quiet is a different case from a personal phone that has been noncompliant for 200 days.

## Step 2: find stale devices from Entra

Microsoft defines a stale device as a device registered with Microsoft Entra ID that has not accessed any cloud apps for a specific timeframe. The property behind it is `approximateLastSignInDateTime`, also called the activity timestamp.

Three details change how you read it:

- Entra evaluates the timestamp when a Conditional Access policy requiring managed devices or approved client apps is triggered, when Windows 10 or newer devices that are Entra joined or hybrid joined are active on the network, and when Intune managed devices check in.
- It is not updated on every sign-in. If the gap between the stored value and the current value is more than 14 days (plus or minus 5 days), the stored value is replaced.
- Because of that window, Microsoft says not to treat a timestamp younger than 21 days as a stale indicator. It also warns that some active devices have a blank timestamp.

So the Entra timestamp is coarse by design. Use it to confirm a long absence, not to spot a short one.

## Step 3: find orphaned devices

Orphaned records usually appear when one system deletes or loses a device and another keeps its record. Microsoft documents three common cases.

1. **Deleted virtual machines.** When you delete VMs from Azure, the Intune admin center retains orphaned device records. Intune tries to permanently delete records for devices inactive for 60 days or more, but Microsoft states that deletion is not guaranteed at 60 days and can take longer.
2. **Autopilot out of order.** To completely remove a device from a tenant you need to delete its records in Intune, Microsoft Entra ID and Windows Autopilot. Microsoft says to delete the device from Intune before deregistering it from Autopilot, and that skipping steps or removing records out of order can result in orphaned records or unrecoverable devices.
3. **Entra objects left behind.** Devices hidden from Intune by a cleanup rule are not removed from Microsoft Entra ID, so the Entra object stays.

The method is a comparison. Intune records carry `azureADDeviceId` and Entra device objects carry `deviceId`, so the two lists can be matched. List what exists on one side and not the other. Then compare Autopilot registrations by serial number against the devices you plan to clean up; Microsoft's Entra guidance points to the `Get-MgDeviceManagementWindowsAutopilotDeviceIdentity` cmdlet for that list.

One trap on Apple devices: if you delete a device from Intune but it is still assigned to the automated device enrollment token in Apple Business, it reappears in Intune on the next full sync.

## Step 4: find unmanaged devices

Intune cannot list devices it has never managed, so this step starts in Entra. The `isManaged` property on the Entra device object is `true` if an MDM app manages the device and `false` otherwise. The Graph device resource supports `$filter` on it, and Microsoft notes that some device filters need the `ConsistencyLevel: eventual` header with `$count`.

An unmanaged result is not automatically a problem. The `trustType` value `Workplace` indicates bring-your-own personal devices, and those are often registered on purpose. The question is which unmanaged devices should have been managed, such as a corporate laptop with an Entra join and no Intune record.

## Why an old date is not a cleanup decision

Microsoft's own guidance lists the reasons to slow down:

- A device can look stale while it is not. The owner can be on vacation or on sick leave longer than your timeframe.
- If you use BitLocker, the recovery keys stored on the device object are deleted with it, and there is no way to recover them afterward.
- Windows Autopilot self-deploying deployments fail when the associated Entra device cannot be found, and Microsoft says not to delete system-managed devices such as Autopilot ones.
- If a device is under Intune or another MDM control, retire it in the management system before you disable or delete it.
- Microsoft recommends disabling a device for a grace period before deleting it, because a deletion cannot be undone.

## What Intune cleanup rules do and do not do

Intune device cleanup rules are a record-keeping tool, not a remediation. Microsoft documents them this way:

- The number of days you enter must be between 30 and 270.
- They hide devices from the Intune portal and reports, and they do not trigger any action on the device, so no wipe and no retire.
- A cleaned-up device can reappear if it checks in before its device certificate expires. After the certificate expires it needs to re-enroll.
- You can create one rule per platform. If a platform rule and an All platforms rule both exist, the one with fewer days applies.
- Preview affected devices shows which devices a rule would hide, and the Intune audit logs record the devices it hid.

Use the preview as a dry look before you commit a number.

## Using an AI agent for the first pass

The OpenAdminOS Find inactive devices agent covers Step 1. It is read-only. It reads Intune `managedDevices` with the delegated Graph permission `DeviceManagementManagedDevices.Read.All` and assigns each device to a bucket by days since `lastSyncDateTime`.

| Bucket | Default inactivity | Suggested action |
| --- | --- | --- |
| Warn | 30 to 89 days | Check in with the owner |
| Stale | 90 to 179 days | Contact the owner before any cleanup |
| Retire | 180 days or more | Review for retirement and reassignment |

The three thresholds are named settings in the agent manifest (`warnDays`, `staleDays` and `retireDays`) with these defaults. The report also breaks stale and retirement-candidate devices down by compliance state, groups warn-band devices by operating system, shows ownership for the retirement candidates and samples the oldest devices. The agent is written to treat a stale sync as an investigation signal that must be checked against ownership, enrollment type, compliance state and business context, not as approval to clean up.

Be clear about the boundary. The agent reads Intune managed devices only. It does not read Entra, so it will not show Entra activity, unmanaged devices or orphaned records. Steps 2 to 4 still need the comparison above, by script or by hand.

To run it:

1. Connect the tenant. Sign-in uses the admin's own account and delegated permissions, so access is the intersection of the consented scopes and that admin's roles.
2. Pick a model provider. The grouping runs on the device, and the selected provider writes the short report from counts, breakdowns and the oldest-device sample.
3. Run the agent and read the buckets, starting with the retire band and the compliance breakdown.

With a local model, tenant data and prompts stay on the device. With a hosted provider, that context goes to the provider you chose, and OpenAdminOS labels this before it is sent. The agent reference is at `https://docs.openadminos.com/agents/find-inactive-devices`. For the Graph model behind it, see `/blog/microsoft-graph-and-ai-agents`; for the data boundary, see `/trust-model` and `/blog/why-run-microsoft-365-ai-agents-on-your-own-device`.

## After the review: cleanup is a separate step

Cleanup is not part of the read-only agent. In OpenAdminOS it is a separate write agent, for example offboarding, and write agents always pause for a diff and a typed confirmation such as `OFFBOARD N DEVICES`. There is no setting that skips the prompt. Write permissions are requested only when a write agent runs.

Plan the order yourself, using Microsoft's guidance from above: retire in the MDM first, disable in Entra and wait out a grace period, back up BitLocker keys, and handle Autopilot registrations in the right order.

## FAQ

### How do I identify orphaned devices in Intune?

Match records across systems. Compare `azureADDeviceId` from Intune managed devices with `deviceId` on Entra device objects, and compare Autopilot registrations against the devices you intend to clean up. A record with no counterpart is a candidate. Microsoft documents leftover records after deleted virtual machines, after out-of-order Autopilot removal and after Intune-side cleanup, where the Entra object remains.

### How do I identify unmanaged devices?

Look in Entra, not Intune. Filter Entra devices on `isManaged` equal to false. Then separate the registered personal devices (`trustType` `Workplace`) from corporate devices that should have enrolled.

### What is the difference between an inactive and a stale device?

Inactive is based on the Intune sync time, `lastSyncDateTime`. Stale is based on the Entra activity timestamp, `approximateLastSignInDateTime`, which is only refreshed when the stored value is more than about 14 days old. Intune's cleanup rule documentation uses "stale or inactive" together, so check which field a report uses.

### How can I use an AI agent to find stale or inactive devices in Intune?

Run a read-only agent that reads `managedDevices`, groups them by days since the last sync and reports compliance, operating system and ownership. The OpenAdminOS Find inactive devices agent does this with one delegated read permission. It covers the Intune side only, so compare its output with Entra and Autopilot before acting.

### Will an Intune device cleanup rule wipe or retire the devices?

No. Microsoft states that cleanup rules hide device records from the Intune portal and reports and do not trigger any action on the device. A hidden device can reappear if it checks in before its certificate expires, and its Entra object is not removed.

### Does my tenant data leave my computer when I run the agent?

Only if you choose a hosted model provider. With a local model, tenant data and prompts stay on the device. With a hosted provider, the context sent for the summary goes to that provider.
