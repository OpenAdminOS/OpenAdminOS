import { OLLAMA_CLOUD_LOCATION, activeModelProvider, isRemoteBackedModel } from "@openadminos/agent-sdk";
import { useEffect, useRef, useState } from "react";
import { Button } from "./Button";
import { IconChevronDown, IconCloud, IconHardDrive, IconPlay } from "./icons";
import { isProviderImplemented } from "../shared/providers";
import { providerModelLabel, type ProviderId, type ProviderSummary } from "../shared/openAdminOS";
import { PROVIDER_STATUS_LABELS, providerDisplayStatus } from "../shared/provider-status";
import { modelTrustNote, promptsGoTo } from "../copy";
import { Badge } from "./ui";

interface RunWithChoice {
  providerId?: ProviderId;
  model?: string;
}

/**
 * Split button next to "Run agent". The primary click runs with the
 * globally-active provider and the resolved-default model (agent's
 * preferred → user's pinned → provider's first). The chevron opens a
 * menu so the user can pin this single run to a different provider or
 * a specific model within a provider.
 *
 * Hidden entirely when only one implemented provider with one (or
 * zero) installed model exists, because there's nothing to pick.
 */
export function RunWithMenu({
  providers,
  activeProviderId,
  activeModelByProviderId,
  onRun,
  disabled = false,
  variant = "primary",
  label = "Run agent",
}: {
  providers: ProviderSummary[];
  activeProviderId: ProviderId;
  activeModelByProviderId?: Partial<Record<ProviderId, string>>;
  onRun: (choice?: RunWithChoice) => void;
  disabled?: boolean;
  variant?: "primary" | "secondary";
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);
  const focusMenuTrigger = () => ref.current?.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]')?.focus();

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", onClick);
    return () => window.removeEventListener("mousedown", onClick);
  }, [open]);

  const implemented = providers.filter((p) => isProviderImplemented(p.id));
  const totalChoices = implemented.reduce(
    (acc, provider) => acc + Math.max(1, (provider.models ?? []).length),
    0,
  );

  // No menu when there's nothing meaningful to pick, unless a model the account cannot use needs its reason shown.
  const hasUnavailable = implemented.some((provider) => (provider.unavailableModels?.length ?? 0) > 0);
  if (totalChoices <= 1 && !hasUnavailable) {
    return (
      <Button
        variant={variant}
        size="md"
        leadingIcon={<IconPlay size={12} />}
        onClick={() => onRun()}
        disabled={disabled}
      >
        {label}
      </Button>
    );
  }

  return (
    <div ref={ref} className="relative inline-flex" onKeyDown={(event) => {
      if (open && event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        focusMenuTrigger();
      }
    }}>
      <Button
        variant={variant}
        size="md"
        leadingIcon={<IconPlay size={12} />}
        onClick={() => onRun()}
        disabled={disabled}
        className="!rounded-r-none !pr-3"
      >
        {label}
      </Button>
      <Button
        variant={variant}
        size="md"
        onClick={() => setOpen((value) => !value)}
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Choose provider or model for this run"
        title="Run with a specific provider or model"
        className="!rounded-l-none !border-l !border-[var(--color-bg)]/30 !px-2"
      >
        <IconChevronDown size={11} aria-hidden="true" />
      </Button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 top-[calc(100%+6px)] z-30 w-[320px] max-sm:left-0 max-sm:right-auto max-sm:w-[260px] overflow-hidden rounded-xl bg-[var(--color-bg-elevated)] shadow-[var(--shadow-modal)] ring-1 ring-[var(--color-border-strong)] animate-fade-in-scale"
        >
          <button
            onClick={() => {
              focusMenuTrigger();
              onRun();
              setOpen(false);
            }}
            className="flex w-full items-start gap-3 border-b border-[var(--color-border-soft)] px-3 py-2.5 text-left transition-colors hover:bg-[var(--color-surface-hover)]"
          >
            <span className="mt-0.5">
              <IconPlay size={12} className="text-[var(--color-accent)]" />
            </span>
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block text-base font-medium text-[var(--color-text)]">
                Run with current defaults
              </span>
              <span className="mt-0.5 block truncate text-xs text-[var(--color-text-muted)]">
                Active provider · agent's preferred model when installed
              </span>
            </span>
          </button>

          <div className="max-h-[360px] overflow-y-auto py-1">
            {providers.map((provider) => {
              const enabled = isProviderImplemented(provider.id);
              const isActive = provider.id === activeProviderId;
              const models = provider.models ?? [];
              const pinnedModel = activeModelByProviderId?.[provider.id];
              const headerProvider = activeModelProvider(provider, activeModelByProviderId);

              return (
                <div
                  key={provider.id}
                  className="border-b border-[var(--color-border-soft)] last:border-b-0"
                >
                  <div className="flex items-center gap-2 px-3 pt-2 pb-1 text-xs font-medium text-[var(--color-text-muted)]">
                    {headerProvider.isLocal ? (
                      <IconHardDrive
                        size={11}
                        className="text-[var(--color-success)]"
                      />
                    ) : (
                      <IconCloud size={11} className="text-[var(--color-info)]" />
                    )}
                    <span>{headerProvider.name}</span>
                    {isActive && enabled && (
                      <Badge tone="info">Active</Badge>
                    )}
                    {!enabled && (
                      <Badge tone="neutral">{PROVIDER_STATUS_LABELS.unavailable}</Badge>
                    )}
                  </div>

                  {!headerProvider.isLocal && (
                    <p className="px-3 pb-1 text-xs text-[var(--color-text-muted)]">{promptsGoTo(headerProvider)}</p>
                  )}
                  {!enabled ? null : models.length === 0 && !provider.unavailableModels?.length ? (
                    <div className="px-3 pb-2 text-xs text-[var(--color-text-muted)]">
                      {PROVIDER_STATUS_LABELS[providerDisplayStatus(provider)]}
                    </div>
                  ) : (
                    <div className="pb-1">
                      {models.map((model) => {
                        const isPinned = model === pinnedModel;
                        const trustNote = isRemoteBackedModel(provider, model) ? OLLAMA_CLOUD_LOCATION : modelTrustNote(provider.id, model);
                        return (
                          <button
                            key={model}
                            onClick={() => {
                              focusMenuTrigger();
                              onRun({ providerId: provider.id, model });
                              setOpen(false);
                            }}
                            className="flex w-full items-center gap-3 px-3 py-1.5 text-left transition-colors hover:bg-[var(--color-surface-hover)]"
                          >
                            <span
                              className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${
                                isPinned
                                  ? "bg-[var(--color-accent)]"
                                  : "bg-[var(--color-text-muted)]/40"
                              }`}
                            />
                            <span title={model} className="min-w-0 flex-1">
                              <span className="block truncate font-mono text-sm text-[var(--color-text-soft)]">{providerModelLabel(provider, model)}</span>
                              {trustNote ? (
                                <span className="block text-xs text-[var(--color-text-muted)]">{trustNote}</span>
                              ) : null}
                            </span>
                            {isPinned && (
                              <Badge tone="info">Default</Badge>
                            )}
                          </button>
                        );
                      })}
                      {(provider.unavailableModels ?? []).map((unavailable) => (
                        <button
                          key={`${unavailable.id}:unavailable`}
                          type="button"
                          aria-disabled="true"
                          onClick={(event) => event.preventDefault()}
                          className="flex w-full cursor-not-allowed items-start gap-3 px-3 py-1.5 text-left"
                        >
                          <span className="mt-1.5 inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--color-text-muted)]/40" />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-mono text-sm text-[var(--color-text-muted)]">{providerModelLabel(provider, unavailable.id)}</span>
                            <span className="block text-xs text-[var(--color-text-muted)]">{unavailable.reason}</span>
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
