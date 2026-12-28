import { useCallback, useEffect, useId, useState } from "react";
import {
  assessModelFit, catalogQuantRef, findCatalogQuant, localModelCatalog, MODEL_MIN_CONTEXT, managedLockedModel, managedProviderAllowed, modelMemoryBudgets, recommendLocalModels,
  type HardwareProfile, type LocalModelActivity, type LocalModelSnapshot, type LocalModelRuntime,
  type ManagedPolicyStatus, type ModelRecommendation, type ProviderId, type ProviderSummary,
} from "@openadminos/agent-sdk";
import { diskGb, gb, memoryGb, modelCopy, modelFitLabel, modelFitReason, speedExplanation, tps } from "../copy/models";
import { Button } from "../components/ui";
import { Modal, ModalHeader } from "../components/Modal";
import { FitDetails, LocalModelCatalog } from "./LocalModelCatalog";
import { ipcErrorMessage } from "../shared/ipc-error";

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
  if (!progress?.total) return <p role="status">{progress?.paused ? "Download paused in LM Studio." : modelCopy.checking}</p>;
  const percent = Math.floor(progress.completed / progress.total * 100);
  return (
    <div>
      {progress.paused ? <p role="status">Download paused in LM Studio.</p> : null}
      <progress className="block h-1 w-full accent-[var(--color-accent)]" aria-label="Download progress" value={progress.completed} max={progress.total} />
      <p className="mt-1 tabular-nums">
        {percent}% · {gb(progress.completed)} / {gb(progress.total)}
        {progress.bytesPerSecond ? ` · ${(progress.bytesPerSecond / 1e6).toFixed(1)} MB/s` : ""}
      </p>
    </div>
  );
}

export function isLocalModelProvider(provider: ProviderSummary): boolean {
  return provider.isLocal && (provider.id === "ollama" || (provider.id === "lm-studio" && runtimeAvailable(provider)));
}

function runtimeAvailable(provider: ProviderSummary) {
  return provider.installed === true || provider.status === "connected" || provider.status === "available";
}

interface Props {
  provider: ProviderSummary;
  providers: ProviderSummary[];
  policy: ManagedPolicyStatus | undefined;
  activeProviderId: ProviderId;
  onSetProvider?: (runtime: LocalModelRuntime) => Promise<void>;
  onSetModel: (runtime: LocalModelRuntime, model: string) => Promise<void>;
  onRefresh: () => Promise<void>;
  onBrowse?: (provider: ProviderId) => void;
}

export function LocalModelBrowser({ provider, providers, onBrowse, onClose, ...props }: Props & { onClose: () => void }) {
  return (
    <Modal open onClose={onClose} size="lg">
      <ModalHeader title="Browse local models" onClose={onClose}
        subtitle="Compare builds for this device. Choose Use in Chat to select an installed model." />
      <div className="h-[720px] min-h-0 overflow-y-auto overscroll-contain px-6 pb-4 text-xs leading-relaxed text-[var(--color-text-soft)]">
        <div className="mb-3 flex flex-wrap items-center gap-2 pt-4">
          {providers.map(target => (
            <Button key={target.id} size="sm" aria-pressed={provider.id === target.id}
              variant={provider.id === target.id ? "primary" : "secondary"} onClick={() => onBrowse?.(target.id)}>
              {target.name}
            </Button>
          ))}
        </div>
        <RuntimeRecommendations key={provider.id} provider={provider} {...props} browsing />
      </div>
    </Modal>
  );
}

export function LocalModelRecommendations({ provider, providers, onBrowse, ...props }: Props) {
  const selectorId = useId();
  const [selected, setSelected] = useState(provider.id);
  const available = providers.filter(runtimeAvailable);
  const target = available.find(({ id }) => id === selected) ?? provider;
  const selector = available.length > 1 ? (
    <label htmlFor={selectorId} className="flex items-center gap-2">
      Runtime
      <select id={selectorId} value={target.id} onChange={(event) => setSelected(event.target.value as ProviderId)}
        className="rounded border border-[var(--color-border)] bg-[var(--color-surface)] px-2 py-1">
        {available.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </select>
    </label>
  ) : null;
  if (!window.openAdminOS?.getLocalModelRecommendations) return null;
  return (
    <section aria-label={modelCopy.title} className="mx-5 mb-4 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-raised)]/30 px-4 py-3 text-xs text-[var(--color-text-soft)]">
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-medium text-[var(--color-text)]">{modelCopy.title}</h3>
        <div className="flex flex-wrap items-center gap-2">
          {selector}
          {onBrowse ? <Button size="sm" variant="ghost" onClick={() => onBrowse(target.id)}>Browse all models</Button> : null}
        </div>
      </div>
      <RuntimeRecommendations key={target.id} provider={target} {...props} />
    </section>
  );
}

function RuntimeRecommendations({ provider, policy, activeProviderId, onSetProvider, onSetModel, onRefresh, browsing = false }: Omit<Props, "providers"> & { browsing?: boolean }) {
  const runtime = provider.id === "lm-studio" ? "lm-studio" : "ollama";
  const lmStudio = runtime === "lm-studio";
  const running = !lmStudio || provider.status === "connected" || provider.status === "available";
  const rowId = useId();
  const api = window.openAdminOS;
  const [snapshot, setSnapshot] = useState<LocalModelSnapshot>();
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string>();
  const [starting, setStarting] = useState(false);
  const [review, setReview] = useState<{ ref: string; version?: number }>();
  const [selection, setSelection] = useState<string>();
  const receive = useCallback((next: LocalModelSnapshot) => {
    if ((next.runtime ?? "ollama") !== runtime) return;
    setSnapshot(previous => previous && next.revision < previous.revision ? previous
      : { ...next, catalog: next.catalog ?? previous?.catalog });
  }, [runtime]);
  const run = useCallback(async (action: () => Promise<unknown>) => {
    setError(undefined);
    try {
      await action();
    } catch (failure) {
      setError(failure instanceof Error ? ipcErrorMessage(failure) : `Check ${provider.name} and try again.`);
    }
  }, [provider.name]);
  const readSnapshot = useCallback((refresh?: boolean) => lmStudio
    ? api?.getLocalModelRecommendations?.(refresh, runtime)
    : api?.getLocalModelRecommendations?.(refresh), [api, lmStudio, runtime]);
  const read = useCallback((refresh = false) => run(async () => {
    setChecking(true);
    try {
      const next = await readSnapshot(refresh);
      if (next) receive(next);
      else if (browsing) throw new Error("No local endpoint is available. Check the runtime in Providers and try again.");
    } finally {
      setChecking(false);
    }
  }), [browsing, readSnapshot, receive, run]);

  useEffect(() => {
    if (!provider.isLocal || !running || !api?.getLocalModelRecommendations) return;
    const unsubscribe = api.onLocalModelChange?.(receive);
    void read();
    // Refresh installed models while this card is open, including after an external pull.
    const interval = setInterval(() => {
      void readSnapshot()?.then((next) => {
        if (next) receive(next);
      }).catch(() => setError(`${provider.name}'s installed model list could not be refreshed. Select Measure again to retry.`));
    }, 20_000);
    return () => { clearInterval(interval); unsubscribe?.(); };
  }, [api, provider.isLocal, provider.name, running, read, readSnapshot, receive]);

  if (!provider.isLocal || !api?.getLocalModelRecommendations || !api.startLocalModelAction || !api.cancelLocalModelAction) return null;
  const { startLocalModelAction, cancelLocalModelAction } = api;
  const ollamaNotInstalled = !lmStudio && provider.status === "not-installed" && !provider.installed;
  const stoppedOllama = browsing && !lmStudio && provider.installed && provider.status === "not-installed" && Boolean(snapshot?.ollamaError);
  const installationReasonId = `${rowId}-ollama-not-installed`;
  const version = snapshot?.catalog?.version;
  const catalog = snapshot?.catalog?.signed?.models ?? localModelCatalog;
  const start = (ref: string, action: "download" | "measure") => run(() => {
    setReview(undefined);
    if (version !== undefined) return startLocalModelAction(ref, action, runtime, version);
    return lmStudio ? startLocalModelAction(ref, action, runtime) : startLocalModelAction(ref, action);
  });
  const cancel = (ref: string) => run(() => lmStudio ? cancelLocalModelAction(ref, runtime) : cancelLocalModelAction(ref));
  const hardware = running ? snapshot?.hardware : undefined;
  const installed = snapshot?.installed ?? {};
  const measuredDecodeTps = Object.fromEntries(Object.entries(installed).map(([ref, tag]) => [ref, tag.measurement?.decodeTps]));
  const recommended = hardware ? recommendLocalModels(hardware, new Set(Object.keys(installed)), catalog, runtime, measuredDecodeTps, snapshot?.activity) : [];
  const recommendedRefs = new Set(recommended.map(({ quant }) => catalogQuantRef(quant, runtime)));
  const other = hardware && !browsing ? [...new Set([...Object.keys(installed), ...Object.keys(snapshot?.activity ?? {})])].flatMap((ref) => {
    const entry = findCatalogQuant(ref, runtime, catalog);
    if (!entry || recommendedRefs.has(ref) || (entry.quant.format === "mlx" && !hardware.appleSilicon)) return [];
    return [{ ...entry, fit: assessModelFit(entry.model, entry.quant, hardware, Boolean(installed[ref]), runtime, measuredDecodeTps[ref], snapshot?.activity[ref]) }];
  }) : [];
  const locked = managedLockedModel(policy, runtime);
  const content = ({ model, quant, fit }: ModelRecommendation) => {
    const ref = catalogQuantRef(quant, runtime)!;
    const tag = installed[ref];
    const measurement = tag?.measurement;
    const activity = snapshot?.activity[ref];
    const paused = !lmStudio && !tag && activity?.phase === "paused" ? activity : undefined;
    const policyReason = !managedProviderAllowed(policy, runtime) || policy?.values.allowedProviders?.includes(runtime) === false
      ? `IT policy does not allow ${provider.name} in Chat.`
      : locked && locked !== tag?.name ? `IT policy sets a different ${provider.name} model.` : undefined;
    const disabledReason = policyReason ?? (!lmStudio && !provider.models.includes(tag?.name ?? "") ? modelCopy.providerMissingModel : undefined);
    const blocked = fit.rating === "no" || stoppedOllama;
    const reviewing = review?.ref === ref && review.version === version && !tag && !blocked && !ollamaNotInstalled;
    const reasonId = `${rowId}-${encodeURIComponent(ref)}`;
    return (
      <li key={ref} className="grid gap-1.5 border-t border-[var(--color-border-soft)] py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-[220px] flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-[var(--color-text)]">{model.displayName}</span>
              {browsing && recommendedRefs.has(ref) ? <span className="text-[var(--color-success)]">Recommended</span> : null}
            </div>
            <p className="tabular-nums">
              {model.paramsTotal / 1e9}B{model.paramsActive ? ` · ${model.paramsActive / 1e9}B active` : ""} · {provider.name} · {quant.format === "mlx" ? "MLX" : "GGUF"} · {quant.name} · {gb(quant.downloadBytes)} · {model.licence.spdx}
            </p>
            <p>{model.toolCalling.evalPassRate !== undefined
              ? <span title={model.toolCalling.evalSuite}>{Math.round(model.toolCalling.evalPassRate * 100)}% on OpenAdminOS admin tasks</span>
              : modelCopy.notRated}</p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={pill}><span className={`size-1.5 rounded-full ${fitDot[fit.rating]}`} />{modelFitLabel[fit.rating]}</span>
            {measurement ? <span className={pill} title={measurement.prefillTps ? `${tps(measurement.prefillTps)} tok/s measured while processing the prompt` : undefined}>{tps(measurement.decodeTps)} tok/s measured</span>
              : fit.speed ? <span className={pill} tabIndex={0} title={speedExplanation(fit.speed)} aria-label={`Approximately ${tps(fit.speed.tps)} tokens per second. ${speedExplanation(fit.speed)}`}>≈{tps(fit.speed.tps)} tok/s est.</span>
                : null}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {activity?.phase === "downloading" || activity?.phase === "measuring" ? (
              <Button size="sm" variant="ghost" onClick={() => void cancel(ref)}>
                {activity.phase === "measuring" && activity.automatic ? "Skip" : lmStudio && activity.phase === "downloading" ? "Stop tracking" : "Cancel"}
              </Button>
            ) : activity?.phase === "loading" ? null : tag ? (
              <>
                <span>{modelCopy.installed}</span>
                {lmStudio && tag.contextLength === undefined ? (
                  <Button size="sm" variant="secondary" disabled={blocked} onClick={() => void start(ref, "download")}>Load in LM Studio</Button>
                ) : (
                  <>
                    <Button size="sm" variant="ghost" onClick={() => void start(ref, "measure")}>Measure speed</Button>
                    <Button size="sm" variant="secondary" disabled={Boolean(disabledReason)} aria-describedby={disabledReason ? reasonId : undefined}
                      onClick={() => void run(async () => {
                        setSelection(undefined);
                        if (activeProviderId !== runtime) await onSetProvider?.(runtime);
                        await onSetModel(runtime, tag.name);
                        setSelection(ref);
                      })}>Use in Chat</Button>
                  </>
                )}
              </>
            ) : activity?.phase === "polling-stopped" ? (
              <Button size="sm" variant="secondary" onClick={() => void read()}>Check download</Button>
            ) : (
              <Button size="sm" variant="secondary" disabled={ollamaNotInstalled || blocked}
                aria-describedby={ollamaNotInstalled ? installationReasonId : undefined}
                onClick={() => browsing && !paused ? setReview(reviewing ? undefined : { ref, version }) : void start(ref, "download")}>
                {paused ? modelCopy.resumeDownload : reviewing ? "Back" : browsing ? "Review download" : "Download"}
              </Button>
            )}
          </div>
        </div>
        {reviewing ? (
          <div className="space-y-2 rounded-lg border border-[var(--color-border)] p-3">
            <p className="break-all">{provider.name} will download {gb(quant.downloadBytes)} from {lmStudio ? "Hugging Face" : "registry.ollama.ai"} · {ref}</p>
            <p>{lmStudio ? "LM Studio loads the model if needed. Stop tracking leaves the download running in LM Studio. " : ""}
              OpenAdminOS measures speed with sample text on this device. Choose Skip during measurement to keep the model without a speed result.</p>
            <Button size="sm" variant="primary" onClick={() => void start(ref, "download")}>Download and measure</Button>
          </div>
        ) : null}
        {browsing && selection === ref ? <p role="status">Selected {tag?.name} for Chat.</p> : null}
        {browsing && hardware ? <FitDetails entry={{ model, quant, fit }} hardware={hardware} runtime={runtime} measured={Boolean(measurement)} /> : null}
        {fit.contextLimit ? <p>Runs at {fit.contextLimit / 1024}K context, set by the model.</p> : null}
        {fit.reasons.length ? <p>{fit.reasons.map((reason) => modelFitReason[reason]).join(" ")}</p> : null}
        {tag?.contextLength !== undefined ? <p>Loaded context · {tag.contextLength.toLocaleString("en-US")} tokens</p> : null}
        {tag?.contextLength !== undefined && tag.contextLength < MODEL_MIN_CONTEXT ? <p>{modelCopy.lmStudioSmallContext}</p> : null}
        {!tag && activity?.phase === "polling-stopped" ? <p role="status">{modelCopy.lmStudioStopped}</p> : null}
        {activity?.phase === "loading" ? <p role="status">Loading the model in LM Studio.</p> : null}
        {activity?.phase === "downloading" && lmStudio ? <p>Stopping tracking leaves the download running in LM Studio.</p> : null}
        {tag && disabledReason ? <p id={reasonId}>{disabledReason}</p> : null}
        {activity?.phase === "downloading" ? <DownloadProgress progress={activity.progress} /> : null}
        {paused ? <p role="status">{modelCopy.pausedDownload(paused.keptBytes)}</p> : null}
        {paused?.message ? <p role="alert" className="text-[var(--color-danger)]">{paused.message}</p> : null}
        {activity?.phase === "measuring" ? <p role="status">Measuring generation speed locally.</p> : null}
        {activity?.phase === "error" ? <p role="alert" className="text-[var(--color-danger)]">{activity.message}</p> : null}
      </li>
    );
  };

  const startRuntime = () => run(async () => {
    setStarting(true);
    try {
      const result = await api.startLocalRuntime?.(runtime);
      if (!result?.started) throw new Error(result?.message ?? (lmStudio
        ? "Start the server in LM Studio's Developer tab, then try again." : "Start Ollama and try again."));
      await onRefresh();
      if (!lmStudio) await read();
    } finally { setStarting(false); }
  });
  const providerError = lmStudio ? snapshot?.lmStudioError : snapshot?.ollamaError;
  const visibleError = error ?? (ollamaNotInstalled ? undefined : providerError);

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          {hardware ? <DeviceDetails hardware={hardware} /> : checking ? <p role="status">{lmStudio ? modelCopy.lmStudioDetecting : modelCopy.detecting}</p> : null}
        </div>
        {running && !stoppedOllama ? <Button size="sm" variant="ghost" disabled={checking} onClick={() => void read(true)}>{modelCopy.retry}</Button> : (
          <Button size="sm" variant="secondary" disabled={starting} onClick={() => void startRuntime()}>
            {starting ? "Starting" : "Start"} {provider.name}
          </Button>
        )}
      </div>
      <p className="my-2 text-[var(--color-text-muted)]">{lmStudio ? modelCopy.lmStudioTrust : modelCopy.trust}</p>
      {ollamaNotInstalled ? <p id={installationReasonId} role="alert" className="mb-2 text-[var(--color-danger)]">{modelCopy.ollamaNotInstalled}</p> : null}
      {visibleError ? <p role="alert" className="mb-2 text-[var(--color-danger)]">{visibleError}</p> : null}
      {browsing && snapshot && hardware ? (
        <LocalModelCatalog runtime={runtime} snapshot={snapshot} hardware={hardware}
          recommended={recommendedRefs} renderRow={content} reload={async () => {
            const next = await readSnapshot();
            if (!next) throw new Error("Catalog checked. Reopen the browser to reload the model list.");
            receive(next);
          }} />
      ) : null}
      {!browsing && hardware && !recommended.length ? <p className="my-2">{modelCopy.noModels}</p> : null}
      {!browsing && recommended.length ? <ul>{recommended.map(content)}</ul> : null}
      {other.length ? <><h4 className="my-2 font-medium">{modelCopy.otherModels}</h4><ul>{other.map(content)}</ul></> : null}
    </>
  );
}
