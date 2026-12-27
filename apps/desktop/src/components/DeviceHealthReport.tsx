import { useState } from "react";
import type { DeviceHealthResult } from "../shared/openAdminOS";
import { OutputDataTable, OutputJsonBlock, OutputSummaryTile } from "./OutputPane";
import { RunSection } from "./RunSection";
import { Button } from "./ui";

export function isDeviceHealthResult(value: unknown): value is DeviceHealthResult {
  if (!value || typeof value !== "object") return false;
  const result = value as Partial<DeviceHealthResult>;
  const { staleSync: sync, compliance, total } = result;
  const count = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
  if (result.kind !== "intune-device-health" || typeof result.sample !== "boolean" ||
      typeof result.asOf !== "string" || !Number.isFinite(Date.parse(result.asOf)) || !count(total) ||
      typeof result.interpretation !== "string" || (!sync && !compliance)) return false;
  if (sync && (!Array.isArray(sync.devices) || !count(sync.days) || !sync.days || sync.days > 3650 ||
      sync.stale !== sync.devices.length || !count(sync.unknown) || sync.stale + sync.unknown > total ||
      !sync.devices.every(row => row && typeof row.id === "string" && typeof row.deviceName === "string" &&
        typeof row.lastSyncDateTime === "string" && Number.isFinite(Date.parse(row.lastSyncDateTime))))) return false;
  if (compliance && (typeof compliance !== "object" || Array.isArray(compliance) ||
      !Object.entries(compliance).every(([state, n]) => Object.hasOwn(labels, state) && count(n)) ||
      Object.values(compliance).reduce((sum, n) => sum + n, 0) !== total)) return false;
  return true;
}

const labels: Record<string, string> = {
  compliant: "Compliant", noncompliant: "Noncompliant", inGracePeriod: "In grace period",
  configManager: "Configuration Manager", conflict: "Conflict", unknown: "Unknown", error: "Error",
};

export function DeviceHealthReport({ result, question }: { result: DeviceHealthResult; question: unknown }) {
  const [offset, setOffset] = useState(0);
  const [raw, setRaw] = useState(false);
  const { total, sample, staleSync: sync, compliance, asOf } = result;
  const pageSize = 25;
  const page = sync?.devices.slice(offset, offset + pageSize);
  return (
    <RunSection title={sample ? "Sample device health" : "Intune device health"}
      meta={new Date(asOf).toLocaleString()}
      actions={<Button variant="ghost" size="sm" aria-expanded={raw} onClick={() => setRaw(!raw)}>
        {raw ? "Hide raw" : "Show raw"}
      </Button>}>
      <div className="space-y-4 text-sm">
        {typeof question === "string" && <p className="break-words text-[var(--color-text-soft)]">{question}</p>}
        <div className="grid gap-2 sm:grid-cols-3">
          <OutputSummaryTile label={sample ? "Sample devices" : "Managed devices"} value={total} />
          {sync && <>
            <OutputSummaryTile label={`No sync for ${sync.days} ${sync.days === 1 ? "day" : "days"}`}
              value={sync.stale} tone={sync.stale ? "warning" : "default"} />
            <OutputSummaryTile label="Unknown sync time" value={sync.unknown} />
          </>}
        </div>
        {!total && <p>No devices were returned for this check.</p>}
        {compliance && total > 0 && <div>
          <h3 className="mb-2 font-medium">Compliance breakdown</h3>
          <dl className="space-y-2">
            {Object.entries(compliance).sort((a, b) => b[1] - a[1]).map(([state, count]) => (
              <div key={state} className="grid grid-cols-[minmax(8rem,1fr)_2fr_auto] items-center gap-3">
                <dt>{labels[state] ?? state}</dt>
                <dd className="col-span-2 flex items-center gap-3 tabular-nums">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--color-bg)]" aria-hidden="true">
                    <div className="h-full rounded-full" style={{
                      background: state === "compliant" ? "var(--color-success)" : state === "noncompliant" ? "var(--color-warning)" : "var(--color-text-muted)",
                      width: count / total * 100 + "%",
                    }} />
                  </div>
                  <span className="min-w-10 text-right">{count.toLocaleString()}</span>
                </dd>
              </div>
            ))}
          </dl>
        </div>}
        {sync && page && total > 0 && <div>
          <h3 className="mb-2 font-medium">Devices past the sync threshold</h3>
          {page.length ? <OutputDataTable rows={page} getRowId={(device, index) => device.id + index}
            columns={[
              { id: "name", header: "Device", render: row => <bdi>{row.deviceName || row.id}</bdi> },
              { id: "lastSync", header: "Last sync", render: row => new Date(row.lastSyncDateTime).toLocaleString() },
            ]} /> : <p>No known sync times matched this threshold.</p>}
          {sync.stale > pageSize && <div className="mt-2 flex items-center justify-end gap-2">
            <span aria-live="polite">{offset + 1}–{offset + page.length} of {sync.stale}</span>
            <Button size="sm" disabled={!offset} onClick={() => setOffset(offset - pageSize)}>Previous</Button>
            <Button size="sm" disabled={offset + pageSize >= sync.stale} onClick={() => setOffset(offset + pageSize)}>Next</Button>
          </div>}
        </div>}
        <div className="border-t border-[var(--color-border-soft)] pt-3">
          <h3 className="mb-1 font-medium">Suggested next check</h3>
          <p className="whitespace-pre-wrap break-words leading-relaxed text-[var(--color-text-soft)]">{result.interpretation}</p>
        </div>
        {raw && <OutputJsonBlock value={result} />}
      </div>
    </RunSection>
  );
}
