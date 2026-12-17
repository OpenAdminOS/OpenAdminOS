import type { ReactNode } from "react";

export function PropertyChip({ children }: { children: ReactNode }) {
  return <span className="rounded-md bg-[var(--color-hover)] px-1.5 py-0.5 text-[var(--color-text)]">{children}</span>;
}

export function PropertyPanel({ rows }: { rows: readonly (readonly [string, ReactNode])[] }) {
  return (
    <dl className="divide-y divide-[var(--color-border-soft)] rounded-lg bg-[var(--color-bg-raised)] px-3 text-[11px] leading-4">
      {rows.map(([label, value]) => (
        <div key={label} className="grid grid-cols-[78px_minmax(0,1fr)] items-baseline gap-2 py-1.5">
          <dt className="text-[var(--color-text-muted)]">{label}</dt>
          <dd className="flex min-w-0 flex-wrap items-baseline gap-1.5 text-[var(--color-text-soft)] [overflow-wrap:anywhere]">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
