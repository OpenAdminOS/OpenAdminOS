import { useCallback, useEffect, useState } from "react";
import {
  assessModelFit, findCatalogQuant, managedLockedModel, managedProviderAllowed, modelMemoryBudgets, recommendLocalModels,
  type HardwareProfile, type LocalModelActivity, type LocalModelSnapshot,
  type ManagedPolicyStatus, type ModelRecommendation, type ProviderSummary,
} from "@openadminos/agent-sdk";
import { diskGb, gb, memoryGb, modelCopy, modelFitLabel, modelFitReason, speedExplanation, tps } from "../copy/models";
import { Button } from "../components/ui";

const fitDot = {
  well: "bg-[var(--color-success)]",
  tight: "bg-[var(--color-warning)]",
  no: "bg-[var(--color-danger)]",
} as const;
const pill = "inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] px-2 py-0.5";

function DeviceDetails({ hardware }: { hardware: HardwareProfile }) {
  const { cpu, gpu, ramBytes, freeDiskBytes, ramBandwidthGBps } = hardware;
  const { gpu: gpuBudget, spill } = modelMemoryBudgets(hardware);
  const bytes = gpu.kind === "unknown" ? spill : gpuBudget;
  const facts = [
    cpu.value ?? "CPU unknown",
    ramBytes.value === undefined ? "RAM unknown" : `${memoryGb(ramBytes.value)} ${gpu.kind === "unified" ? "unified memory" : "RAM"}`,
    ...(gpu.kind === "discrete" ? [
      gpu.name ?? "GPU name unknown",
      gpu.memoryBytes.value === undefined ? "VRAM unknown" : `${memoryGb(gpu.memoryBytes.value)} VRAM`,
    ] : []),
    bytes === undefined ? "Model memory budget unknown" : `about ${memoryGb(bytes)} usable for models`,
    freeDiskBytes.value === undefined ? "Free disk space unknown" : `${diskGb(freeDiskBytes.value)} free`,
  ];
  return (
    <div className="space-y-1 text-[var(--color-text-muted)]">
      <p><span className="font-medium text-[var(--color-text-soft)]">This device</span> · {facts.join(" · ")}</p>
      {gpu.kind === "unknown" ? <p>{modelCopy.unknownGpu}</p> : null}
      <details>
        <summary className="w-fit cursor-pointer text-[var(--color-text-soft)]">{modelCopy.hardwareDetails}</summary>
        <ul className="mt-1 space-y-0.5">
          <li>CPU · {cpu.source}</li>
          <li>RAM · {ramBytes.source}</li>
          <li>Disk · {freeDiskBytes.source}</li>
          {gpu.kind !== "unified" ? <li>GPU memory · {gpu.memoryBytes.source}</li> : null}
          {gpu.cores ? <li>GPU cores · {gpu.cores.value ?? "Unknown"} · {gpu.cores.source}</li> : null}
          {gpu.kind !== "unknown" ? <li>GPU bandwidth · {gpu.bandwidthGBps.value ?? "Unknown"}{gpu.bandwidthGBps.value ? " GB/s" : ""} · {gpu.bandwidthGBps.source}</li> : null}
          {gpu.kind !== "unified" ? <li>RAM bandwidth · {ramBandwidthGBps.value ?? "Unknown"}{ramBandwidthGBps.value ? " GB/s" : ""} · {ramBandwidthGBps.source}</li> : null}
          <li>{gpu.kind === "unified" ? modelCopy.unifiedBudget : gpu.kind === "discrete" ? modelCopy.discreteBudget : modelCopy.cpuBudget}</li>
        </ul>
      </details>
    </div>
  );
}

function DownloadProgress({ progress }: { progress: Extract<LocalModelActivity, { phase: "downloading" }>["progress"] }) {
  if (!progress?.total) return <p role="status">{modelCopy.checking}</p>;
  const percent = Math.floor(progress.completed / progress.total * 100);
  return (
    <div>
      <progress className="block h-1 w-full accent-[var(--color-accent)]" aria-label="Download progress" value={progress.completed} max={progress.total} />
      <p className="mt-1 tabular-nums">
        {percent}% · {gb(progress.completed)} / {gb(progress.total)}
        {progress.bytesPerSecond ? ` · ${(progress.bytesPerSecond / 1e6).toFixed(1)} MB/s` : ""}
      </p>
    </div>
  );
}

interface Props {
  provider: ProviderSummary;
  policy: ManagedPolicyStatus | undefined;
  activeProvider: boolean;
  onSetProvider: () => Promise<void>;
  onSetModel: (model: string) => Promise<void>;
}

export function LocalModelRecommendations({ provider, policy, activeProvider, onSetProvider, onSetModel }: Props) {
  const api = window.openAdminOS;
  const [snapshot, setSnapshot] = useState<LocalModelSnapshot>();
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string>();
  const receive = useCallback((next: LocalModelSnapshot) => {
    setSnapshot((previous) => !previous || next.revision >= previous.revision ? next : previous);
  }, []);
  const run = useCallback(async (action: () => Promise<unknown>) => {
    setError(undefined);
    try {
      await action();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Check Ollama and try again.");
    }
  }, []);
  const read = useCallback((refresh = false) => run(async () => {
    setChecking(true);
    try {
      const next = await api?.getLocalModelRecommendations?.(refresh);
      if (next) receive(next);
    } finally {
      setChecking(false);
    }
  }), [api, receive, run]);

  useEffect(() => {
    if (!provider.isLocal || !api?.getLocalModelRecommendations) return;
    const unsubscribe = api.onLocalModelChange?.(receive);
    void read();
    // Refresh the installed digest while this card is open, including after an external pull.
    const interval = setInterval(() => {
      void api.getLocalModelRecommendations?.().then((next) => {
        if (next) receive(next);
      }).catch(() => setError("Ollama's installed model list could not be refreshed. Select Measure again to retry."));
    }, 20_000);
    return () => { clearInterval(interval); unsubscribe?.(); };
  }, [api, provider.isLocal, read, receive]);

  if (!provider.isLocal || !api?.getLocalModelRecommendations || !api.startLocalModelAction || !api.cancelLocalModelAction) return null;
  const { startLocalModelAction, cancelLocalModelAction } = api;
  const ollamaNotInstalled = provider.status === "not-installed" && !provider.installed;
  const providerError = error ?? (ollamaNotInstalled ? undefined : snapshot?.ollamaError);
  const hardware = snapshot?.hardware;
  const installed = snapshot?.installed ?? {};
  const measuredDecodeTps = Object.fromEntries(Object.entries(installed).map(([ref, tag]) => [ref, tag.measurement?.decodeTps]));
  const recommended = hardware ? recommendLocalModels(hardware, new Set(Object.keys(installed)), undefined, measuredDecodeTps) : [];
  const recommendedRefs = new Set(recommended.map(({ quant }) => quant.ollama));
  const other = hardware ? [...new Set([...Object.keys(installed), ...Object.keys(snapshot?.activity ?? {})])].flatMap((ref) => {
    const entry = findCatalogQuant(ref);
    if (!entry || recommendedRefs.has(ref)) return [];
    return [{ ...entry, fit: assessModelFit(entry.model, entry.quant, hardware, Boolean(installed[ref]), measuredDecodeTps[ref]) }];
  }) : [];
  const locked = managedLockedModel(policy, "ollama");
  const content = ({ model, quant, fit }: ModelRecommendation) => {
    const ref = quant.ollama;
    const tag = installed[ref];
    const measurement = tag?.measurement;
    const activity = snapshot?.activity[ref];
    const paused = !tag && activity?.phase === "paused" ? activity : undefined;
    const policyReason = !managedProviderAllowed(policy, "ollama") || policy?.values.allowedProviders?.includes("ollama") === false ? modelCopy.policyProvider
      : locked && locked !== tag?.name ? modelCopy.policyModel : undefined;
    const disabledReason = policyReason ?? (!provider.models.includes(tag?.name ?? "") ? modelCopy.providerMissingModel : undefined);
    const reasonId = `ollama-use-${ref}`;
    return (
      <li key={ref} className="grid gap-1.5 border-t border-[var(--color-border-soft)] py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-[220px] flex-1">
            <div className="font-medium text-[var(--color-text)]">{model.displayName}</div>
            <p className="tabular-nums">
              {model.paramsTotal / 1e9}B{model.paramsActive ? ` · ${model.paramsActive / 1e9}B active` : ""} · {quant.name} · {gb(quant.downloadBytes)} · {model.licence.spdx}
            </p>
            <p>{model.toolCalling.evalPassRate !== undefined
              ? <span title={model.toolCalling.evalSuite}>{Math.round(model.toolCalling.evalPassRate * 100)}% on OpenAdminOS admin tasks</span>
              : modelCopy.notRated}</p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={pill}><span className={`size-1.5 rounded-full ${fitDot[fit.rating]}`} />{modelFitLabel[fit.rating]}</span>
            {measurement ? <span className={pill} title={`${tps(measurement.prefillTps)} tok/s measured while processing the prompt`}>{tps(measurement.decodeTps)} tok/s measured</span>
              : fit.speed ? <span className={pill} tabIndex={0} title={speedExplanation(fit.speed)} aria-label={`Approximately ${tps(fit.speed.tps)} tokens per second. ${speedExplanation(fit.speed)}`}>≈{tps(fit.speed.tps)} tok/s est.</span>
                : null}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {activity?.phase === "downloading" || activity?.phase === "measuring" ? (
              <Button size="sm" variant="ghost" onClick={() => void run(() => cancelLocalModelAction(ref))}>
                {activity.phase === "measuring" && activity.automatic ? "Skip" : "Cancel"}
              </Button>
            ) : tag ? (
              <>
                <span>{modelCopy.installed}</span>
                <Button size="sm" variant="ghost" onClick={() => void run(() => startLocalModelAction(ref, "measure"))}>Measure speed</Button>
                <Button size="sm" variant="secondary" disabled={Boolean(disabledReason)} aria-describedby={disabledReason ? reasonId : undefined}
                  onClick={() => void run(async () => {
                    if (!activeProvider) await onSetProvider();
                    await onSetModel(tag.name);
                  })}>Use in Chat</Button>
              </>
            ) : (
              <Button size="sm" variant="secondary" disabled={ollamaNotInstalled}
                aria-describedby={ollamaNotInstalled ? "ollama-not-installed" : undefined}
                onClick={() => void run(() => startLocalModelAction(ref, "download"))}>{paused ? modelCopy.resumeDownload : "Download"}</Button>
            )}
          </div>
        </div>
        {fit.contextLimit ? <p>Runs at {fit.contextLimit / 1024}K context, set by the model.</p> : null}
        {fit.reasons.length ? <p>{fit.reasons.map((reason) => modelFitReason[reason]).join(" ")}</p> : null}
        {tag && disabledReason ? <p id={reasonId}>{disabledReason}</p> : null}
        {activity?.phase === "downloading" ? <DownloadProgress progress={activity.progress} /> : null}
        {paused ? <p role="status">{modelCopy.pausedDownload(paused.keptBytes)}</p> : null}
        {activity?.phase === "measuring" ? <p role="status">Measuring generation speed locally.</p> : null}
        {activity?.phase === "error" ? <p role="alert" className="text-[var(--color-danger)]">{activity.message}</p> : null}
      </li>
    );
  };

  return (
    <section aria-label={modelCopy.title} className="mx-5 mb-4 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-raised)]/30 px-4 py-3 text-xs text-[var(--color-text-soft)]">
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-medium text-[var(--color-text)]">{modelCopy.title}</h3>
        <Button size="sm" variant="ghost" disabled={checking} onClick={() => void read(true)}>{modelCopy.retry}</Button>
      </div>
      {hardware ? <DeviceDetails hardware={hardware} /> : checking ? <p role="status">{modelCopy.detecting}</p> : null}
      <p className="my-2 text-[var(--color-text-muted)]">{modelCopy.trust}</p>
      {ollamaNotInstalled ? <p id="ollama-not-installed" role="alert" className="mb-2 text-[var(--color-danger)]">{modelCopy.ollamaNotInstalled}</p> : null}
      {providerError ? <p role="alert" className="mb-2 text-[var(--color-danger)]">{providerError}</p> : null}
      {hardware && !recommended.length ? <p className="my-2">{modelCopy.noModels}</p> : null}
      {recommended.length ? <ul>{recommended.map(content)}</ul> : null}
      {other.length ? <><h4 className="my-2 font-medium">{modelCopy.otherModels}</h4><ul>{other.map(content)}</ul></> : null}
    </section>
  );
}
