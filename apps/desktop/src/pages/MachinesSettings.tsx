import {
  MACHINE_SHARING_BLOCKED,
  machineFailureCopy,
  machinePoolWorkerBlock,
  managedProviderAllowed,
  pooledMachineCapacity,
  previewMachineLayerSplit,
  usableMachineMemory,
  type MachineHardware,
  type MachineNetworkAddress,
  type MachinePoolModel,
  type MachinePoolStatus,
  type MachineRecord,
  type MachinesBridge,
  type ManagedPolicyStatus,
} from "@openadminos/agent-sdk";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { Modal, ModalHeader } from "../components/Modal";
import { Select } from "../components/Select";
import { Button, Switch } from "../components/ui";
import { userFacingErrorReason } from "../copy";
import { copyTextToClipboard } from "../shared/clipboard";

const GIB = 1024 ** 3;
const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
const gb = (bytes: number) => `${number.format(bytes / GIB)} GB`;
const soft = "text-[var(--color-text-muted)]";
const field = "h-8 w-full min-w-0 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] px-2.5 text-[13px] focus-visible:outline focus-visible:outline-[var(--color-focus)] disabled:opacity-50";
const loadError = "Machine status could not be loaded. Try again, or restart OpenAdminOS if the problem persists.";
const methods = [
  "getMachinesStatus", "listMachineAddresses", "pickMachinePoolModel", "enableMachineSharing",
  "disableMachineSharing", "createMachinePairingToken", "addMachineFromToken", "removeMachine",
  "startMachinePool", "stopMachinePool", "getMachinePoolStatus",
] as const satisfies readonly (keyof MachinesBridge)[];
type Bridge = Pick<MachinesBridge, (typeof methods)[number]>;
type Snapshot = {
  status: Awaited<ReturnType<Bridge["getMachinesStatus"]>>;
  addresses: MachineNetworkAddress[];
  pool: MachinePoolStatus;
};
type Action = "sharing" | "token" | "add" | "remove" | "pick" | "start" | "stop";
type ActionMessages = Partial<Record<Action, string>>;

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="min-w-0 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-3.5 text-[13px] leading-[1.4]">
      <h4 className="mb-2 text-[13px] font-medium">{title}</h4>
      {children}
    </div>
  );
}

function Problem({ children }: { children: ReactNode }) {
  return <p role="alert" className="rounded-md border border-[var(--color-border)] bg-[var(--color-danger-soft)] px-2.5 py-2 text-[var(--color-danger)]">{children}</p>;
}

export function MachinesSettings({ policy }: { policy?: ManagedPolicyStatus }) {
  const bridge = window.openAdminOS;
  return (
    <div className="space-y-3">
      <h3 className="text-base font-semibold">Machines</h3>
      {bridge && methods.every(method => typeof bridge[method] === "function") ? (
        <MachinesPanels bridge={bridge as Bridge} poolAllowed={managedProviderAllowed(policy, "machines")} />
      ) : (
        <p className={soft}>Machine settings are unavailable. Open Settings in the OpenAdminOS desktop app.</p>
      )}
    </div>
  );
}

function MachinesPanels({ bridge, poolAllowed }: { bridge: Bridge; poolAllowed: boolean }) {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [statusError, setStatusError] = useState(false);
  const [errors, setErrors] = useState<ActionMessages>({});
  const [busy, setBusy] = useState<Partial<Record<Action, boolean>>>({});
  const [address, setAddress] = useState("");
  const [pairing, setPairing] = useState<{
    token: Awaited<ReturnType<Bridge["createMachinePairingToken"]>>;
    copyState?: "copied" | "failed";
  }>();
  const { token, copyState } = pairing ?? {};
  const [clock, setClock] = useState(Date.now);
  const [tokenExpired, setTokenExpired] = useState(false);
  const [paste, setPaste] = useState("");
  const [remove, setRemove] = useState<MachineRecord>();
  const [model, setModel] = useState<MachinePoolModel>();
  const [selected, setSelected] = useState<string[]>();
  const revision = useRef(0);
  const tokenRevision = useRef(0);
  const hasCoordinator = snapshot?.status.machines.some(machine => machine.role === "coordinator") ?? false;
  const canPair = Boolean(snapshot?.status.sharing && snapshot.status.sharingAllowed && !hasCoordinator);
  const seconds = token ? Math.max(0, Math.ceil((Date.parse(token.expiresAt) - clock) / 1000)) : 0;

  const clearToken = useCallback((expired = false) => {
    if (!expired) tokenRevision.current += 1;
    setPairing(undefined);
    setTokenExpired(expired);
  }, []);

  function updateStatus(status: Awaited<ReturnType<Bridge["removeMachine"]>>) {
    revision.current += 1;
    setSnapshot(current => current && { ...current, status: { ...current.status, ...status } });
  }

  const refresh = useCallback(async () => {
    const request = ++revision.current;
    try {
      const [status, addresses, pool] = await Promise.all([
        bridge.getMachinesStatus(), bridge.listMachineAddresses(), bridge.getMachinePoolStatus(),
      ]);
      if (request === revision.current) {
        setSnapshot({ status, addresses, pool });
        setStatusError(false);
      }
    } catch {
      if (request === revision.current) setStatusError(true);
    }
  }, [bridge]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 2500);
    return () => {
      window.clearInterval(timer);
      revision.current += 1;
    };
  }, [refresh]);

  useEffect(() => {
    if (!canPair) clearToken();
  }, [canPair, clearToken]);

  useEffect(() => {
    if (!token || !canPair) return;
    const expires = Date.parse(token.expiresAt);
    const tick = () => {
      const now = Date.now();
      if (now >= expires) clearToken(true);
      else setClock(now);
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [canPair, clearToken, token]);

  async function act(action: Action, operation: () => Promise<void>, recovery: string) {
    setBusy(current => ({ ...current, [action]: true }));
    setErrors(current => ({ ...current, [action]: undefined }));
    try {
      await operation();
    } catch (error) {
      const reason = error instanceof Error
        ? userFacingErrorReason(error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, ""))
        : undefined;
      setErrors(current => ({ ...current, [action]: reason ?? recovery }));
    } finally {
      setBusy(current => ({ ...current, [action]: false }));
      void refresh();
    }
  }

  async function createToken() {
    const request = ++tokenRevision.current;
    const next = await bridge.createMachinePairingToken();
    if (request !== tokenRevision.current) return;
    setClock(Date.now());
    setPairing({ token: next });
    setTokenExpired(false);
  }

  const retryMessage = statusError && (
    <div className="flex items-center gap-2">
      <Problem>{loadError}</Problem>
      <Button size="sm" onClick={() => void refresh()}>Try again</Button>
    </div>
  );
  if (!snapshot) return retryMessage || <p role="status" className={soft}>Loading machine status…</p>;

  const { status, addresses, pool } = snapshot;
  const active = pool.state === "running" || pool.state === "starting" || Boolean(busy.start && !busy.stop && pool.state !== "error");
  const locked = !status.sharingAllowed;
  const bind = status.sharing ? status.host ?? "" :
    addresses.some(entry => entry.address === address) ? address :
      addresses.find(entry => entry.address === status.host)?.address ?? addresses[0]?.address ?? "";
  const workers = status.machines.filter(machine => machine.role === "worker");
  const selection = active && pool.machineIds.length ? pool.machineIds : selected ?? pool.machineIds;
  const chosen = selection.flatMap(id => workers.find(worker => worker.id === id) ?? []);
  const nodes = [{ name: "This machine", hardware: status.hardware }, ...chosen.flatMap(worker =>
    worker.status === "online" && worker.hello ? [{ name: worker.name, hardware: worker.hello.hardware }] : [],
  )];
  const usable = pooledMachineCapacity(nodes.map(node => node.hardware));
  const installed = nodes.reduce((sum, node) => sum + installedMemory(node.hardware), 0);
  const layers = model && chosen.length ? previewMachineLayerSplit(model.layers ?? 100, nodes.map(node => usableMachineMemory(node.hardware))) : null;
  const droppedWorkerSelected = pool.state === "error" && chosen.some(worker =>
    worker.status === "offline" && pool.machineIds.includes(worker.id),
  );
  const poolBlock = !poolAllowed
    ? "Your organization's policy blocks the Your machines provider. Ask IT to allow it before starting a pool."
    : !status.llamaBuild
      ? "Pooled inference is unavailable on this system. Use a model on one paired machine, or start the pool from a supported system."
      : chosen.map(worker => machinePoolWorkerBlock(status, worker)).find(Boolean) ??
        (model && model.sizeBytes > usable ? machineFailureCopy({
          kind: "capacity", requiredGb: Math.ceil(model.sizeBytes / GIB), usableGb: Math.floor(usable / GIB),
        }) : undefined);
  const canStart = Boolean(model && chosen.length && !poolBlock && !statusError && !active && !busy.start && !busy.stop);
  const tokenRecovery = "A pairing token could not be created. Check that sharing is on, then try again.";
  const errorFor = (...actions: Action[]) => actions.map(action =>
    errors[action] ? <Problem key={action}>{errors[action]}</Problem> : null,
  );

  return (
    <>
      {retryMessage}
      <div className="grid gap-3 sm:grid-cols-2">
        <Panel title="This machine">
          <div className="space-y-2.5">
            {locked ? <p id="machine-sharing-policy" className={soft}>{MACHINE_SHARING_BLOCKED}</p> : null}
            {!locked && !status.sharing ? (
              <p id="machine-firewall-note" className={soft}>If Windows Firewall asks, allow OpenAdminOS on private networks so your paired machines can connect.</p>
            ) : null}
            <Switch
              label="Share this machine"
              checked={status.sharing}
              aria-describedby={locked ? "machine-sharing-policy" : !status.sharing ? "machine-firewall-note" : undefined}
              disabled={locked || busy.sharing || busy.token || (!status.sharing && (!bind || statusError))}
              className="!py-0 [&_span.block]:!text-[13px]"
              onCheckedChange={enabled => void act("sharing", async () => {
                if (enabled) {
                  const result = await bridge.enableMachineSharing({ host: bind });
                  updateStatus(result);
                  if (result.sharing && result.sharingAllowed && !result.machines.some(machine => machine.role === "coordinator")) {
                    await act("token", createToken, tokenRecovery);
                  }
                } else {
                  updateStatus(await bridge.disableMachineSharing());
                  clearToken();
                }
              }, "The sharing setting could not be changed. Check the network address, then try again.")}
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="machine-address" className={soft}>Network address</label>
              <Select
                id="machine-address"
                className="max-w-full flex-1 [&_select]:!h-8 [&_select]:!text-[13px]"
                disabled={status.sharing || locked || busy.sharing || !addresses.length}
                value={bind} onChange={event => setAddress(event.target.value)}
              >
                {bind && !addresses.some(entry => entry.address === bind) ? <option value={bind}>{bind}</option> : null}
                {!bind ? <option value="">No address available</option> : null}
                {addresses.map(entry => <option key={`${entry.name}:${entry.address}`} value={entry.address}>{entry.address} · {entry.name}</option>)}
              </Select>
            </div>
            {!bind && !locked ? <p className={soft}>Connect this machine to a network to turn on sharing.</p> : null}
            {status.error ? <Problem>{status.error}</Problem> : null}
            {errorFor("sharing", "token")}
            {status.sharing && !locked && (
              hasCoordinator ? <p className={soft}>This machine already has a coordinator. Remove it to pair another.</p> : (
                <div className="space-y-2 border-t border-[var(--color-border)] pt-2.5">
                  {token && seconds > 0 ? (
                    <div className="flex flex-wrap items-start gap-3">
                      <img src={token.qrDataUrl} alt="Pairing token QR code" width={104} height={104} className="shrink-0 rounded bg-white" />
                      <div className="min-w-[130px] flex-1 space-y-1.5">
                        <label htmlFor="machine-pairing-token">Pairing token</label>
                        <textarea id="machine-pairing-token" readOnly rows={3} value={token.token} className={`${field} h-auto resize-none py-1 font-mono text-[11px] [overflow-wrap:anywhere]`} />
                        <div className="flex flex-wrap items-center justify-between gap-1">
                          <span className={`tabular-nums ${soft}`}>Expires in {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</span>
                          <Button size="sm" variant="ghost" onClick={() => {
                            const showResult = (copyState: "copied" | "failed") => {
                              setPairing(current => current?.token === token ? { token, copyState } : current);
                            };
                            void copyTextToClipboard(token.token).then(() => showResult("copied"), () => showResult("failed"));
                          }}>Copy token</Button>
                        </div>
                        {copyState === "copied" ? <p role="status" className={soft}>Token copied.</p> : null}
                        {copyState === "failed" ? <Problem>Select and copy the token text manually.</Problem> : null}
                      </div>
                    </div>
                  ) : <p className={soft}>{tokenExpired ? "This token expired. Create a new token to pair." : "Create a token to pair this machine with a coordinator."}</p>}
                  <Button size="sm" disabled={busy.sharing || busy.token} onClick={() => void act("token", createToken, tokenRecovery)}>
                    Create new token
                  </Button>
                </div>
              )
            )}
          </div>
        </Panel>
        <Panel title="Add machine">
          <form className="space-y-2.5" onSubmit={event => {
            event.preventDefault();
            if (!paste.trim() || busy.add) return;
            void act("add", async () => {
              await bridge.addMachineFromToken(paste.trim());
              setPaste("");
            }, "The machine could not be paired. Check that sharing is on and copy a fresh token from that machine.");
          }}>
            <p className={soft}>Turn on sharing on the other machine, then paste its pairing token here.</p>
            <input aria-label="Paste pairing token" placeholder="Paste pairing token" value={paste} maxLength={384}
              autoComplete="off" spellCheck={false} onChange={event => setPaste(event.target.value)} className={field} />
            <Button size="sm" type="submit" disabled={!paste.trim() || busy.add}>{busy.add ? "Adding…" : "Add machine"}</Button>
            {errorFor("add")}
          </form>
        </Panel>
      </div>

      <Panel title="Pooled capacity">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <div
            role="meter"
            aria-label="Usable pooled memory"
            aria-valuemin={0} aria-valuemax={installed || 1} aria-valuenow={usable}
            aria-valuetext={`${gb(usable)} usable`}
            className="h-2 min-w-32 flex-1 overflow-hidden rounded-full bg-[var(--color-bg-raised)]"
          >
            <div className="h-full rounded-full bg-[var(--color-success)]" style={{ width: `${100 * usable / (installed || 1)}%` }} />
          </div>
          <span className="shrink-0 tabular-nums">{gb(usable)} usable across {nodes.length} {nodes.length === 1 ? "machine" : "machines"}</span>
        </div>
      </Panel>

      <Panel title="Paired machines">
        {status.machines.length ? (
          <ul className="divide-y divide-[var(--color-border)]">
            {status.machines.map(machine => <MachineRow key={machine.id} machine={machine} onRemove={() => {
              setErrors(current => ({ ...current, remove: undefined }));
              setRemove(machine);
            }} />)}
          </ul>
        ) : (
          <div>
            <p>No paired machines</p>
            <p className={soft}>Paste a token from another machine to pair it with this one.</p>
          </div>
        )}
      </Panel>

      <Panel title="Run a model across machines (Preview)">
        <div className="space-y-2.5">
          <p className={soft}>Use a pool to run models that exceed one machine's memory at roughly reading speed, with no speed gain.</p>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="min-w-0 break-all">
              {active && pool.model ? pool.model
                : model ? `${model.name} · ${gb(model.sizeBytes)}`
                  : pool.model ? "Choose the GGUF file again to restart the pool." : "Choose a GGUF file to start the pool."}
            </span>
            <Button size="sm" disabled={active || busy.pick || !poolAllowed} onClick={() => void act("pick", async () => {
              const picked = await bridge.pickMachinePoolModel();
              if (picked) setModel(picked);
            }, "The file picker could not open. Try again and choose a readable GGUF file.")}>Choose GGUF file</Button>
          </div>
          {errorFor("pick")}
          {workers.length ? (
            <fieldset disabled={active || !poolAllowed} className="flex flex-wrap gap-x-4 gap-y-1">
              <legend className={`mb-1 ${soft}`}>Workers</legend>
              {workers.map(worker => (
                <label key={worker.id} className="inline-flex items-center gap-1.5">
                  <input type="checkbox" className="accent-[var(--color-accent)]" checked={selection.includes(worker.id)}
                    onChange={event => setSelected(event.target.checked ? [...selection, worker.id] : selection.filter(id => id !== worker.id))} />
                  {worker.name}
                </label>
              ))}
            </fieldset>
          ) : <p className={soft}>Pair a worker to run a pooled model.</p>}
          {layers && model ? (
            <div className="rounded-md border border-[var(--color-border)] px-2.5 py-2">
              <p>{model.layers === null ? "Estimated layer shares" : "Estimated layer split"}</p>
              <dl className={`mt-1 grid grid-cols-2 gap-x-3 gap-y-0.5 ${soft}`}>
                {nodes.map((node, index) => (
                  <Fact key={index} label={node.name} value={`${layers[index]}${model.layers === null ? "%" : " layers"}`} />
                ))}
              </dl>
            </div>
          ) : null}
          {poolBlock && !active && !droppedWorkerSelected && (chosen.length > 0 || !poolAllowed || !status.llamaBuild) ? <Problem>{poolBlock}</Problem> : null}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-border)] pt-2.5">
            <span role="status">
              <StatusValue tone={pool.state === "running" ? "success" : pool.state === "error" ? "danger" : active ? "warning" : "muted"}>
                {pool.state === "running" ? "Running" : active ? "Starting" : pool.state === "error" ? "Pool stopped with an error" : "Stopped"}
              </StatusValue>
              {pool.machineNames.length && active ? <span className={`ml-2 ${soft}`}>This machine, {pool.machineNames.join(", ")}</span> : null}
            </span>
            <div className="flex gap-2">
              <Button size="sm" variant="primary" disabled={!canStart} onClick={() => {
                if (!canStart || !model) return;
                void act("start", async () => {
                  await bridge.startMachinePool({ modelPath: model.path, machineIds: chosen.map(worker => worker.id) });
                }, "The pool could not start. Check the selected file and worker status, then try again.");
              }}>Start</Button>
              <Button size="sm" disabled={!active || busy.stop} onClick={() => void act("stop", async () => {
                await bridge.stopMachinePool();
              }, "The pool could not stop. Try again, or quit OpenAdminOS to stop the pool.")}>Stop</Button>
            </div>
          </div>
          {pool.error ? <Problem>{pool.error}{droppedWorkerSelected ? " Clear the offline worker's checkbox to use the remaining machines." : ""}</Problem> : null}
          {errorFor("start", "stop")}
          {pool.warnings.map(warning => <p key={warning} className="text-[var(--color-warning)]">{warning}</p>)}
        </div>
      </Panel>

      <Modal open={Boolean(remove)} onClose={() => { if (!busy.remove) setRemove(undefined); }} size="md">
        <ModalHeader title={`Remove ${remove?.name ?? "machine"}?`} onClose={() => { if (!busy.remove) setRemove(undefined); }} />
        <div className="space-y-3 px-5 py-5 text-sm">
          <p>This machine will lose access immediately. To use it again, pair it with a new token.</p>
          {errorFor("remove")}
          <div className="flex justify-end gap-2">
            <Button size="sm" data-autofocus disabled={busy.remove} onClick={() => setRemove(undefined)}>Cancel</Button>
            <Button size="sm" variant="danger" disabled={busy.remove} onClick={() => {
              if (!remove) return;
              void act("remove", async () => {
                updateStatus(await bridge.removeMachine(remove.id));
                setSelected(current => current?.filter(id => id !== remove.id));
                setRemove(undefined);
              }, "The machine could not be removed. Try again from this device.");
            }}>Remove machine</Button>
          </div>
        </div>
      </Modal>
    </>
  );
}

function installedMemory(hardware: MachineHardware) {
  return hardware.totalMemoryBytes + (hardware.unifiedMemory ? 0 : hardware.gpus.reduce((sum, gpu) => sum + gpu.vramBytes, 0));
}

function StatusValue({ tone, children }: { tone: "success" | "warning" | "danger" | "muted"; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5" style={{ color: `var(--color-${tone === "muted" ? "text-muted" : tone})` }}>
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />{children}
    </span>
  );
}

function Fact({ label, value }: { label: string; value: ReactNode }) {
  return <><dt className={soft}>{label}</dt><dd className="text-right tabular-nums">{value}</dd></>;
}

function MachineRow({ machine, onRemove }: { machine: MachineRecord; onRemove: () => void }) {
  const { hello, rttMs, status } = machine;
  return (
    <li className="space-y-1.5 py-2 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <h5 className="min-w-0 break-all font-medium">{machine.name} <span className={`ml-1 font-normal ${soft}`}>{machine.role === "worker" ? "Worker" : "Coordinator"}</span></h5>
        <Button size="sm" variant="ghost" aria-label={`Remove ${machine.name}`} onClick={onRemove}>Remove</Button>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-0.5 sm:grid-cols-[auto_1fr_auto_1fr]">
        <Fact label="Status" value={<StatusValue tone={status === "online" ? "success" : "muted"}>{status === "online" ? "Online" : "Offline"}</StatusValue>} />
        <Fact label="Round trip" value={rttMs === undefined ? "Unavailable" : `${number.format(rttMs)} ms`} />
        <Fact label="Network link" value={hello?.wifi ? <StatusValue tone="warning">Wi-Fi</StatusValue> : hello?.wifi === false ? "Wired" : "Unknown"} />
        <Fact label="Usable memory" value={hello ? gb(usableMachineMemory(hello.hardware)) : "Unavailable"} />
        <Fact label="Last seen" value={machine.lastSeen === null ? "Never" : new Date(machine.lastSeen).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" })} />
        {hello ? <Fact label="System" value={[hello.os, ...hello.hardware.gpus.map(gpu => gpu.name)].join(" · ")} /> : null}
      </dl>
      {hello?.wifi ? <p className="text-[var(--color-warning)]">Use a wired connection if the split model is slow or drops.</p> : null}
      {machine.error ? <Problem>{machine.error}</Problem> : null}
    </li>
  );
}
