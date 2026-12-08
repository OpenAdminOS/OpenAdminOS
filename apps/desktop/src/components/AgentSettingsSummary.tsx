import { useEffect, useMemo, useState } from "react";
import { Button, Section } from "./ui";
import { effectiveAgentSettings, matchesSetting, settingValues, type AgentSummary, type RunRecord, type TemplateSetting } from "../shared/openAdminOS";

export function hasCurrentDryRun(runs: RunRecord[], agent: AgentSummary, fields: TemplateSetting[], tenantId?: string) {
  const values = JSON.stringify(effectiveAgentSettings(fields, agent.settings));
  return runs.some(run => run.agentSlug === agent.slug && run.tenantId === tenantId &&
    run.dryRun && (run.status === "planned" || run.status === "completed") && !!run.inputSettings &&
    JSON.stringify(effectiveAgentSettings(fields, run.inputSettings)) === values);
}

export function AgentSettingsSummary({ agent, fields, tenantId, onEdit }: {
  agent: AgentSummary;
  fields: TemplateSetting[];
  tenantId: string | null;
  onEdit: () => void;
}) {
  const values = useMemo(() => effectiveAgentSettings(fields, agent.settings), [fields, agent.settings]);
  const [resolved, setResolved] = useState<{ tenantId: string; names: Record<string, Record<string, string>> }>();
  useEffect(() => {
    const search = window.openAdminOS?.searchDirectory;
    if (!search || !tenantId) return;
    let cancelled = false;
    void Promise.all(fields.filter(field => field.picker && (!field.showWhen || matchesSetting(field.showWhen, values)))
      .map(async field => {
        const ids = settingValues(values[field.id]);
        if (!ids.length) return [field.id, {}] as const;
        const result = await search(agent.slug, field.id, tenantId, "", ids.slice(0, 40)).catch(() => null);
        return [field.id, Object.fromEntries(result?.status === "ok" ? result.items.map(item => [item.id, item.label]) : [])] as const;
      }))
      .then(names => { if (!cancelled) setResolved({ tenantId, names: Object.fromEntries(names) }); });
    return () => { cancelled = true; };
  }, [fields, values, tenantId, agent.slug]);

  const rows = fields.flatMap(field => {
    if (field.showWhen && !matchesSetting(field.showWhen, values)) return [];
    const raw = values[field.id] === "" && field.options && (field.required || field.requiredWhen) ? field.default : values[field.id];
    const strings = settingValues(raw);
    const names = resolved?.tenantId === tenantId ? resolved.names[field.id] : undefined;
    const value = field.options ? strings.map(id => field.options?.find(option => option.value === id)?.label ?? id).join(", ")
      : field.picker ? strings.map(id => names?.[id] ?? id).join(", ")
      : typeof raw === "boolean" ? raw ? "Enabled" : "Disabled" : String(raw ?? "");
    return value ? [{ id: field.id, label: field.label, value }] : [];
  });
  return (
    <Section title="Settings">
      <div className="flex min-w-0 items-start justify-between gap-3">
        {rows.length ? <dl className="min-w-0 space-y-1 break-words text-base">
          {rows.map(row => <div key={row.id}><dt className="inline font-medium">{row.label}</dt>{": "}
            <dd className="inline text-[var(--color-text-muted)]">{row.value}</dd>
          </div>)}
        </dl> : <p className="text-[var(--color-text-muted)]">Using default settings.</p>}
        <Button size="sm" variant="secondary" onClick={onEdit} aria-label="Edit agent settings">Edit</Button>
      </div>
    </Section>
  );
}
