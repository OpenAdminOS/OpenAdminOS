import type { RunEvidencePreview, RunEvidenceSelection, RunRecord } from "@openadminos/agent-sdk";
import { Button } from "./Button";

export type DeviceAttachment = { preview: RunEvidencePreview; selection: RunEvidenceSelection };

export function RunEvidenceAction({ run, disabled, onSelect }: {
  run: RunRecord | undefined; disabled: boolean; onSelect: () => void;
}) {
  if (!run?.chatSource || run.status !== "completed" || run.agentSlug !== "find-inactive-devices" || run.dryRun) return null;
  const counts = (run.result as { inactiveCounts?: Record<string, unknown> } | undefined)?.inactiveCounts;
  const total = counts && [counts.warn, counts.stale, counts.retire].every(Number.isSafeInteger)
    ? Number(counts.warn) + Number(counts.stale) + Number(counts.retire) : undefined;
  return <>
    {total !== 0 && <Button variant="secondary" size="sm" disabled={disabled} onClick={onSelect}>Ask about this result</Button>}
    {total !== undefined && <span className="text-xs text-[var(--color-text-muted)]">{total} inactive {total === 1 ? "device" : "devices"}</span>}
  </>;
}

export function RunEvidencePanel({ value: { preview, selection }, organization, destination, locked, onChange }: {
  value: DeviceAttachment; organization: string; destination: string; locked: boolean;
  onChange: (selection: RunEvidenceSelection | null) => void;
}) {
  const keys = selection.rowIds;
  return <section aria-label="Run evidence" className="mb-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3 text-xs">
    <div className="flex items-start justify-between gap-2">
      <div>
        <strong className="text-sm font-medium">Find inactive devices · {keys.length} of {preview.total} selected</strong>
        <div className="break-words text-[var(--color-text-soft)]">{organization} · {destination} · This question only</div>
      </div>
      <Button size="sm" variant="secondary" disabled={locked} onClick={() => onChange(null)}>Remove</Button>
    </div>
    <div className="my-1 break-words text-[var(--color-text-muted)]">Run {preview.runId} · {new Date(preview.finishedAt).toLocaleString()} · {preview.thresholds}</div>
    {preview.omitted > 0 && <p className="text-[var(--color-warning)]">{preview.omitted} rows omitted from the preview. Only selected rows can be used.</p>}
    <div className="max-h-32 overflow-auto">
      {preview.rows.map(row => <label key={row.key} className="flex cursor-pointer items-center gap-2 py-1">
        <input type="checkbox" disabled={locked} checked={keys.includes(row.key)} onChange={event => {
          const rowIds = event.target.checked ? [...keys, row.key] : keys.filter(id => id !== row.key);
          onChange({ ...selection, rowIds });
        }} />
        <span className="min-w-0 flex-1 break-words">{row.device}</span><span>{row.ownership}</span>
        <span className="text-[var(--color-text-muted)]">Last sync {row.lastSync}</span>
      </label>)}
    </div>
  </section>;
}
