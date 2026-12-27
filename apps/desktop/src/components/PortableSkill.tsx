import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import {
  DEVICE_HEALTH_QUESTIONS,
  isOnDeviceModel,
  isPortableSkill,
  managedLockedModel,
  managedProviderAllowed,
  providerModelLabel,
  serviceStatus,
  type AppState,
  type PortableSkillSlug,
  type PortableSkillStatus,
  type ProviderId,
} from "../shared/openAdminOS";
import { copyTextToClipboard } from "../shared/clipboard";
import { isPlaceholderModel } from "../shared/model-fit";
import { isProviderImplemented } from "../shared/providers";
import { useAppState } from "../state";
import { IconCopy, IconDownload, IconLock, IconRefresh } from "./icons";
import { Modal, ModalHeader } from "./Modal";
import { Select } from "./Select";
import { Badge, Button, SegmentedControl } from "./ui";

export const STALE_QUESTION = DEVICE_HEALTH_QUESTIONS.stale;
const QUESTION_LIMIT = 500;

export function validSkillQuestion(value: string) {
  return value.trim().length > 0 && value.length <= QUESTION_LIMIT;
}

export function useSkillStatus(enabled: boolean) {
  const [status, setStatus] = useState<PortableSkillStatus>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    setStatus(undefined);
    if (!enabled) return;
    let cancelled = false;
    async function check() {
      try {
        if (!window.openAdminOS) throw new Error("Open the desktop app to check PowerShell.");
        const result = await window.openAdminOS.getPortableSkillStatus();
        if (!cancelled) setStatus(result);
      } catch (error) {
        if (!cancelled) setStatus({
          ready: false,
          detail: `Could not check PowerShell isolation. ${error instanceof Error ? error.message : String(error)}`,
          files: [],
        });
      }
    }
    void check();
    return () => { cancelled = true; };
  }, [enabled, attempt]);
  return { status, retry: () => setAttempt(current => current + 1) };
}

export function SkillIsolation({ status, retry }: ReturnType<typeof useSkillStatus>) {
  const [copied, setCopied] = useState<boolean>();
  const command = status?.setupCommand;
  async function copy(command: string) {
    try {
      await copyTextToClipboard(command);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }
  return (
    <div className="min-w-0 space-y-2 text-sm text-[var(--color-text-soft)]">
      <div className="flex items-start gap-2">
        <IconLock aria-hidden="true" size={14} className="mt-0.5 shrink-0" />
        <p role="status" className="min-w-0 flex-1 break-words">
          <span className={status?.ready ? "font-medium text-[var(--color-success)]" : "font-medium text-[var(--color-text)]"}>
            {!status ? "Checking PowerShell isolation…" : status.ready ? "PowerShell isolation ready" : "PowerShell isolation unavailable"}
          </span>
          {status && <span className="mt-0.5 block">{status.detail}</span>}
        </p>
        {status && !status.ready && (
          <Button size="sm" icon={<IconRefresh size={13} />} onClick={retry}>Retry check</Button>
        )}
      </div>
      {command && (
        <>
          <p>With Docker Desktop running, use this command once to download the verified Microsoft image. Then select Retry check.</p>
          <code className="block select-text whitespace-pre-wrap break-all rounded-lg bg-[var(--color-bg-raised)] px-3 py-2 font-mono text-xs">{command}</code>
          <Button size="sm" icon={<IconCopy size={13} />} onClick={() => void copy(command)}>Copy setup command</Button>
          {copied !== undefined && <span role="status" className="ml-2 text-xs">{copied ? "Copied" : "Copy failed. Select the command above to copy it manually."}</span>}
        </>
      )}
    </div>
  );
}

export function PortableSkillModal({ initialSlug, onClose }: { initialSlug: PortableSkillSlug; onClose: () => void }) {
  const { state, installAgent } = useAppState();
  const navigate = useNavigate();
  const check = useSkillStatus(true);
  const [slug, setSlug] = useState(initialSlug);
  const [busy, setBusy] = useState<"install" | "export">();
  const [error, setError] = useState<string>();
  const [exported, setExported] = useState<string>();
  const installed = state.installedAgents.some(agent => agent.slug === slug);
  const sample = slug === "device-health-sample";
  const close = () => { if (!busy) onClose(); };
  const tenant = state.tenants.find(record => record.id === state.activeTenantId);

  async function review() {
    setBusy("install");
    setError(undefined);
    try {
      if (!installed) await installAgent(slug);
      onClose();
      navigate(`/agents/${slug}/confirm`);
    } catch (caught) {
      setError(`Could not add the skill. ${caught instanceof Error ? caught.message : String(caught)} Try adding it again.`);
    } finally {
      setBusy(undefined);
    }
  }
  async function exportFolder() {
    setBusy("export");
    setError(undefined);
    setExported(undefined);
    try {
      if (!window.openAdminOS) throw new Error("Open the desktop app to export the folder.");
      const result = await window.openAdminOS.exportPortableSkill();
      if (!result.canceled) setExported(result.directoryPath ? `Exported to ${result.directoryPath}` : "Skill folder exported.");
    } catch (caught) {
      setError(`Could not export the skill. ${caught instanceof Error ? caught.message : String(caught)} Choose a writable folder and try again.`);
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <Modal open onClose={close}>
      <ModalHeader
        title="Device health"
        badge={<Badge>Read-only</Badge>}
        subtitle="Built-in PowerShell skill"
        onClose={close}
        focusHeading
      />
      <div className="min-h-0 divide-y divide-[var(--color-border-soft)] overflow-y-auto px-6 text-sm text-[var(--color-text-soft)]">
        <div className="space-y-3 py-4">
          <p>Find devices that stopped syncing or count devices by compliance state. A model on this device follows <code>SKILL.md</code> to choose the PowerShell tools. Both scripts run without network access or Microsoft credentials.</p>
          <SegmentedControl
            ariaLabel="Device data"
            options={[{ id: "device-health-sample", label: "Sample devices", disabled: Boolean(busy) }, { id: "intune-device-health", label: "Intune devices", disabled: Boolean(busy) }]}
            value={slug}
            onValueChange={value => { if (isPortableSkill(value)) setSlug(value); }}
            fullWidth
          />
          <div aria-live="polite">
            {sample ? (
              <p>Try six fictional devices as of 31 January 2026. No organization or sign-in required.</p>
            ) : (
              <>
                <p>{tenant && serviceStatus(tenant, "intune") !== "missing" ? `Run against Intune in ${tenant.displayName}.` : "Connect Intune in the run review."} The skill uses only the device ID, name, last sync time and compliance state.</p>
                <p className="mt-1 break-all font-mono text-xs">DeviceManagementManagedDevices.Read.All</p>
              </>
            )}
          </div>
        </div>
        <div className="py-4"><SkillIsolation {...check} /></div>
        {check.status?.files.length ? (
          <div className="space-y-1 py-3">
            <h3 className="font-medium text-[var(--color-text)]">Skill files</h3>
            <p className="pb-1 text-xs">Export includes only the files below. It excludes your questions and Intune data.</p>
            {check.status.files.map(file => (
              <details key={file.name}>
                <summary className="cursor-pointer break-all rounded-md py-1 font-mono text-xs text-[var(--color-text)] hover:bg-[var(--color-hover)]">{file.name}</summary>
                <pre tabIndex={0} className="max-h-52 select-text overflow-auto whitespace-pre-wrap break-words rounded-lg bg-[var(--color-bg-raised)] p-3 font-mono text-xs">{file.content}</pre>
              </details>
            ))}
          </div>
        ) : null}
      </div>
      <div className="space-y-2 border-t border-[var(--color-border-soft)] px-6 py-4">
        {error && <p role="alert" className="break-words text-sm text-[var(--color-danger)]">{error}</p>}
        {exported && <p role="status" className="select-text break-all text-sm text-[var(--color-text-soft)]">{exported}</p>}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button disabled={Boolean(busy) || !check.status?.files.length} icon={<IconDownload />} onClick={() => void exportFolder()}>
            {busy === "export" ? "Exporting…" : "Export skill folder"}
          </Button>
          <Button variant="primary" disabled={Boolean(busy)} onClick={() => void review()}>
            {busy === "install" ? "Opening review…" : installed ? "Review run" : "Add and review"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export function SkillQuestion({ value, onChange, disabled }: { value: string; onChange: (value: string) => void; disabled: boolean }) {
  const invalid = !validSkillQuestion(value);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor="skill-question" className="text-sm font-medium">Question for this run</label>
        <span id="skill-question-limit" className={`text-xs ${invalid ? "text-[var(--color-danger)]" : "text-[var(--color-text-muted)]"}`}>
          {value.length > QUESTION_LIMIT ? "Shorten your question. " : invalid ? "Enter a question. " : ""}{value.length}/{QUESTION_LIMIT}
        </span>
      </div>
      <textarea
        id="skill-question" rows={2} maxLength={QUESTION_LIMIT} value={value} data-autofocus
        disabled={disabled} required aria-invalid={invalid} aria-describedby="skill-question-limit"
        onChange={event => onChange(event.target.value)}
        className="block min-h-16 w-full resize-y rounded-lg bg-[var(--color-surface)] px-3 py-2 text-base text-[var(--color-text)] ring-1 ring-[var(--color-border)] focus:outline-none focus:ring-2 focus:ring-[var(--color-focus)]"
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={disabled} onClick={() => onChange(STALE_QUESTION)}>No sync in 30 days</Button>
        <Button size="sm" disabled={disabled} onClick={() => onChange(DEVICE_HEALTH_QUESTIONS.compliance)}>Compliance breakdown</Button>
        <Button size="sm" disabled={disabled} onClick={() => onChange(DEVICE_HEALTH_QUESTIONS.both)}>Check both</Button>
      </div>
    </div>
  );
}

// Only offer models that can run on this computer under the current IT policy.
// The host rechecks the selected model before it admits the run.
export function skillModelOptions(state: AppState) {
  return state.providers.flatMap(provider => {
    if (provider.status !== "connected" || provider.modelsFromPolicy || !isProviderImplemented(provider.id) ||
        !managedProviderAllowed(state.managedPolicy, provider.id)) return [];
    const locked = managedLockedModel(state.managedPolicy, provider.id);
    return provider.models.filter(model => isOnDeviceModel(provider, model) && !isPlaceholderModel(model) &&
      (locked === undefined || locked === model)).map(model => ({
      providerId: provider.id, model, label: `${provider.name} · ${providerModelLabel(provider, model)}`,
    }));
  });
}

export interface SkillReview {
  question: string;
  onQuestion: (value: string) => void;
  models: ReturnType<typeof skillModelOptions>;
  onSelectModel: (providerId: ProviderId, model: string) => void;
}

export function SkillModelPicker({ skill, providerId, model, disabled }: {
  skill: SkillReview; providerId: ProviderId; model: string | undefined; disabled: boolean;
}) {
  const selected = skill.models.findIndex(item => item.providerId === providerId && item.model === model);
  return (
    <>
      {skill.models.length ? (
        <Select aria-label="On-device model" className="w-full" disabled={disabled} value={selected}
          onChange={event => {
            const item = skill.models[Number(event.target.value)];
            if (item) skill.onSelectModel(item.providerId, item.model);
          }}>
          {selected === -1 && <option value={-1} disabled>Choose an on-device model</option>}
          {skill.models.map((item, index) => <option key={`${item.providerId}:${item.model}`} value={index}>{item.label}</option>)}
        </Select>
      ) : <span>No on-device model is ready.</span>}
      <p className={`mt-1 text-xs ${selected === -1 ? "text-[var(--color-text-muted)]" : "text-[var(--color-success)]"}`}>
        {selected === -1 ? "Only models running on this device can use the skill." : "Your question and the results stay on this device."}
      </p>
    </>
  );
}
