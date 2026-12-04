import { useState } from "react";
import type { AccessRow, RbacAudit } from "../../../../agents/intune-rbac-auditor/access.mjs";
import {
  OutputDataTable, OutputFilterSelect, OutputPane, OutputPaneSection,
  OutputPaneToolbar, OutputSummaryGrid, OutputSummaryTile, type OutputTableColumn,
} from "./OutputPane";
import { Pill } from "./Pill";

const buckets = {
  "entra-bypass": "Entra bypass",
  "direct-intune": "Direct Intune",
  "scope-merge": "Possible scope merge",
  escalation: "Indirect access",
  "non-human": "Application access",
};

const itemTitleClass = "text-xs font-medium";
const tablePillClass = "!h-auto min-h-[22px]";

const assignments: Record<string, string> = {
  direct: "Direct", group: "Group", pimEligible: "PIM eligible", pimActive: "PIM active",
};

const actionOptions = [
  { value: "destructive", label: "Wipe, Retire or Delete" },
  { value: "wipe", label: "Wipe" },
  { value: "retire", label: "Retire" },
  { value: "delete", label: "Delete" },
  { value: "freshStart", label: "Fresh Start" },
];

function PrincipalName({ principal, breakGlass }: Pick<AccessRow, "principal" | "breakGlass">) {
  return (
    <div className="min-w-[9rem] [overflow-wrap:anywhere]">
      <div>{principal.displayName}</div>
      {(principal.upn || principal.appId) && (
        <div className="text-xs text-[var(--color-text-muted)]">{principal.upn ?? principal.appId}</div>
      )}
      {breakGlass && <Pill>Break-glass</Pill>}
    </div>
  );
}

const activityLabels: Record<string, string> = {
  "active within window": "Active within window",
  dormant: "Dormant",
  unknown: "Unknown",
};

const maaLabels: Record<string, string> = {
  "approval required": "Approval required",
  "not covered": "Not covered",
  "excluded app": "Excluded app",
  "app exclusion unknown": "App exclusion unknown",
  unknown: "Unknown",
};

function Activity({ activity }: Pick<AccessRow, "activity">) {
  return (
    <div className="min-w-[7rem]">
      <div>{activityLabels[activity.status] ?? activity.status}</div>
      <div className="text-xs text-[var(--color-text-muted)]">{activity.source}</div>
    </div>
  );
}

function accessColumns(action: string): OutputTableColumn<AccessRow>[] {
  return [
    { id: "principal", header: "Principal", render: row => <PrincipalName {...row} /> },
    { id: "path", header: "Path", render: row => <Pill className={tablePillClass}>{buckets[row.bucket]}</Pill> },
    { id: "via", header: "Via", render: row => <div className="min-w-[8rem] [overflow-wrap:anywhere]">{row.path.join(" → ")}</div> },
    { id: "assignment", header: "Assignment", render: row => assignments[row.assignmentMode] ?? row.assignmentMode },
    { id: "activity", header: "Activity", render: row => <Activity {...row} /> },
    { id: "maa", header: "MAA", render: row => {
      const byAction = row.maaByAction;
      const outcomes = action === "destructive"
        ? [byAction?.wipe, byAction?.retire, byAction?.delete]
        : [byAction?.[action as keyof typeof byAction]];
      const distinct = [...new Set(outcomes.filter((status): status is string => !!status))];
      const statuses = distinct.length ? distinct : row.maa.split(", ");
      return <Pill className={tablePillClass}>{statuses.map(status => maaLabels[status] ?? status).join(", ")}</Pill>;
    } },
  ];
}

const adminColumns: OutputTableColumn<RbacAudit["activeAdmins"][number]>[] = [
  { id: "principal", header: "Principal", render: row => <PrincipalName {...row} /> },
  { id: "roles", header: "Roles", render: row => row.roles.join(", ") },
  { id: "assignment", header: "Assignment", render: row => row.assignmentModes.map(mode => assignments[mode] ?? mode).join(", ") },
  { id: "activity", header: "Activity", render: row => <Activity {...row} /> },
];

export function isRbacAudit(value: unknown): value is RbacAudit {
  if (!value || typeof value !== "object") return false;
  const audit = value as Partial<RbacAudit>;
  return audit.kind === "intune-rbac-audit" && audit.version === 1 && !!audit.summary && !!audit.access &&
    Array.isArray(audit.targets) && Array.isArray(audit.coverageGaps) &&
    Array.isArray(audit.activeAdmins) && Array.isArray(audit.attackPaths) && Array.isArray(audit.hardeningPlan);
}

export function RbacAuditResult({ audit, onHardeningStep }: { audit: RbacAudit; onHardeningStep?: (step: string) => void }) {
  const [target, setTarget] = useState(audit.selectedTarget);
  const [action, setAction] = useState("destructive");
  const rows = (audit.access[target] ?? []).filter(row => row.actions.some(value =>
    action === "destructive" ? audit.defaultActions.includes(value) : value === action));

  return (
    <OutputPane title="Intune RBAC audit" className="min-w-0 overflow-hidden">
      <div className="min-w-0 space-y-3 p-3">
        <OutputSummaryGrid className="!gap-px overflow-hidden rounded-lg bg-[var(--color-border-soft)]">
          <OutputSummaryTile label="Principals with a server wipe path" value={audit.summary.serverWipePrincipals} />
          <OutputSummaryTile label="Critical attack paths" value={audit.summary.criticalPaths} />
          <OutputSummaryTile label="Multi Admin Approval" value={audit.summary.maa} />
          <OutputSummaryTile label="Coverage gaps" value={audit.summary.coverageGaps} />
        </OutputSummaryGrid>
        {audit.coverageGaps.map((gap, index) => (
          <div key={index} className="flex items-start gap-2 rounded border border-[var(--color-border-soft)] px-2 py-1.5 text-xs text-[var(--color-text-soft)]">
            <Pill tone="warning" className="shrink-0">Coverage gap</Pill>
            <p className="min-w-0 break-words font-normal [text-wrap:pretty]">
              <span>{gap.source} not fully checked.</span> {gap.reason}. {gap.recovery}
            </p>
          </div>
        ))}
        <OutputPaneSection title="Who can wipe" className="min-w-0 overflow-hidden">
          <OutputPaneToolbar>
            <OutputFilterSelect label="Target" value={target} onChange={setTarget}
              options={audit.targets.map(entry => ({ value: entry.id, label: entry.label }))} />
            <OutputFilterSelect label="Action" value={action} onChange={setAction} options={actionOptions} />
          </OutputPaneToolbar>
          <p className="px-3 py-2 text-xs font-normal [text-wrap:pretty] text-[var(--color-text-muted)]">
            Approval required means a policy covers the action. Global Administrators and Intune Administrators can still change approver groups.
          </p>
          <OutputDataTable rows={rows} columns={accessColumns(action)} minWidthClassName="min-w-[48rem]"
            tableClassName="!text-xs [&_td]:!py-1.5" getRowId={(_row, index) => String(index)}
            emptyMessage="No paths found for this target and action in the collected evidence." />
        </OutputPaneSection>
        <OutputPaneSection title="Active admins" subtitle={`Activity window: ${audit.activityWindowDays} days`} className="min-w-0 overflow-hidden">
          <OutputDataTable rows={audit.activeAdmins} columns={adminColumns} getRowId={row => row.principal.id}
            emptyMessage="No admin assignments found in the collected evidence." />
        </OutputPaneSection>
        <OutputPaneSection title="Attack paths" className="min-w-0 overflow-hidden">
          {audit.attackPaths.length ? (
            <ul className="divide-y divide-[var(--color-border-soft)]">
              {audit.attackPaths.map((path, index) => (
                <li key={index} className="break-words p-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <Pill className="capitalize" tone={path.severity === "critical" ? "danger" : path.severity === "high" ? "warning" : "default"}>
                      {path.severity}
                    </Pill>
                    <span className={itemTitleClass}>{path.principal.displayName}</span>
                  </div>
                  <p className="mt-1 font-normal [text-wrap:pretty]">{path.path.join(" → ")}</p>
                  <p className="mt-1 font-normal [text-wrap:pretty] text-[var(--color-text-muted)]">{path.mitigation}</p>
                </li>
              ))}
            </ul>
          ) : <p className="p-3 text-sm font-normal [text-wrap:pretty]">No indirect paths found in the collected evidence.</p>}
        </OutputPaneSection>
        <OutputPaneSection title="Hardening plan" className="min-w-0 overflow-hidden">
          <ol className="divide-y divide-[var(--color-border-soft)]">
            {audit.hardeningPlan.map(step => (
              <li key={step.id} className="break-words p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={itemTitleClass}>{step.title}</span>
                  <Pill>{step.automatable ? "Automatable" : "Manual only"}</Pill>
                </div>
                <p className="mt-1 font-normal [text-wrap:pretty] text-[var(--color-text-muted)]">{step.detail}</p>
                {step.automatable && onHardeningStep ? (
                  <button type="button" className="mt-2 text-sm text-[var(--color-accent)] underline"
                    onClick={() => onHardeningStep(step.id)}>Open hardener</button>
                ) : null}
              </li>
            ))}
          </ol>
        </OutputPaneSection>
      </div>
    </OutputPane>
  );
}
