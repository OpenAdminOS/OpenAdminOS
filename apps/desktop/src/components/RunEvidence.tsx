import type { RunEvidencePreview, RunEvidenceSelection, RunRecord } from "@openadminos/agent-sdk";
import { Button } from "./Button";

export type RunAttachment = { preview: RunEvidencePreview; selection: RunEvidenceSelection };

export function inactiveDeviceCount(run: RunRecord): number | undefined {
  const result = run.result as { inactiveCounts?: Record<string, unknown>; buckets?: Record<string, unknown> } | undefined;
  const bands = ["warn", "stale", "retire"];
  const buckets = bands.map(band => result?.buckets?.[band]);
  if (buckets.every(Array.isArray)) return buckets.reduce((sum, rows) => sum + rows.length, 0);
  const counts = bands.map(band => result?.inactiveCounts?.[band]);
  if (counts.every((n): n is number => Number.isSafeInteger(n))) return counts.reduce((sum, n) => sum + n, 0);
}

export function RunEvidenceAction({ run, disabled, allowSummary, onSelect }: {
  run: RunRecord | undefined; disabled: boolean; allowSummary?: boolean; onSelect: () => void;
}) {
  if (!run?.chatSource || run.status !== "completed" || run.dryRun) return null;
  const devices = run.agentSlug === "find-inactive-devices";
  if (!devices && !allowSummary) return null;
  const total = devices ? inactiveDeviceCount(run) : undefined;
  return <>
    {total !== 0 && <Button type="button" variant="secondary" size="sm" disabled={disabled} onClick={onSelect}>Ask about this result</Button>}
    {total !== undefined && <span className="text-xs text-[var(--color-text-muted)]">{total} inactive {total === 1 ? "device" : "devices"}</span>}
  </>;
}

export function RunEvidencePanel({ value: { preview, selection }, organization, destination, locked, onChange, onAsk }: {
  value: RunAttachment; organization: string; destination: string; locked: boolean;
  onChange: (selection: RunEvidenceSelection | null) => void;
  onAsk?: (question: string) => void;
}) {
  const keys = selection.rowIds;
  const { summary } = preview;
  const checkbox = (key: string, label: string) => (
    <input type="checkbox" aria-label={label} disabled={locked} checked={keys.includes(key)} onChange={event => {
      const rowIds = event.target.checked ? [...keys, key] : keys.filter(id => id !== key);
      onChange({ ...selection, rowIds });
    }} />
  );
  return <section aria-label="Run evidence" className="mb-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3 text-xs">
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0">
        <strong className="text-sm font-medium">{summary?.title ?? "Find inactive devices"} · {keys.length} of {preview.total} selected</strong>
        <div className="break-words text-[var(--color-text-soft)]">{organization} · {destination} · This question only</div>
      </div>
      <Button type="button" size="sm" variant="secondary" disabled={locked} onClick={() => onChange(null)}>Remove</Button>
    </div>
    <div className="my-1 break-words text-[var(--color-text-muted)]">Run {preview.runId} · {new Date(preview.finishedAt).toLocaleString()}{preview.thresholds && " · " + preview.thresholds}</div>
    {summary && <p className="text-[var(--color-text-soft)]">Choose which counts to include. This attachment excludes account names and IDs.</p>}
    {preview.omitted > 0 && <p className="text-[var(--color-warning)]">{preview.omitted} rows omitted from the preview. Only selected rows can be used.</p>}
    <div className="max-h-32 overflow-auto">
      {summary ? summary.fields.map(field => <label key={field.key} className="flex cursor-pointer items-center gap-2 py-1">
        {checkbox(field.key, field.label + " " + field.value)}
        <span className="min-w-0 flex-1 break-words">{field.label}</span>
        <span className="font-medium tabular-nums">{field.value}</span>
      </label>) : preview.rows.map(row => <label key={row.key} className="flex cursor-pointer items-center gap-2 py-1">
        {checkbox(row.key, row.device + " " + row.ownership + " Last sync " + row.lastSync)}
        <span className="min-w-0 flex-1 break-words">{row.device}</span><span>{row.ownership}</span>
        <span className="text-[var(--color-text-muted)]">Last sync {row.lastSync}</span>
      </label>)}
    </div>
    {summary && keys.length === 0 && <p role="status" className="text-[var(--color-warning)]">Select at least one count or remove the result.</p>}
    {summary && onAsk && <div role="group" aria-label="Draft a question" className="mt-2 flex flex-wrap gap-2">
      {[/\bMFA\b/i.test(summary.title) ? "Which accounts should I prioritize?" : "What should I check first?",
        "What can these counts tell me?"].map(question => (
        <Button key={question} type="button" size="sm" variant="secondary" disabled={locked || !keys.length}
          onClick={() => onAsk(question)}>{question}</Button>
      ))}
    </div>}
  </section>;
}
