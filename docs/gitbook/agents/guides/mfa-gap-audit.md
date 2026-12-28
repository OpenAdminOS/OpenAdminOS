## Show and hide account names

OpenAdminOS 0.8.1 doesn't include the account name controls. You can try them in [nightly builds](../../getting-started/installation.md#nightly-builds).

The audit requires Microsoft Entra ID P1 or P2. In **Connections**, select **Sign-in logs** and **Conditional Access and policies** for Entra. A Security Reader can read the registration report (`AuditLog.Read.All`) and the policies (`Policy.Read.All`).

The name lookup reuses `AuditLog.Read.All`. **Sign-in logs** also requests `IdentityRiskyUser.Read.All`, but this agent never reads risky users or sign-in events.

1. In **Runs**, open a completed **MFA gap audit** from this desktop. Use the same organization, account and connection you used for the audit. If the account or connection changed, run a new audit.
2. In the table of users without usable MFA, select **Show account names**. OpenAdminOS reads the current Entra registration report and matches affected accounts by object ID on this device. The **Account name** column shows the current display name or, if missing, the username.
3. Select **Hide account names** to clear the names. Leaving the result or switching organizations also clears them.

**Unavailable** means Entra returned no matching name in the current report. The account may have dropped out of the list. Check its registration in Entra before concluding that the MFA gap is resolved.

Names stay out of saved results, logs, **Show raw**, copied reports, exports and deliveries. The model receives only counts. Treat exports as sensitive because they still contain object IDs.
