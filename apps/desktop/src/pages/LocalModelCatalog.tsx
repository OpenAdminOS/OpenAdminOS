import { useState, type ReactNode } from "react";
import {
  assessModelFit, catalogQuantRef, localModelCatalog, modelKvBytes, modelMemoryBudgets, modelMemoryBytes,
  MODEL_MIN_CONTEXT, MODEL_RECOMMENDED_CONTEXT,
  type HardwareProfile, type LocalModelRuntime, type LocalModelSnapshot, type ModelRecommendation,
} from "@openadminos/agent-sdk";
import { Button } from "../components/ui";
import { ipcErrorMessage } from "../shared/ipc-error";
import { gb, memoryGb, modelFitLabel, speedExplanation } from "../copy/models";

const field = "h-[34px] min-w-0 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-2 text-sm text-[var(--color-text)] focus-visible:outline-[var(--color-focus)]";

export function FitDetails({ entry, hardware, runtime, measured }: {
  entry: ModelRecommendation;
  hardware: HardwareProfile;
  runtime: LocalModelRuntime;
  measured: boolean;
}) {
  const { model, quant, fit } = entry;
  const { gpu, spill } = modelMemoryBudgets(hardware);
  const max = Math.min(model.maxContext, runtime === "ollama" ? model.ollamaContextPin ?? Infinity : Infinity);
  const contexts = [...new Set([MODEL_MIN_CONTEXT, Math.min(max, MODEL_RECOMMENDED_CONTEXT)])].filter(n => n <= max);
  return (
    <details className="text-[var(--color-text-muted)]">
      <summary className="w-fit cursor-pointer text-[var(--color-text-soft)]">Fit details</summary>
      <div className="mt-2 space-y-1 rounded-lg bg-[var(--color-surface)] p-3">
        <p>Model limit · {max.toLocaleString("en-US")} tokens{max < model.maxContext ? " (Ollama pin)" : ""} · {model.toolCalling.nativeTemplate ? "Native tool template" : "No native tool template"}</p>
        <p>Estimated budget · {gpu === undefined ? "Unknown" : memoryGb(gpu)} {hardware.gpu.kind === "unified" ? "unified" : "GPU"}
          {hardware.gpu.kind !== "unified" ? ` + ${spill === undefined ? "unknown" : memoryGb(spill)} system RAM` : ""}</p>
        {contexts.map(context => (
          <p key={context} className="tabular-nums">
            {context.toLocaleString("en-US")} tokens · {memoryGb(modelMemoryBytes(model, quant, context))} estimated
            {" "}({memoryGb(quant.bytes)} weights + {memoryGb(modelKvBytes(model, context))} KV cache + runtime overhead)
          </p>
        ))}
        {fit.speed && !measured ? <p>{speedExplanation(fit.speed)}</p> : null}
        <p className="break-all">Download · {catalogQuantRef(quant, runtime)} · {gb(quant.downloadBytes)}</p>
      </div>
    </details>
  );
}

function CatalogSource({ snapshot, reload }: { snapshot: LocalModelSnapshot; reload: () => Promise<void> }) {
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState<string>();
  const [failure, setFailure] = useState<string>();
  const status = snapshot.catalog;
  const refresh = window.openAdminOS?.refreshLocalModelCatalog;
  async function check() {
    if (!refresh) return;
    setChecking(true);
    setFailure(undefined);
    setMessage(undefined);
    try {
      await refresh();
      await reload();
      setMessage("Catalog checked.");
    } catch (error) {
      setFailure(error instanceof Error ? ipcErrorMessage(error) : "Could not check the catalog. Check the connection and try again.");
    } finally { setChecking(false); }
  }
  return (
    <div className="mt-3 border-t border-[var(--color-border-soft)] pt-2 text-[var(--color-text-muted)]">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <span>{status?.signed ? `Signed catalog v${status.version} · valid until ${new Date(status.signed.expiresAt).toLocaleDateString()}` : "Bundled catalog"}</span>
        {status?.canRefresh && refresh ? (
          <Button size="sm" variant="ghost" disabled={checking} onClick={() => void check()}>
            {checking ? "Checking catalog…" : "Check for catalog updates"}
          </Button>
        ) : <span>Updated with OpenAdminOS</span>}
      </div>
      {status?.canRefresh ? <p>Checking contacts raw.githubusercontent.com. Searches and hardware readings stay on this device.</p> : null}
      {status?.warning ? <p role="alert">{status.warning}</p> : null}
      {message ? <p role="status">{message}</p> : null}
      {failure ? <p role="alert" className="text-[var(--color-danger)]">{failure}</p> : null}
    </div>
  );
}

export function LocalModelCatalog({ runtime, snapshot, hardware, recommended, renderRow, reload }: {
  runtime: LocalModelRuntime;
  snapshot: LocalModelSnapshot;
  hardware: HardwareProfile;
  recommended: ReadonlySet<string | undefined>;
  renderRow: (entry: ModelRecommendation) => ReactNode;
  reload: () => Promise<void>;
}) {
  const [query, setQuery] = useState("");
  const [fit, setFit] = useState("all");
  const [kind, setKind] = useState("all");
  const models = snapshot.catalog?.signed?.models ?? localModelCatalog;
  const words = query.toLowerCase().trim().split(/\s+/);
  const rows = models.flatMap(model => model.quants.flatMap(quant => {
    const ref = catalogQuantRef(quant, runtime);
    if (!ref || (quant.format === "mlx" && !hardware.appleSilicon)) return [];
    const tag = snapshot.installed[ref];
    const fit = assessModelFit(model, quant, hardware, Boolean(tag), runtime, tag?.measurement?.decodeTps, snapshot.activity[ref]);
    return [{ model, quant, fit, ref, tag }];
  }));
  const filtered = rows.filter(({ model, quant, fit: assessment, ref, tag }) => {
    const fits = assessment.rating !== "no" && !assessment.reasons.includes("memory-unknown") && !assessment.reasons.includes("disk-unknown");
    if (fit !== "all" && (fit === "fits" ? !fits : fit !== assessment.rating)) return false;
    if (kind === "installed" && !tag) return false;
    if (kind === "recommended" && !recommended.has(ref)) return false;
    if (kind === "tools" && !model.toolCalling.nativeTemplate) return false;
    if (kind === "activity" && !snapshot.activity[ref]) return false;
    const search = [model.displayName, model.id, model.family, model.licence.spdx, ref, quant.name, quant.format ?? "gguf", tag?.name].join(" ").toLowerCase();
    return words.every(word => search.includes(word));
  });
  const rank = ({ ref, fit }: typeof rows[number]) => recommended.has(ref) ? 0 : fit.rating === "well" ? 1 : fit.rating === "tight" ? 2 : 3;
  filtered.sort((a, b) => rank(a) - rank(b) || a.model.displayName.localeCompare(b.model.displayName) || a.quant.bytes - b.quant.bytes);
  const modelCount = new Set(filtered.map(row => row.model.id)).size;
  const active = query || kind !== "all" || fit !== "all";
  return (
    <>
      <CatalogSource snapshot={snapshot} reload={reload} />
      <div className="sticky top-0 z-10 mt-2 bg-[var(--color-raised)] py-2">
        <div className="flex flex-wrap gap-2">
          <input type="search" data-autofocus aria-label="Search local models" className={`${field} flex-1 basis-52`}
            placeholder="Search name, format, quantization or license" value={query} onChange={event => setQuery(event.target.value)} />
          <select aria-label="Hardware fit" className={field} value={fit} onChange={event => setFit(event.target.value)}>
            <option value="all">All ratings</option>
            <option value="fits">Fits this device</option>
            {Object.entries(modelFitLabel).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
          <select aria-label="Model filter" className={field} value={kind} onChange={event => setKind(event.target.value)}>
            <option value="all">All builds</option>
            <option value="recommended">Recommended</option>
            <option value="installed">Installed</option>
            <option value="tools">Native tools</option>
            <option value="activity">Downloads and tests</option>
          </select>
        </div>
        <div className="mt-2 flex items-center justify-between text-[var(--color-text-muted)]">
          <span role="status">{filtered.length} of {rows.length} builds · {modelCount} {modelCount === 1 ? "model" : "models"}</span>
          {active ? <button className="text-[var(--color-text-soft)] hover:underline" onClick={() => { setQuery(""); setKind("all"); setFit("all"); }}>Clear filters</button> : null}
        </div>
      </div>
      {filtered.length ? <ul>{filtered.map(renderRow)}</ul> : <p className="py-6 text-center">No matching builds. Clear filters or choose another runtime.</p>}
    </>
  );
}
