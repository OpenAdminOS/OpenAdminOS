import { activeOrganizationOf, REDACTION_CATEGORIES, REDACTION_EXAMPLES, type RedactionSettingChange, OLLAMA_CLOUD_NAME, isRemoteBackedModel, providerForModel } from "@openadminos/agent-sdk";
import { ProviderLogo } from "../components/ProviderLogo";
import { EnterpriseSettingsSections } from "../components/EnterpriseSettingsSections";
import { THEMES, useAppearance } from "../styles/appearance";
import { useAnswerFont } from "../styles/answer-font";
import { useDensity } from "../styles/density";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Navigate, useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { PageHeader } from "../components/AppShell";
import { Select } from "../components/Select";
import { Card } from "../components/Card";
import { Pill, StatusDot } from "../components/Pill";
import { Button } from "../components/Button";
import { Modal, ModalHeader } from "../components/Modal";
import { OutputJsonBlock } from "../components/OutputPane";
import { useReportIssue } from "../components/ReportIssueModal";
import {
  IconCheck,
  IconChat,
  IconCloud,
  IconExternal,
  IconHardDrive,
  IconHash,
  IconLogo,
  IconLock,
  IconMicrophone,
  IconRefresh,
  IconSearch,
  IconSettings,
  IconShield,
  IconSparkle,
  IconWarning,
} from "../components/icons";
import {
  DEFAULT_DRIFT_RETENTION_DAYS,
  DEFAULT_RUN_HISTORY_RETENTION_KEEP_DAYS,
  DEFAULT_RUN_HISTORY_RETENTION_KEEP_LAST_RUNS,
  providerModelLabel,
  machineTrustLabel,
  resolveProviderDefaultModel,
  DEFAULT_AZURE_OPENAI_API_VERSION,
  type AuditLogExportFormat,
  type AuditLogStatus,
  type AzureOpenAIProviderConfig,
  type ChatInvestigationMode,
  type ChatInvestigationSettings,
  type CompanionLaunchSettings,
  type DesktopMcpSetupClient,
  type DesktopMcpSetupStatus,
  type DriftHistoryPruneResult,
  type DriftRetentionSettings,
  type GraphCacheStatus,
  type GatewayPublicStatus,
  type LocalDataSummary,
  isManagedSettingLocked,
  managedLockedModel,
  type ManagedPolicyStatus,
  type ProviderId,
  type ProviderTestResult,
  type ProviderSummary,
  type ReleaseDiagnostics,
  type RetrievalStatus,
  type RunHistoryPruneResult,
  type RunHistoryRetentionSettings,
  type SandboxSettings,
  type SchedulerLaunchSettings,
  type SelfTrainingSettings,
  type SelfTrainingSuggestion,
  type SetAzureOpenAIProviderConfigInput,
  type TenantRecord,
  type TrustState,
  type UpdateChannelSettings,
  type UpdateState,
} from "../shared/openAdminOS";
import { UPDATE_UNAVAILABLE_DETAIL, isNightlyVersion } from "../shared/update-channel";
import { GATEWAY_TENANT_NOT_CONNECTED_COPY } from "../shared/gateway-copy";
import { copyTextToClipboard } from "../shared/clipboard";
import { isProviderImplemented } from "../shared/providers";
import { PROVIDER_STATUS_LABELS, providerDisplayStatus, type ProviderDisplayStatus } from "../shared/provider-status";
import { providerInstallGuideUrl } from "../shared/providers";
import { detectedHostedProviders } from "../shared/provider-detection";
import {
  OFFICIAL_REGISTRY_SOURCE,
  formatRegistrySource,
  isOfficialRegistrySource,
  normalizeRegistrySourceForComparison,
} from "../shared/registry-source";
import { DetectedHostedProviders } from "../components/provider-setup/DetectedHostedProviders";
import { ManagedPolicyPanel, SetByItBadge } from "../components/ManagedPolicy";
import { ScanAgainButton } from "../setup/FirstRunScan";
import { useAppState, useUpdateStateOptional } from "../state";
import { useSetupFlow } from "../setup/SetupFlowContext";
import { createPendingIntent, type PendingIntent } from "../setup/pending-intent";
import {
  COPILOT_FUSION_DETAIL,
  modelTrustNote,
  promptsGoTo,
  providerDataLocationDetail,
  SETTINGS_ITEMS,
  SETTINGS_SECTIONS,
  TRADEMARK_NOTICE,
  SETTINGS_SECTIONS_MOVED_TO_CONNECTIONS,
  searchSettings,
  searchSettingsLinks,
  type SettingsLinkResult,
  type SettingsSearchResult,
  userFacingErrorReason,
  type SettingsSectionId,
} from "../copy";
import { isLocalModelProvider, LocalModelBrowser, LocalModelRecommendations } from "./LocalModelRecommendations";
import { DataSettingsSection } from "./Cache";
import { NovaSettingsSection, showCallAssistSetting } from "./NovaSettingsSection";
import { MachinesSettings } from "./MachinesSettings";
import { SettingRow, SettingsFilterContext } from "./SettingRow";
import {
  Badge,
  type BadgeTone,
  Button as UiButton,
  KeyValue,
  SegmentedControl,
  Switch,
} from "../components/ui";

interface RunHistoryRetentionDraft {
  neverPrune: boolean;
  keepLastRunsEnabled: boolean;
  keepLastRuns: number;
  keepDaysEnabled: boolean;
  keepDays: number;
}

interface DriftRetentionDraft {
  neverPrune: boolean;
  keepDays: number;
}

function settingsSectionIcon(section: SettingsSectionId) {
  switch (section) {
    case "providers": return <IconCloud size={14} />;
    case "local-models": return <IconHardDrive size={14} />;
    case "data": return <IconHardDrive size={14} />;
    case "chat": return <IconChat size={14} />;
    case "nova": return <IconMicrophone size={14} />;
    case "gateway": return <IconHash size={14} />;
    case "general": return <IconSettings size={14} />;
    case "appearance": return <IconSparkle size={14} />;
    case "privacy": return <IconShield size={14} />;
    case "about": return <IconCheck size={14} />;
  }
}

function scrollWithinSettings(
  root: HTMLElement,
  target: HTMLElement,
  block: "start" | "center" = "start",
) {
  const rootRect = root.getBoundingClientRect();
  const targetRect = target.getBoundingClientRect();
  const centeredOffset = block === "center"
    ? Math.max(20, (root.clientHeight - targetRect.height) / 2)
    : 20;
  const top = Math.max(
    0,
    root.scrollTop + targetRect.top - rootRect.top - centeredOffset,
  );
  if (typeof root.scrollTo === "function") root.scrollTo({ top, behavior: "auto" });
  else root.scrollTop = top;
}

export default function Settings() {
  const navigate = useNavigate();
  const location = useLocation();
  const { section: sectionPath } = useParams<{ section?: string }>();
  const [searchParams] = useSearchParams();
  const legacySectionParam = searchParams.get("section");
  const sectionParam = sectionPath ?? legacySectionParam;
  const initialSection = SETTINGS_SECTIONS.some((entry) => entry.id === sectionParam)
    ? (sectionParam as SettingsSectionId)
    : "providers";
  const [section, setSection] = useState<SettingsSectionId>(initialSection);
  const [settingsQuery, setSettingsQuery] = useState("");
  const [activeSearchIndex, setActiveSearchIndex] = useState(0);
  const settingsSearchInputRef = useRef<HTMLInputElement | null>(null);
  /** Set when the admin picks a section or result, so its heading takes focus. */
  const deliberateSelectionRef = useRef(false);
  const scrollRootRef = useRef<HTMLDivElement | null>(null);
  const {
    state,
    loading,
    setActiveProvider,
    setActiveModel,
    setRegistrySource,
    setAutomaticNetworkRequestsEnabled,
    setRegistryInstallCountsEnabled,
    refresh,
  } = useAppState();
  const showCallAssist = showCallAssistSetting(state.novaCallAssistAvailable, state.novaProfile);
  // Settings results first, then topics that moved to Connections.
  const settingsResults = useMemo<Array<SettingsSearchResult | SettingsLinkResult>>(
    () => [
      ...searchSettings(settingsQuery).filter(result => result.id !== "nova-call-assist" || showCallAssist),
      ...searchSettingsLinks(settingsQuery),
    ],
    [settingsQuery, showCallAssist],
  );
  // An explicit refresh checks every provider in full, also right after the first-run scan.
  const refreshProviders = useCallback(async () => {
    await window.openAdminOS?.refreshProviders?.();
    await refresh();
  }, [refresh]);
  const settingsSections = SETTINGS_SECTIONS;
  const [browseRuntime, setBrowseRuntime] = useState<ProviderId>();
  const localRuntimes = state.providers.filter(isLocalModelProvider);
  const browsing = localRuntimes.find(provider => provider.id === browseRuntime);

  useEffect(() => {
    if (SETTINGS_SECTIONS.some((entry) => entry.id === sectionParam)) {
      setSection(sectionParam as SettingsSectionId);
      return;
    }
    if (sectionPath !== undefined) {
      setSection("providers");
      navigate("/settings/providers", { replace: true });
    }
  }, [navigate, sectionParam, sectionPath]);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const root = scrollRootRef.current;
    if (!root) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((left, right) => left.boundingClientRect.top - right.boundingClientRect.top);
        const id = visible[0]?.target.getAttribute("data-settings-section");
        if (id && SETTINGS_SECTIONS.some((entry) => entry.id === id)) {
          setSection(id as SettingsSectionId);
        }
      },
      { root, rootMargin: "-10% 0px -70% 0px", threshold: [0, 0.1, 0.5] },
    );
    root
      .querySelectorAll<HTMLElement>("[data-settings-section]")
      .forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [settingsQuery]);

  useEffect(() => {
    setActiveSearchIndex(0);
  }, [settingsQuery]);

  const showPolicyAnchor = location.hash === "#it-policy" && Boolean(state.managedPolicy);
  const targetId = searchParams.get("target");
  useEffect(() => {
    if (!SETTINGS_SECTIONS.some((entry) => entry.id === sectionParam)) return;
    const root = scrollRootRef.current;
    if (!root) return;
    // A previous search can hide the destination of a sidebar or palette selection.
    setSettingsQuery("");
    let frame = 0;
    let focused = false;
    let lastScrollTop: number | undefined;
    let highlighted: HTMLElement | null = null;
    let highlightTimer = 0;
    const applyScroll = () => {
      // Let the admin scroll away even if an earlier section is still loading.
      if (lastScrollTop !== undefined && root.scrollTop !== lastScrollTop) return;
      const heading = document.getElementById(`settings-heading-${sectionParam}`);
      if (!(heading instanceof HTMLElement)) return;
      const row = targetId ? document.getElementById(`setting-${targetId}`) : null;
      const policyAnchor = showPolicyAnchor ? document.getElementById("it-policy") : null;
      const destination = row ?? policyAnchor ?? heading.closest<HTMLElement>("[data-settings-section]") ?? heading;
      scrollWithinSettings(root, destination, row ? "center" : "start");
      lastScrollTop = root.scrollTop;
      if (row && !highlighted) {
        highlighted = row;
        row.dataset.highlighted = "true";
        highlightTimer = window.setTimeout(() => delete row.dataset.highlighted, 1800);
      }
      // Focus moves to the section once, and never away from a field the
      // admin is already using, such as the settings search.
      // A deliberate choice (a search result or a section in the list)
      // always moves focus to the section.
      const elsewhere =
        document.activeElement instanceof HTMLElement &&
        document.activeElement !== document.body &&
        !root.contains(document.activeElement);
      const focusTarget = row ?? policyAnchor?.querySelector<HTMLElement>("h2") ?? heading;
      if (!focused && (deliberateSelectionRef.current || !elsewhere)) focusTarget.focus({ preventScroll: true });
      deliberateSelectionRef.current = false;
      focused = true;
    };
    const scheduleScroll = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(applyScroll);
    };
    scheduleScroll();
    const content = root.firstElementChild;
    const resizeObserver =
      typeof ResizeObserver !== "undefined" && content instanceof HTMLElement
        ? new ResizeObserver(scheduleScroll)
        : null;
    resizeObserver?.observe(content as HTMLElement);
    const stopObserving = window.setTimeout(() => resizeObserver?.disconnect(), 1_500);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(stopObserving);
      window.clearTimeout(highlightTimer);
      if (highlighted) delete highlighted.dataset.highlighted;
      resizeObserver?.disconnect();
    };
  }, [location.key, sectionParam, showPolicyAnchor, targetId]);

  const selectSettingsTarget = (target: {
    section: SettingsSectionId;
    id?: string;
  }) => {
    deliberateSelectionRef.current = true;
    setSection(target.section);
    navigate(
      target.id
        ? `/settings/${target.section}?target=${encodeURIComponent(target.id)}`
        : `/settings/${target.section}`,
    );
  };

  const visibleSectionIds = useMemo(() => {
    if (!settingsQuery.trim()) {
      return new Set<SettingsSectionId>(SETTINGS_SECTIONS.map((entry) => entry.id));
    }
    return new Set<SettingsSectionId>(
      settingsResults.flatMap((result) => (result.kind === "link" ? [] : [result.section])),
    );
  }, [settingsQuery, settingsResults]);

  const onSettingsSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveSearchIndex((index) => Math.min(index + 1, settingsResults.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveSearchIndex((index) => Math.max(0, index - 1));
    } else if (event.key === "Home") {
      event.preventDefault();
      setActiveSearchIndex(0);
    } else if (event.key === "End") {
      event.preventDefault();
      setActiveSearchIndex(Math.max(0, settingsResults.length - 1));
    } else if (event.key === "Enter") {
      const result = settingsResults[activeSearchIndex];
      if (!result) return;
      event.preventDefault();
      if (result.kind === "link") navigate(result.route);
      else
        selectSettingsTarget({
          section: result.section,
          ...(result.kind === "setting" ? { id: result.id } : {}),
        });
      setSettingsQuery("");
    } else if (event.key === "Escape") {
      setSettingsQuery("");
    }
  };

  // Settings, Tenants and Settings, Connectors moved to Connections. A
  // legacy `?section=` link lands there with its connector deep link kept.
  if (
    sectionParam &&
    (SETTINGS_SECTIONS_MOVED_TO_CONNECTIONS as readonly string[]).includes(sectionParam)
  ) {
    const query = new URLSearchParams(location.search);
    query.delete("section");
    query.delete("target");
    return (
      <Navigate
        to={{ pathname: "/connections", search: query.toString() ? `?${query.toString()}` : "", hash: location.hash }}
        replace
      />
    );
  }

  return (
    <>
      <PageHeader title="Settings" wide />
      <div className="settings-page flex min-h-0 flex-1 max-sm:flex-col">
        <nav aria-label="Settings sections" className="settings-nav sticky top-0 flex w-[190px] shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-[var(--color-border-soft)] px-3 py-5 max-sm:relative max-sm:grid max-sm:w-full max-sm:grid-cols-9 max-sm:border-r-0 max-sm:py-2">
          <div className="relative mb-3 max-sm:col-span-9 max-sm:mb-1">
            <IconSearch
              size={13}
              aria-hidden="true"
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)]"
            />
            <label htmlFor="settings-search" className="sr-only">
              Search settings
            </label>
            <input
              id="settings-search"
              ref={settingsSearchInputRef}
              name="settings-search"
              type="search"
              role="combobox"
              aria-expanded={settingsQuery.trim().length > 0}
              aria-controls="settings-search-results"
              aria-autocomplete="list"
              aria-activedescendant={
                settingsResults[activeSearchIndex]
                  ? `settings-search-result-${settingsResults[activeSearchIndex]!.id}`
                  : undefined
              }
              autoComplete="off"
              value={settingsQuery}
              onChange={(event) => setSettingsQuery(event.target.value)}
              onKeyDown={onSettingsSearchKeyDown}
              placeholder="Search settings"
              className="h-8 w-full rounded-lg bg-[var(--color-bg-raised)] pl-8 pr-2 text-sm text-[var(--color-text)] ring-1 ring-[var(--color-border-soft)] placeholder:text-[var(--color-text-placeholder)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]"
            />
            {settingsQuery.trim() && (
              <div
                id="settings-search-results"
                role="listbox"
                aria-label="Settings search results"
                className="absolute inset-x-0 top-10 z-20 max-h-[320px] overscroll-contain overflow-y-auto rounded-lg bg-[var(--color-bg-elevated)] p-1 shadow-[var(--shadow-modal)] ring-1 ring-[var(--color-border-strong)]"
              >
                {settingsResults.length === 0 ? (
                  <div role="status" className="px-3 py-4 text-sm leading-5 text-[var(--color-text-muted)]">
                    No matching setting. Try provider, cache, or privacy.
                  </div>
                ) : (
                  settingsResults.map((result, index) => (
                    <button
                      key={result.id}
                      id={`settings-search-result-${result.id}`}
                      type="button"
                      role="option"
                      aria-selected={index === activeSearchIndex}
                      tabIndex={-1}
                      onMouseEnter={() => setActiveSearchIndex(index)}
                      onClick={() => {
                        if (result.kind === "link") navigate(result.route);
                        else
                          selectSettingsTarget({
                            section: result.section,
                            ...(result.kind === "setting" ? { id: result.id } : {}),
                          });
                        setSettingsQuery("");
                      }}
                      className={`block w-full rounded-md px-2.5 py-2 text-left ${
                        index === activeSearchIndex
                          ? "bg-[var(--color-surface-hover)]"
                          : "hover:bg-[var(--color-surface)]"
                      }`}
                    >
                      <span className="block text-sm font-medium text-[var(--color-text)]">
                        {result.title}
                      </span>
                      <span className="mt-0.5 block line-clamp-2 text-xs leading-4 text-[var(--color-text-muted)]">
                        {result.description}
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
          {settingsSections.map((s) => (
            <button
              key={s.id}
              onClick={() => selectSettingsTarget({ section: s.id })}
              aria-current={s.id === section ? "location" : undefined}
              title={s.title}
              className={`flex min-h-8 items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm font-medium transition-colors max-sm:justify-center max-sm:px-0 ${
                s.id === section
                  ? "bg-[var(--color-active)] text-[var(--color-text)]"
                  : "text-[var(--color-text-soft)] hover:bg-[var(--color-hover)] hover:text-[var(--color-text)]"
              }`}
            >
              <span className="inline-flex w-4 shrink-0 justify-center text-[var(--color-text-muted)]">{settingsSectionIcon(s.id)}</span>
              <span className="max-sm:sr-only">{s.title}</span>
            </button>
          ))}
        </nav>
        <div ref={scrollRootRef} className="app-page-body min-w-0 flex-1 overflow-y-auto animate-fade-in">
          {settingsQuery.trim() && settingsResults.length === 0 ? (
            <div role="status" className="rounded-[10px] bg-[var(--color-surface)] px-6 py-10 text-center text-base text-[var(--color-text-muted)] ring-1 ring-[var(--color-border)]">
              No settings match this search. Try provider, cache, or privacy.
            </div>
          ) : null}
          {browsing ? <LocalModelBrowser provider={browsing} providers={localRuntimes} policy={state.managedPolicy}
            activeProviderId={state.activeProviderId} onBrowse={setBrowseRuntime} onClose={() => setBrowseRuntime(undefined)}
            onSetProvider={setActiveProvider} onSetModel={setActiveModel} onRefresh={refresh} /> : null}
          <div className="settings-content mx-auto max-w-[680px] space-y-10 pb-16">
            <SettingsPageSection
              id="providers"
              visible={visibleSectionIds.has("providers")}
              query={settingsQuery}
              action={
                <div className="flex items-center gap-2">
                  <ScanAgainButton />
                  <UiButton variant="ghost" size="sm" onClick={() => void refreshProviders()}>Refresh providers</UiButton>
                </div>
              }
            >
              {state.managedPolicy ? (
                <div className="mb-4 max-w-[1040px]">
                  <ManagedPolicyPanel policy={state.managedPolicy} />
                </div>
              ) : null}
              <ProvidersSection
                policy={state.managedPolicy}
                providers={state.providers}
                activeProviderId={state.activeProviderId}
                activeModelByProviderId={state.activeModelByProviderId}
                showLocalModels={!loading}
                onBrowse={setBrowseRuntime}
                onSetActiveProvider={setActiveProvider}
                onSetActiveModel={setActiveModel}
                onProviderConfigSaved={refresh}
              />
            </SettingsPageSection>
            <SettingsPageSection id="local-models" visible={visibleSectionIds.has("local-models")} query={settingsQuery}>
              <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-3.5">
                <div className="min-w-[220px] flex-1">
                  <h3 className="text-base font-semibold">On this device</h3>
                  <p className="mt-1 text-sm text-[var(--color-text-muted)]">
                    {localRuntimes.length ? "Check hardware fit, download a model and measure its speed with local sample text."
                      : "Set up Ollama or LM Studio on this device in Providers to browse models."}
                  </p>
                </div>
                {localRuntimes.length && window.openAdminOS?.getLocalModelRecommendations ? (
                  <UiButton size="sm" onClick={() => setBrowseRuntime((localRuntimes.find(item => item.id === state.activeProviderId)
                    ?? localRuntimes.find(item => item.status === "connected") ?? localRuntimes[0]).id)}>Browse local models</UiButton>
                ) : null}
              </div>
              <MachinesSettings policy={state.managedPolicy} />
            </SettingsPageSection>
            <SettingsPageSection id="data" visible={visibleSectionIds.has("data")} query={settingsQuery}>
              <DataSettingsSection />
            </SettingsPageSection>
            <SettingsPageSection id="chat" visible={visibleSectionIds.has("chat")} query={settingsQuery}>
              <ChatSettingsSectionV2 key={state.activeTenantId} />
            </SettingsPageSection>
            <SettingsPageSection id="nova" visible={visibleSectionIds.has("nova")} query={settingsQuery}>
              <NovaSettingsSection />
            </SettingsPageSection>
            <SettingsPageSection id="gateway" visible={visibleSectionIds.has("gateway")} query={settingsQuery}>
              <GatewaySection tenants={state.tenants} activeTenantId={state.activeTenantId} />
              <DesktopMcpClientSetup />
            </SettingsPageSection>
            <SettingsPageSection id="general" visible={visibleSectionIds.has("general")} query={settingsQuery}>
              <GeneralSection />
            </SettingsPageSection>
            <SettingsPageSection id="appearance" visible={visibleSectionIds.has("appearance")} query={settingsQuery}>
              <AppearanceSection />
            </SettingsPageSection>
            <SettingsPageSection id="privacy" visible={visibleSectionIds.has("privacy")} query={settingsQuery}>
              <PrivacySection
                trust={state.trust}
                registrySource={state.registrySource}
                registryRefreshError={state.registryRefreshError}
                lastRegistryRefresh={state.lastRegistryRefresh}
                automaticNetworkRequestsEnabled={state.automaticNetworkRequestsEnabled}
                registryInstallCountsEnabled={state.registryInstallCountsEnabled}
                policy={state.managedPolicy}
                onSetAutomaticNetworkRequestsEnabled={setAutomaticNetworkRequestsEnabled}
                onSetRegistrySource={setRegistrySource}
                onSetRegistryInstallCountsEnabled={setRegistryInstallCountsEnabled}
              />
            </SettingsPageSection>
            <EnterpriseSettingsSections query={settingsQuery} />
            <SettingsPageSection id="about" visible={visibleSectionIds.has("about")} query={settingsQuery}>
              <AboutSection />
            </SettingsPageSection>
          </div>
        </div>
      </div>
    </>
  );
}

function SettingsPageSection({
  id,
  visible,
  query,
  action,
  children,
}: {
  id: SettingsSectionId;
  visible: boolean;
  query: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  const entry = SETTINGS_SECTIONS.find((candidate) => candidate.id === id)!;
  const sectionMatch = searchSettings(query).some(
    (result) => result.kind === "section" && result.section === id,
  );
  if (!visible) return null;
  return (
    <section
      id={`settings-section-${id}`}
      data-settings-section={id}
      aria-labelledby={`settings-heading-${id}`}
      className="settings-section scroll-mt-5"
    >
      <div className="mb-2 flex min-h-8 items-center justify-between gap-4">
        <h2
          id={`settings-heading-${id}`}
          tabIndex={-1}
          className={`scroll-mt-5 text-md font-semibold text-[var(--color-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-focus)] ${query.trim() ? "rounded bg-[var(--color-accent-soft)] px-1" : ""}`}
        >
          {entry.title}
        </h2>
        {action ? <div className="shrink-0">{action}</div> : null}
      </div>
      <SettingsFilterContext.Provider value={{ query, sectionMatch }}>
        {children}
      </SettingsFilterContext.Provider>
    </section>
  );
}

export function RunProviderSettings({ onSelection }: {
  onSelection: (id: ProviderId, model?: string | null) => void;
}) {
  const { state, loading, setActiveProvider, setActiveModel, refresh } = useAppState();
  return (
    <ProvidersSection
      policy={state.managedPolicy}
      providers={state.providers}
      activeProviderId={state.activeProviderId}
      activeModelByProviderId={state.activeModelByProviderId}
      showLocalModels={!loading}
      onSetActiveProvider={async id => {
        await setActiveProvider(id);
        onSelection(id);
      }}
      onSetActiveModel={async (id, model) => {
        await setActiveModel(id, model);
        onSelection(id, model);
      }}
      onProviderConfigSaved={refresh}
    />
  );
}

function ProvidersSection({
  policy,
  providers,
  activeProviderId,
  activeModelByProviderId,
  showLocalModels,
  onBrowse,
  onSetActiveProvider,
  onSetActiveModel,
  onProviderConfigSaved,
}: {
  policy: ManagedPolicyStatus | undefined;
  providers: ProviderSummary[];
  activeProviderId: ProviderId;
  activeModelByProviderId: Partial<Record<ProviderId, string>> | undefined;
  showLocalModels: boolean;
  onBrowse?: (runtime: ProviderId) => void;
  onSetActiveProvider: (id: ProviderId) => Promise<void>;
  onSetActiveModel: (id: ProviderId, model: string | null) => Promise<void>;
  onProviderConfigSaved: () => Promise<void>;
}) {
  // Ready hosted providers lead when no local one is ready, and are never
  // made active without the user's click.
  const detected = detectedHostedProviders(providers, activeProviderId);
  const detectedIds = new Set(detected.map((provider) => provider.id));
  const localModelProviders = providers.filter(isLocalModelProvider);
  const ordered = [
    ...providers.filter((provider) => detectedIds.has(provider.id)),
    ...providers.filter((provider) => !detectedIds.has(provider.id)),
  ].filter(provider => provider.id !== "windows-ai" || window.openAdminOS?.platform === "windows" || activeProviderId === provider.id);
  return (
    <div className="max-w-[1040px]">
      <DetectedHostedProviders
        className="mb-4"
        providers={detected}
        onSelect={(id) => onSetActiveProvider(id)}
      />
      <fieldset className="overflow-hidden rounded-[10px] bg-[var(--color-surface)] ring-1 ring-[var(--color-border)]">
        <legend className="sr-only">Active provider</legend>
        {ordered.map((provider) => (
          <ProviderRow
            key={provider.id}
            policy={policy}
            provider={provider}
            activeProviderId={activeProviderId}
            activeModel={activeModelByProviderId?.[provider.id]}
            localModelProviders={localModelProviders}
            showLocalModels={showLocalModels}
            onBrowse={onBrowse}
            onSetActiveProvider={onSetActiveProvider}
            onSetActiveModel={onSetActiveModel}
            onRefresh={onProviderConfigSaved}
          />
        ))}
      </fieldset>
    </div>
  );
}

const PROVIDER_STATUS_TONES: Record<ProviderDisplayStatus, BadgeTone> = {
  ready: "success",
  checking: "info",
  "not-checked": "neutral",
  "not-installed": "neutral",
  "not-running": "neutral",
  "signed-out": "danger",
  "check-required": "warning",
  "no-model": "neutral",
  "not-configured": "neutral",
  "could-not-check": "danger",
  unavailable: "neutral",
  "access-denied": "danger",
  "unsupported-version": "danger",
};

function ProviderRow({
  policy,
  provider,
  activeProviderId,
  activeModel,
  localModelProviders,
  showLocalModels,
  onBrowse,
  onSetActiveProvider,
  onSetActiveModel,
  onRefresh,
}: {
  policy: ManagedPolicyStatus | undefined;
  provider: ProviderSummary;
  activeProviderId: ProviderId;
  activeModel: string | undefined;
  localModelProviders: ProviderSummary[];
  showLocalModels: boolean;
  onBrowse?: (runtime: ProviderId) => void;
  onSetActiveProvider: (id: ProviderId) => Promise<void>;
  onSetActiveModel: (id: ProviderId, model: string | null) => Promise<void>;
  onRefresh: () => Promise<void>;
}) {
  const isActive = provider.id === activeProviderId;
  // The IT policy file can fix the provider and its model; the host refuses any other choice too.
  const providerLocked = isManagedSettingLocked(policy, "defaultProvider");
  const modelLocked = managedLockedModel(policy, provider.id) !== undefined;
  const implemented = isProviderImplemented(provider.id);
  const installedModels = provider.models ?? [];
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ProviderTestResult | null>(null);
  const [expanded, setExpanded] = useState(false);
  const effectiveModel = resolveProviderDefaultModel(
    provider,
    activeModel ? { [provider.id]: activeModel } : undefined,
  ).model;
  const [settingUp, setSettingUp] = useState(false);
  const [setupError, setSetupError] = useState<string>();
  const setup = async () => {
    setSettingUp(true);
    setSetupError(undefined);
    try {
      if (!window.openAdminOS?.setupWindowsAi) throw new Error("Update OpenAdminOS to install Windows AI.");
      await window.openAdminOS.setupWindowsAi();
      await onRefresh();
    } catch (error) {
      const reason = error instanceof Error ? hostErrorMessage(error) : "";
      setSetupError(reason || "Windows AI setup failed. Check Windows Update and refresh providers.");
    } finally {
      setSettingUp(false);
    }
  };
  const canTest = implemented && (provider.id !== "windows-ai" || provider.status === "connected") && provider.status !== "not-installed" && provider.cli?.state !== "unsupported-version";
  const canActivate = implemented && (
    provider.status === "connected" ||
    (provider.status === "available" && !provider.cli)
  );
  // A hosted provider names where its prompts go, like every other surface.
  const modelProvider = providerForModel(provider, effectiveModel);
  const kind = modelProvider.id === "machines" ? machineTrustLabel(modelProvider)
    : modelProvider.isLocal ? "Local" : promptsGoTo(modelProvider);
  const status = testing ? "checking" : providerDisplayStatus(provider);

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const result = await window.openAdminOS?.testProvider(provider.id, effectiveModel);
      if (result) setTestResult(result);
      await onRefresh();
    } catch (error) {
      setTestResult({
        providerId: provider.id,
        ok: false,
        message: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className={`border-b border-[var(--color-border-soft)] last:border-b-0 ${implemented ? "" : "opacity-60"}`}>
      <div className="flex flex-wrap items-center gap-3 px-5 py-4">
        <ProviderLogo provider={provider.id} size={22} />
        <div className="min-w-[180px] flex-1">
          <div className="text-base font-medium text-[var(--color-text)]">{provider.name}</div>
          <p className="mt-0.5 text-sm text-[var(--color-text-muted)]" title={provider.isLocal ? undefined : providerDataLocationDetail(provider)}>{kind}</p>
        </div>
        <Badge tone={PROVIDER_STATUS_TONES[status]}>{PROVIDER_STATUS_LABELS[status]}</Badge>
        {providerLocked && isActive ? <SetByItBadge /> : null}
        <label className="inline-flex items-center gap-2 text-sm text-[var(--color-text-soft)]">
          <input
            type="radio"
            name="active-provider"
            aria-label={`Set ${provider.name} active`}
            checked={isActive}
            disabled={providerLocked || (!isActive && !canActivate)}
            onChange={(event) => {
              if (event.target.checked && !isActive) void onSetActiveProvider(provider.id);
            }}
            className="h-4 w-4 accent-[var(--color-accent)] disabled:cursor-not-allowed disabled:opacity-50"
          />
          Active
        </label>
        {provider.id === "windows-ai" && provider.windowsAiSetup ? (
          <UiButton size="sm" variant="secondary" onClick={() => void setup()} disabled={settingUp}>
            {provider.windowsAiSetup === "install" ? "Install helper" : "Prepare model"}
          </UiButton>
        ) : null}
        {canTest ? (
          <UiButton size="sm" variant="secondary" onClick={() => void handleTest()} disabled={testing}>Test</UiButton>
        ) : null}
        <UiButton
          size="sm"
          variant="ghost"
          aria-label={`${expanded ? "Hide details" : "Show details"} for ${provider.name}`}
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? "Hide details" : "Details"}
        </UiButton>
      </div>
      {settingUp ? (
        <p role="status" className="px-5 pb-4 text-sm text-[var(--color-text-soft)]">
          {provider.windowsAiSetup === "prepare" ? "Preparing the local model. Check progress in Windows Update." : "Checking the Windows AI helper…"}
        </p>
      ) : setupError ? (
        <p role="alert" className="px-5 pb-4 text-sm text-[var(--color-danger)]">{setupError}</p>
      ) : !expanded && provider.id === "windows-ai" && provider.status === "error" && !provider.windowsAiSetup ? (
        <p role="status" className="px-5 pb-4 text-sm text-[var(--color-text-soft)]">{provider.detail}</p>
      ) : null}
      {provider.status === "connected" && provider.capabilityWarning ? (
        <p className="px-5 pb-4 text-sm text-[var(--color-warning)]">{provider.capabilityWarning}</p>
      ) : null}
      {expanded ? (
        <div className="border-t border-[var(--color-border-soft)] bg-[var(--color-bg-raised)]/30 px-5 py-4">
          <p className="max-w-[720px] text-sm leading-5 text-[var(--color-text-soft)]">{modelProvider.name === OLLAMA_CLOUD_NAME ? `${promptsGoTo(modelProvider)}.` : provider.description}</p>
          {/* The check's own recovery: how to start an installed runtime, or why the check failed. */}
          {implemented && provider.detail && provider.detail !== testResult?.message && ((provider.status === "not-installed" && (provider.installed || provider.id === "machines")) || provider.status === "error" || (provider.status === "connected" && provider.detail.startsWith("Connected via "))) ? (
            <p className="mt-2 max-w-[720px] text-sm leading-5 text-[var(--color-text)]">{provider.detail}</p>
          ) : null}
          {provider.cli && implemented ? (
            <dl className="mt-3 grid gap-3 sm:grid-cols-3">
              <ProviderFact label="CLI version" value={provider.cli.version ?? "Not detected"} />
              <ProviderFact label="Default model" value={effectiveModel ? providerModelLabel(provider, effectiveModel) : "CLI default"} />
              <ProviderFact label="Executable" value={provider.cli.binaryPath ?? "Not detected"} />
            </dl>
          ) : null}
          {implemented && (installedModels.length > 0 || (provider.unavailableModels?.length ?? 0) > 0) ? (
            <div className="mt-4">
              <div className="flex items-center gap-2 text-sm font-medium text-[var(--color-text)]">
                Models
                {modelLocked ? <SetByItBadge /> : null}
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                {installedModels.map((model) => {
                  const selected = model === effectiveModel;
                  return (
                    <UiButton
                      key={model}
                      size="sm"
                      variant={selected ? "secondary" : "ghost"}
                      className="max-w-full font-mono"
                      title={model}
                      disabled={modelLocked}
                      onClick={() => void (async () => {
                        if (!isActive) await onSetActiveProvider(provider.id);
                        await onSetActiveModel(provider.id, selected && isActive ? null : model);
                      })()}
                    >
                      <span className="min-w-0 truncate">{providerModelLabel(provider, model)}{isRemoteBackedModel(provider, model) ? ` · ${OLLAMA_CLOUD_NAME}` : ""}</span>
                    </UiButton>
                  );
                })}
                {(provider.unavailableModels ?? []).map((unavailable) => (
                  <UiButton key={`${unavailable.id}:unavailable`} size="sm" variant="ghost" className="max-w-full cursor-not-allowed font-mono text-[var(--color-text-muted)]" aria-disabled="true" aria-describedby={`${provider.id}-${unavailable.id}-reason`} onClick={(event) => event.preventDefault()}>
                    <span className="min-w-0 truncate">{providerModelLabel(provider, unavailable.id)}</span>
                  </UiButton>
                ))}
              </div>
              {(provider.unavailableModels ?? []).map((unavailable) => (
                <p key={`${unavailable.id}:reason`} id={`${provider.id}-${unavailable.id}-reason`} className="mt-2 max-w-[720px] text-sm leading-5 text-[var(--color-text-muted)]">
                  {providerModelLabel(provider, unavailable.id)}: {unavailable.reason}
                </p>
              ))}
              {[...provider.models, ...(provider.unavailableModels ?? []).map((entry) => entry.id)].some((model) => modelTrustNote(provider.id, model)) ? (
                <p className="mt-2 max-w-[720px] text-sm leading-5 text-[var(--color-text-soft)]">{COPILOT_FUSION_DETAIL}</p>
              ) : null}
            </div>
          ) : null}
          {implemented && ((provider.status === "not-installed" && !provider.installed) || provider.cli?.state === "unsupported-version" || provider.cli?.state === "signed-out" || provider.cli?.state === "access-denied") && providerInstallGuideUrl(provider.id) ? (
            <UiButton
              className="mt-4"
              variant="ghost"
              size="sm"
              onClick={() => {
                const url = providerInstallGuideUrl(provider.id);
                if (url) void window.openAdminOS?.openExternal(url);
              }}
            >
              {provider.status === "not-installed" ? "Install guide" : "Setup guide"}
            </UiButton>
          ) : null}
          {testResult ? (
            <div role={testResult.ok ? "status" : "alert"} className={`mt-4 text-sm ${testResult.ok ? "text-[var(--color-success)]" : "text-[var(--color-danger)]"}`}>
              {testResult.message}
              {testResult.model ? <> Model: <span className="font-mono">{providerModelLabel(provider, testResult.model)}</span>.</> : null}
            </div>
          ) : null}
          {provider.id === "azure-openai" ? (
            <div className="mt-4"><AzureOpenAIConfigForm onSaved={onRefresh} /></div>
          ) : null}
        </div>
      ) : null}
      {showLocalModels && isLocalModelProvider(provider) ? (
        <LocalModelRecommendations onBrowse={onBrowse} provider={provider} providers={localModelProviders} policy={policy} activeProviderId={activeProviderId}
          onSetProvider={onSetActiveProvider} onSetModel={onSetActiveModel} onRefresh={onRefresh} />
      ) : null}
    </div>
  );
}

function AzureOpenAIConfigForm({ onSaved }: { onSaved: () => Promise<void> }) {
  const [config, setConfig] = useState<AzureOpenAIProviderConfig | null>(null);
  const [endpoint, setEndpoint] = useState("");
  const [deployment, setDeployment] = useState("");
  const [apiVersion, setApiVersion] = useState(
    DEFAULT_AZURE_OPENAI_API_VERSION,
  );
  const [apiKeyDraft, setApiKeyDraft] = useState("");
  const [replacingKey, setReplacingKey] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const applyConfig = (next: AzureOpenAIProviderConfig) => {
    setConfig(next);
    setEndpoint(next.endpoint);
    setDeployment(next.deployment);
    setApiVersion(next.apiVersion || DEFAULT_AZURE_OPENAI_API_VERSION);
  };

  useEffect(() => {
    let cancelled = false;
    const api = window.openAdminOS;
    if (!api) {
      setLoading(false);
      setError("Azure OpenAI settings are unavailable outside the desktop app.");
      return () => {
        cancelled = true;
      };
    }

    api
      .getAzureOpenAIConfig()
      .then((next) => {
        if (!cancelled) applyConfig(next);
      })
      .catch((caught) => {
        if (!cancelled) {
          setError(caught instanceof Error ? caught.message : String(caught));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const hasStoredKey = config?.hasKey ?? false;
  const showKeyInput = !hasStoredKey || replacingKey;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;

    const trimmedEndpoint = endpoint.trim();
    const trimmedDeployment = deployment.trim();
    const trimmedApiVersion =
      apiVersion.trim() || DEFAULT_AZURE_OPENAI_API_VERSION;
    const trimmedApiKey = apiKeyDraft.trim();

    if (!trimmedEndpoint) {
      setError("Endpoint URL is required.");
      setNotice(null);
      return;
    }
    try {
      new URL(trimmedEndpoint);
    } catch {
      setError("Endpoint URL must be a valid Azure OpenAI resource URL.");
      setNotice(null);
      return;
    }
    if (!trimmedDeployment) {
      setError("Deployment name is required.");
      setNotice(null);
      return;
    }
    if (!trimmedApiVersion) {
      setError("API version is required.");
      setNotice(null);
      return;
    }
    if (!hasStoredKey && !trimmedApiKey) {
      setError("Enter an Azure OpenAI API key before saving.");
      setNotice(null);
      return;
    }
    if (hasStoredKey && replacingKey && !trimmedApiKey) {
      setError("Enter a replacement key, or cancel replacement before saving.");
      setNotice(null);
      return;
    }

    const input: SetAzureOpenAIProviderConfigInput = {
      endpoint: trimmedEndpoint,
      deployment: trimmedDeployment,
      apiVersion: trimmedApiVersion,
    };
    if (showKeyInput) {
      input.apiKey = trimmedApiKey;
    }

    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const next = await window.openAdminOS?.setAzureOpenAIConfig(input);
      if (!next) {
        throw new Error("Azure OpenAI settings are unavailable outside the desktop app.");
      }
      applyConfig(next);
      setApiKeyDraft("");
      setReplacingKey(false);
      await onSaved();
      setNotice(
        "Azure OpenAI settings saved. Use Test on the provider row before sending tenant context.",
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="border-t border-[var(--color-border-soft)]">
        <div
          role="status"
          aria-live="polite"
          className="p-5 text-sm text-[var(--color-text-muted)]"
        >
          Loading Azure OpenAI settings.
        </div>
      </div>
    );
  }

  return (
    <div className="border-t border-[var(--color-border-soft)]">
      <form onSubmit={(event) => void handleSubmit(event)} className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <IconLock size={13} className="text-[var(--color-text-muted)]" />
              <h3 className="text-base font-medium text-[var(--color-text)]">
                Azure OpenAI configuration
              </h3>
            </div>
            <p className="mt-1 max-w-[620px] text-sm leading-relaxed text-[var(--color-text-muted)]">
              The app encrypts your key with OS secure storage and sends it to
              authenticate requests to your Azure endpoint.
            </p>
          </div>
          <Badge tone={hasStoredKey ? "success" : "warning"}>
            <StatusDot tone={hasStoredKey ? "success" : "warning"} />
            {hasStoredKey ? "Key stored" : "Key required"}
          </Badge>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-4">
          <AzureConfigField label="Endpoint URL" htmlFor="azure-openai-endpoint">
            <input
              id="azure-openai-endpoint"
              name="azure-openai-endpoint"
              type="url"
              value={endpoint}
              onChange={(event) => {
                setEndpoint(event.target.value);
                setError(null);
                setNotice(null);
              }}
              placeholder="https://contoso.openai.azure.com"
              autoComplete="off"
              spellCheck={false}
              className="w-full rounded-lg border border-[var(--color-border-soft)] bg-[var(--color-bg-raised)] px-3 py-2 font-mono text-sm text-[var(--color-text)] outline-none transition-colors focus:border-[var(--color-accent)]"
            />
          </AzureConfigField>
          <AzureConfigField label="Deployment name" htmlFor="azure-openai-deployment">
            <input
              id="azure-openai-deployment"
              name="azure-openai-deployment"
              value={deployment}
              onChange={(event) => {
                setDeployment(event.target.value);
                setError(null);
                setNotice(null);
              }}
              placeholder="gpt-4o-admin"
              autoComplete="off"
              spellCheck={false}
              className="w-full rounded-lg border border-[var(--color-border-soft)] bg-[var(--color-bg-raised)] px-3 py-2 font-mono text-sm text-[var(--color-text)] outline-none transition-colors focus:border-[var(--color-accent)]"
            />
          </AzureConfigField>
          <AzureConfigField label="API version" htmlFor="azure-openai-api-version">
            <input
              id="azure-openai-api-version"
              name="azure-openai-api-version"
              value={apiVersion}
              onChange={(event) => {
                setApiVersion(event.target.value);
                setError(null);
                setNotice(null);
              }}
              placeholder={DEFAULT_AZURE_OPENAI_API_VERSION}
              autoComplete="off"
              spellCheck={false}
              className="w-full rounded-lg border border-[var(--color-border-soft)] bg-[var(--color-bg-raised)] px-3 py-2 font-mono text-sm text-[var(--color-text)] outline-none transition-colors focus:border-[var(--color-accent)]"
            />
          </AzureConfigField>

          <div className="rounded-lg bg-[var(--color-bg-raised)] p-3 ring-1 ring-[var(--color-border-soft)]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs font-medium text-[var(--color-text-muted)]">
                  API key
                </div>
                <div className="mt-1 text-sm leading-relaxed text-[var(--color-text-muted)]">
                  Stored keys are never displayed. Replace writes a new key over
                  the existing encrypted value.
                </div>
              </div>
              {hasStoredKey && !replacingKey && (
                <div className="flex items-center gap-2">
                  <Badge tone="success">
                    <IconCheck size={10} /> Key stored
                  </Badge>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setReplacingKey(true);
                      setApiKeyDraft("");
                      setError(null);
                      setNotice(null);
                    }}
                  >
                    Replace
                  </Button>
                </div>
              )}
            </div>
            {showKeyInput && (
              <div className="mt-3">
                <label
                  htmlFor="azure-openai-api-key"
                  className="sr-only"
                >
                  API key
                </label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    id="azure-openai-api-key"
                    name="azure-openai-api-key"
                    type="password"
                    value={apiKeyDraft}
                    onChange={(event) => {
                      setApiKeyDraft(event.target.value);
                      setError(null);
                      setNotice(null);
                    }}
                    placeholder={
                      hasStoredKey
                        ? "Paste a replacement key"
                        : "Paste Azure OpenAI API key"
                    }
                    autoComplete="off"
                    spellCheck={false}
                    className="min-w-0 flex-1 rounded-lg border border-[var(--color-border-soft)] bg-[var(--color-bg)] px-3 py-2 font-mono text-sm text-[var(--color-text)] outline-none transition-colors focus:border-[var(--color-accent)]"
                  />
                  {hasStoredKey && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setReplacingKey(false);
                        setApiKeyDraft("");
                        setError(null);
                        setNotice(null);
                      }}
                    >
                      Cancel replace
                    </Button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-lg bg-[var(--color-danger-soft)] px-3 py-2 text-sm text-[var(--color-danger)] ring-1 ring-[var(--color-danger)]/30"
          >
            {userFacingErrorReason(error) ??
              "Provider settings could not be updated. Review the provider connection, then try again."}
          </div>
        )}
        {notice && (
          <div
            role="status"
            aria-live="polite"
            className="mt-4 rounded-lg bg-[var(--color-success-soft)] px-3 py-2 text-sm text-[var(--color-success)] ring-1 ring-[var(--color-success)]/30"
          >
            {notice}
          </div>
        )}

        <div className="mt-5 flex items-center justify-between gap-3 border-t border-[var(--color-border-soft)] pt-4">
          <div className="text-sm leading-relaxed text-[var(--color-text-muted)]">
            Azure OpenAI is hosted. Tenant prompts are sent to the configured
            Azure endpoint when this provider is active.
          </div>
          <Button type="submit" size="sm" variant="primary" disabled={saving}>
            {saving ? "Saving" : "Save Azure OpenAI"}
          </Button>
        </div>
      </form>
    </div>
  );
}

function AzureConfigField({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-[150px_1fr] sm:items-center">
      <label
        htmlFor={htmlFor}
        className="text-xs font-medium text-[var(--color-text-muted)]"
      >
        {label}
      </label>
      {children}
    </div>
  );
}

function ProviderFact({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <div className="text-xs font-medium text-[var(--color-text-muted)]">
        {label}
      </div>
      <div title={value} className="mt-0.5 truncate font-mono text-xs text-[var(--color-text-soft)]">
        {value}
      </div>
    </div>
  );
}


function ChatSettingsSectionV2() {
  const { state } = useAppState();
  const navigate = useNavigate();
  const [learningSettings, setLearningSettings] =
    useState<SelfTrainingSettings>({ enabled: false });
  const [investigationSettings, setInvestigationSettings] =
    useState<ChatInvestigationSettings>({ mode: "auto" });
  const [suggestions, setSuggestions] = useState<SelfTrainingSuggestion[]>([]);
  const [error, setError] = useState<string | null>(null);
  const activeTenant = state.activeTenantId
    ? state.tenants.find((tenant) => tenant.id === state.activeTenantId)
    : undefined;

  const latestRead = useRef(0);
  const refreshSuggestions = useCallback(async () => {
    const api = window.openAdminOS;
    if (!api) return;
    const read = ++latestRead.current;
    try {
      const current = await api.listSelfTrainingSuggestions();
      if (latestRead.current === read) setSuggestions(current);
    } catch (caught) {
      if (latestRead.current === read) setError(String(caught));
    }
  }, []);

  useEffect(() => {
    const api = window.openAdminOS;
    if (!api) return;
    void refreshSuggestions();
    void Promise.all([api.getSelfTrainingSettings(), api.getChatInvestigationSettings()])
      .then(([learning, investigation]) => {
        setLearningSettings(learning);
        setInvestigationSettings(investigation);
      })
      .catch((caught) => setError(String(caught)));
  }, [refreshSuggestions]);

  const scopedSuggestions = suggestions.filter(
    (suggestion) => suggestion.tenantId === activeTenant?.id,
  );
  const pendingSuggestions = scopedSuggestions.filter(
    (suggestion) => suggestion.status === "pending",
  );
  const approved = scopedSuggestions.filter(suggestion => suggestion.status === "accepted");
  const learningAgents = [...new Set(approved.map(suggestion => suggestion.agentSlug))];

  const setInvestigationMode = async (mode: ChatInvestigationMode) => {
    if (mode === investigationSettings.mode) return;
    setError(null);
    try {
      const next = await window.openAdminOS?.setChatInvestigationMode(mode);
      if (next) setInvestigationSettings(next);
    } catch (caught) {
      setError(String(caught));
    }
  };

  const toggleLearning = async () => {
    setError(null);
    try {
      const next = await window.openAdminOS?.setSelfTrainingEnabled(
        !learningSettings.enabled,
      );
      if (next) setLearningSettings(next);
    } catch (caught) {
      setError(String(caught));
    }
  };

  const decideSuggestion = async (
    suggestion: SelfTrainingSuggestion,
    decision: "accept" | "reject",
  ) => {
    const api = window.openAdminOS;
    if (!api) return;
    setError(null);
    try {
      if (decision === "accept") await api.approveSelfTrainingSuggestion(suggestion.id);
      else await api.rejectSelfTrainingSuggestion(suggestion.id);
    } catch (caught) {
      setError(String(caught));
    } finally {
      await refreshSuggestions();
    }
  };

  const resetLearning = async (agentSlug: string, suggestionId?: string) => {
    const api = window.openAdminOS;
    if (!api || !activeTenant) return;
    setError(null);
    try {
      await api.resetSelfTrainingSuggestions({
        tenantId: activeTenant.id, agentSlug, ...(suggestionId !== undefined ? { suggestionId } : {}),
      });
    } catch (caught) {
      setError(String(caught));
    } finally {
      await refreshSuggestions();
    }
  };

  return (
    <div className="max-w-[1040px]">
      <div className="mb-3 flex justify-end">
        <UiButton size="sm" variant="ghost" onClick={() => navigate("/chat")}>Open chat</UiButton>
      </div>
      <div className="overflow-hidden rounded-[10px] bg-[var(--color-surface)] ring-1 ring-[var(--color-border)]">
        <SettingRow
          id="chat-investigation-mode"
          description="Choose how single-tenant Chat gathers read-only evidence. Multi-tenant Chat stays deterministic."
          control={
            <SegmentedControl
              ariaLabel="Chat investigation mode"
              value={investigationSettings.mode}
              onValueChange={(value) => void setInvestigationMode(value as ChatInvestigationMode)}
              options={[
                { id: "auto", label: "Auto" },
                { id: "always-agentic", label: "Investigative" },
                { id: "always-deterministic", label: "Deterministic" },
              ]}
            />
          }
        />
        <SettingRow
          id="local-self-training"
          description="Accepted suggestions write local agent overlay files. They cannot add scopes, change write mode, alter connector egress, or bypass confirmation."
          control={
            <Switch
              className="w-auto gap-3"
              checked={learningSettings.enabled}
              onCheckedChange={() => void toggleLearning()}
              label={learningSettings.enabled ? "Enabled" : "Disabled"}
            />
          }
        />
        <details className="px-5 py-4" onToggle={event => {
          if (event.currentTarget.open) void refreshSuggestions();
        }}>
          <summary className="cursor-pointer text-base font-medium text-[var(--color-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]">
            Self-training suggestions ({pendingSuggestions.length} pending, {approved.length} approved)
          </summary>
          <div className="mt-4 divide-y divide-[var(--color-border-soft)]">
            {!activeTenant ? (
              <p className="py-3 text-sm text-[var(--color-text-muted)]">Select an organization to review its instructions.</p>
            ) : pendingSuggestions.length === 0 ? (
              <p className="py-3 text-sm text-[var(--color-text-muted)]">No pending suggestions.</p>
            ) : pendingSuggestions.map((suggestion) => (
              <div key={suggestion.id} className="flex flex-wrap items-start gap-4 py-3">
                <div className="min-w-0 flex-1">
                  <div className="font-mono text-sm text-[var(--color-text)]">{suggestion.agentSlug}</div>
                  <p className="mt-1 text-sm leading-5 text-[var(--color-text-soft)]">{suggestion.text}</p>
                </div>
                <UiButton size="sm" variant="secondary" onClick={() => void decideSuggestion(suggestion, "accept")}>Accept</UiButton>
                <UiButton size="sm" variant="ghost" onClick={() => void decideSuggestion(suggestion, "reject")}>Reject</UiButton>
              </div>
            ))}
            {learningAgents.map(agentSlug => (
              <div key={agentSlug} className="py-3">
                <div className="flex items-center justify-between gap-4">
                  <h4 className="font-mono text-sm text-[var(--color-text)]">{agentSlug}</h4>
                  <UiButton size="sm" variant="ghost" onClick={() => void resetLearning(agentSlug)}>Reset all</UiButton>
                </div>
                {approved.filter(entry => entry.agentSlug === agentSlug).map(suggestion => (
                  <div key={suggestion.id} className="flex items-start gap-4 py-2">
                    <div className="min-w-0 flex-1 text-sm leading-5 text-[var(--color-text-soft)]">
                      <p id={`instruction-${suggestion.id}`} className="whitespace-pre-wrap break-words">{suggestion.text}</p>
                      <p className="mt-1 break-words text-xs text-[var(--color-text-muted)]">
                        From {{ chat: "Chat", run: "a run", settings: "Settings" }[suggestion.source]} · {suggestion.reason}
                      </p>
                      <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                        {suggestion.decidedAt && `Approved ${new Date(suggestion.decidedAt).toLocaleString()} · `}
                        {suggestion.lastIncludedAt
                          ? `Last included in a prompt ${new Date(suggestion.lastIncludedAt).toLocaleString()}`
                          : "No recorded prompt use"}
                      </p>
                    </div>
                    <UiButton size="sm" variant="secondary" aria-describedby={`instruction-${suggestion.id}`}
                      onClick={() => void resetLearning(agentSlug, suggestion.id)}>Withdraw</UiButton>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </details>
        {error ? (
          <div role="alert" className="border-t border-[var(--color-border-soft)] px-5 py-4 text-sm text-[var(--color-danger)]">
            {userFacingErrorReason(error) ?? "Chat settings could not be updated. Review the current values, then try again."}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function ChatSettingsSection() {
  const { state } = useAppState();
  const { requireTenant } = useSetupFlow();
  const [cacheStatus, setCacheStatus] = useState<GraphCacheStatus | null>(null);
  const [localDataSummary, setLocalDataSummary] =
    useState<LocalDataSummary | null>(null);
  const [learningSettings, setLearningSettings] =
    useState<SelfTrainingSettings>({ enabled: false });
  const [investigationSettings, setInvestigationSettings] =
    useState<ChatInvestigationSettings>({ mode: "auto" });
  const [suggestions, setSuggestions] = useState<SelfTrainingSuggestion[]>([]);
  const [refreshingCache, setRefreshingCache] = useState(false);
  const [clearingLocalData, setClearingLocalData] =
    useState<"chat" | "graph" | null>(null);
  const [clearTarget, setClearTarget] = useState<"chat" | "graph" | null>(null);
  const [scheduleBusy, setScheduleBusy] = useState(false);
  const [scheduleInterval, setScheduleInterval] = useState(360);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();
  const location = useLocation();
  const resumedIntentRef = useRef<string | null>(null);
  const activeTenant = state.activeTenantId
    ? state.tenants.find((tenant) => tenant.id === state.activeTenantId)
    : undefined;

  const pendingSuggestions = suggestions.filter(
    (suggestion) =>
      suggestion.status === "pending" &&
      (!activeTenant || suggestion.tenantId === activeTenant.id),
  );
  const activeLearning = suggestions.filter(
    (suggestion) =>
      suggestion.status === "accepted" &&
      (!activeTenant || suggestion.tenantId === activeTenant.id),
  );
  const activeLearningAgents = Array.from(
    activeLearning.reduce((map, suggestion) => {
      map.set(suggestion.agentSlug, (map.get(suggestion.agentSlug) ?? 0) + 1);
      return map;
    }, new Map<string, number>()),
  );
  const decidedSuggestions = suggestions.filter(
    (suggestion) =>
      suggestion.status !== "pending" &&
      (!activeTenant || suggestion.tenantId === activeTenant.id),
  );

  const loadChatSettings = async () => {
    const api = window.openAdminOS;
    if (!api) return;
    const [
      nextCache,
      nextLearning,
      nextInvestigation,
      nextSuggestions,
      nextLocalData,
    ] = await Promise.all([
      api.getGraphCacheStatus().catch(() => null),
      api.getSelfTrainingSettings(),
      api.getChatInvestigationSettings(),
      api.listSelfTrainingSuggestions(),
      api.getLocalDataSummary().catch(() => null),
    ]);
    setCacheStatus(nextCache);
    setLearningSettings(nextLearning);
    setInvestigationSettings(nextInvestigation);
    setSuggestions(nextSuggestions);
    setLocalDataSummary(nextLocalData);
    if (nextCache?.schedule?.intervalMinutes) {
      setScheduleInterval(nextCache.schedule.intervalMinutes);
    }
  };

  useEffect(() => {
    void loadChatSettings().catch((caught) =>
      setError(caught instanceof Error ? caught.message : String(caught)),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.activeTenantId, state.runs.length]);

  const handleRefreshCache = useCallback(async () => {
    const api = window.openAdminOS;
    if (!api || refreshingCache) return;
    if (
      !requireTenant(
        createPendingIntent({
          kind: "refresh-cache",
          returnTo: `${location.pathname}${location.search}`,
        }),
      )
    ) {
      return;
    }
    setRefreshingCache(true);
    setError(null);
    try {
      await api.refreshGraphCache();
      setCacheStatus(await api.getGraphCacheStatus());
      setLocalDataSummary(await api.getLocalDataSummary());
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setRefreshingCache(false);
    }
  }, [location.pathname, location.search, refreshingCache, requireTenant]);

  useEffect(() => {
    const routeState = location.state as { resumePendingIntent?: PendingIntent } | null;
    const resumed = routeState?.resumePendingIntent;
    if (
      resumed?.kind !== "refresh-cache" ||
      resumedIntentRef.current === resumed.createdAt
    ) {
      return;
    }
    resumedIntentRef.current = resumed.createdAt;
    navigate(location.pathname + location.search, { replace: true, state: null });
    void handleRefreshCache();
  }, [handleRefreshCache, location.pathname, location.search, location.state, navigate]);

  const handleClearLocalData = async () => {
    const api = window.openAdminOS;
    if (!api || !clearTarget || clearingLocalData) return;
    setClearingLocalData(clearTarget);
    setError(null);
    try {
      if (clearTarget === "chat") {
        setLocalDataSummary(await api.clearIntuneChatHistory());
      } else {
        setLocalDataSummary(await api.clearGraphCache(activeTenant?.id));
        setCacheStatus(await api.getGraphCacheStatus(activeTenant?.id));
      }
      setClearTarget(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setClearingLocalData(null);
    }
  };

  const handleScheduleChange = async (enabled: boolean, intervalMinutes = scheduleInterval) => {
    const api = window.openAdminOS;
    if (!api || !activeTenant || scheduleBusy) return;
    setScheduleBusy(true);
    setError(null);
    try {
      await api.setGraphCacheRefreshSchedule({
        tenantId: activeTenant.id,
        enabled,
        intervalMinutes,
      });
      setCacheStatus(await api.getGraphCacheStatus(activeTenant.id));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setScheduleBusy(false);
    }
  };

  const handleInvestigationModeChange = async (mode: ChatInvestigationMode) => {
    const api = window.openAdminOS;
    if (!api || mode === investigationSettings.mode) return;
    setError(null);
    try {
      setInvestigationSettings(await api.setChatInvestigationMode(mode));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  };

  const handleToggleLearning = async () => {
    const api = window.openAdminOS;
    if (!api) return;
    setError(null);
    try {
      const next = await api.setSelfTrainingEnabled(!learningSettings.enabled);
      setLearningSettings(next);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  };

  const handleSuggestionDecision = async (
    suggestion: SelfTrainingSuggestion,
    decision: "accept" | "reject",
  ) => {
    const api = window.openAdminOS;
    if (!api) return;
    setError(null);
    try {
      if (decision === "accept") {
        await api.approveSelfTrainingSuggestion(suggestion.id);
      } else {
        await api.rejectSelfTrainingSuggestion(suggestion.id);
      }
      setSuggestions(await api.listSelfTrainingSuggestions());
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  };

  const handleResetLearning = async (agentSlug: string) => {
    const api = window.openAdminOS;
    if (!api || !activeTenant) return;
    setError(null);
    try {
      await api.resetSelfTrainingSuggestions({
        tenantId: activeTenant.id,
        agentSlug,
      });
      setSuggestions(await api.listSelfTrainingSuggestions());
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  };

  const refreshedResources = cacheStatus?.resources.filter((resource) => resource.refreshedAt) ?? [];
  const latestRefresh = refreshedResources
    .map((resource) => resource.refreshedAt)
    .filter((value): value is string => Boolean(value))
    .sort()
    .at(-1);
  const activeTenantCacheRows =
    localDataSummary?.activeTenantGraphRowCount ??
    cacheStatus?.resources.reduce((total, resource) => total + resource.rows, 0) ??
    0;
  const chatHistoryLabel = localDataSummary
    ? `${localDataSummary.chatConversationCount.toLocaleString()} conversations · ${localDataSummary.chatMessageCount.toLocaleString()} messages`
    : "Loading";
  const graphCacheLabel = activeTenant
    ? `${activeTenantCacheRows.toLocaleString()} rows for ${activeTenant.displayName}`
    : "No organization is active";
  const runHistoryLabel = localDataSummary?.runHistoryCount !== undefined
    ? `${localDataSummary.runHistoryCount.toLocaleString()} records`
    : `${state.runs.length.toLocaleString()} records`;
  const lastPruneLabel = localDataSummary?.lastRunHistoryPrune
    ? formatRunHistoryPruneResult(localDataSummary.lastRunHistoryPrune)
    : "No run-history prune result recorded.";

  return (
    <div className="max-w-[820px]">
      <div className="flex items-start justify-between gap-6">
        <SectionTitle
          title="Chat"
          subtitle="Configure data refresh, scheduled updates, and local self-training approvals."
        />
        <Button
          size="sm"
          variant="secondary"
          leadingIcon={<IconChat size={13} />}
          onClick={() => navigate("/chat")}
        >
          Open chat
        </Button>
      </div>

      {error && (
        <div className="mt-4 rounded-lg bg-[var(--color-danger-soft)] px-3 py-2 text-sm text-[var(--color-danger)] ring-1 ring-[var(--color-danger)]/30">
          {userFacingErrorReason(error) ??
            "Chat settings could not be updated. Review the current values, then try again."}
        </div>
      )}

      <div className="mt-6 flex flex-col gap-3">
        <SettingRow
          id="chat-investigation-mode"
          description="Controls whether single-tenant Chat can run read-only tool calls before answering. Multi-tenant chat stays deterministic."
          control={
            <div
              role="group"
              aria-label="Chat investigation mode"
              className="grid min-w-[360px] grid-cols-3 gap-1 rounded-lg bg-[var(--color-bg)] p-1 ring-1 ring-[var(--color-border-soft)]"
            >
              {([
                {
                  value: "auto",
                  label: "Auto",
                  detail: "Hosted and capable local models investigate.",
                },
                {
                  value: "always-agentic",
                  label: "Investigative",
                  detail: "Always allow read-only tool calls.",
                },
                {
                  value: "always-deterministic",
                  label: "Deterministic",
                  detail: "Use keyword-planned cache retrieval.",
                },
              ] satisfies Array<{
                value: ChatInvestigationMode;
                label: string;
                detail: string;
              }>).map((option) => {
                const active = investigationSettings.mode === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => void handleInvestigationModeChange(option.value)}
                    className={`rounded-md px-2 py-1.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)] ${
                      active
                        ? "bg-[var(--color-accent-soft)] text-[var(--color-accent)]"
                        : "text-[var(--color-text-muted)] hover:bg-[var(--color-surface)] hover:text-[var(--color-text)]"
                    }`}
                    aria-pressed={active}
                  >
                    <span className="block text-sm font-medium">{option.label}</span>
                    <span className="mt-0.5 block text-xs leading-4 text-[var(--color-text-muted)]">
                      {option.detail}
                    </span>
                  </button>
                );
              })}
            </div>
          }
        />

        <Button variant="secondary" onClick={() => navigate("/settings/data")}>Open Data settings</Button>

        <SettingRow
          id="tenant-cache"
          description={
            latestRefresh
              ? `Latest refresh ${formatDateTime(latestRefresh)}. Chat uses compact answer packs from these local cache rows.`
              : "No tenant cache yet. Chat will refresh the resources it needs before answering."
          }
          control={
            <Button
              size="sm"
              variant="secondary"
              leadingIcon={<IconRefresh size={12} />}
              disabled={refreshingCache}
              onClick={() => void handleRefreshCache()}
            >
              {refreshingCache ? "Refreshing" : "Refresh now"}
            </Button>
          }
        />

        <Card>
          <div className="p-5">
            <div className="mb-3 flex items-center justify-between gap-3">
              <div>
                <div className="text-base font-medium text-[var(--color-text)]">
                  Cached resources
                </div>
                <div className="mt-0.5 text-sm text-[var(--color-text-muted)]">
                  Row counts and last refresh state for the active tenant.
                </div>
              </div>
              <Pill tone="default">{cacheStatus?.resources.length ?? 0} sources</Pill>
            </div>
            <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
              {(cacheStatus?.resources ?? []).map((resource) => (
                <div
                  key={resource.resource}
                  className="rounded-lg bg-[var(--color-bg-raised)] p-3 ring-1 ring-[var(--color-border-soft)]"
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="truncate text-sm text-[var(--color-text)]">
                      {resource.label}
                    </span>
                    <span className="text-xs tabular-nums text-[var(--color-text-muted)]">
                      {resource.rows}
                    </span>
                  </div>
                  <div className="mt-1 truncate text-xs text-[var(--color-text-muted)]">
                    {resource.lastError
                      ? resource.lastError
                      : resource.refreshedAt
                        ? Date.parse(resource.refreshedAt) === 0
                          ? "Stale since the last write"
                          : formatDateTime(resource.refreshedAt)
                        : "Not refreshed"}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </Card>

        <Card>
          <div className="p-5">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <div className="text-base font-medium text-[var(--color-text)]">
                  Local data
                </div>
                <div className="mt-0.5 text-sm text-[var(--color-text-muted)]">
                  Chat, cache, and learning records live in local SQLite. Run history lives in this profile's local state store.
                </div>
              </div>
              <Pill tone="success">
                <IconHardDrive size={10} /> On device
              </Pill>
            </div>

            <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
              <LocalDataMetric
                label="SQLite store"
                value={
                  localDataSummary
                    ? formatBytes(localDataSummary.sqliteBytes)
                    : "Loading"
                }
              />
              <LocalDataMetric label="Chat history" value={chatHistoryLabel} />
              <LocalDataMetric label="Active tenant cache" value={graphCacheLabel} />
              <LocalDataMetric label="Run history" value={runHistoryLabel} />
              <LocalDataMetric
                label="Self-training"
                value={
                  localDataSummary
                    ? `${localDataSummary.selfTrainingSuggestionCount.toLocaleString()} suggestions · ${localDataSummary.learningEventCount.toLocaleString()} events`
                    : "Loading"
                }
              />
            </div>
            <div className="mt-3 rounded-lg bg-[var(--color-bg-raised)] px-3 py-2 text-xs leading-5 text-[var(--color-text-muted)] ring-1 ring-[var(--color-border-soft)]">
              {lastPruneLabel}
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="danger"
                disabled={
                  clearingLocalData !== null ||
                  !localDataSummary ||
                  localDataSummary.chatConversationCount === 0
                }
                onClick={() => setClearTarget("chat")}
              >
                Clear chat history
              </Button>
              <Button
                size="sm"
                variant="danger"
                disabled={
                  clearingLocalData !== null ||
                  !activeTenant ||
                  activeTenantCacheRows === 0
                }
                onClick={() => setClearTarget("graph")}
              >
                Clear active tenant cache
              </Button>
            </div>
            <div className="mt-3 text-xs leading-5 text-[var(--color-text-muted)]">
              Clearing data never disconnects tenants, removes provider settings, or changes agent run history.
            </div>
          </div>
        </Card>

        <SettingRow
          id="periodic-cache-refresh"
          description="Refreshes the active tenant cache through the local scheduler while the user is signed in."
          control={
            <div className="flex items-center gap-2">
              <label htmlFor="periodic-cache-refresh-interval" className="sr-only">
                Periodic cache refresh interval
              </label>
              <Select
                id="periodic-cache-refresh-interval"
                name="periodic-cache-refresh-interval"
                value={scheduleInterval}
                disabled={scheduleBusy || !activeTenant}
                onChange={(event) => {
                  const next = Number(event.target.value);
                  setScheduleInterval(next);
                  if (cacheStatus?.schedule?.enabled) {
                    void handleScheduleChange(true, next);
                  }
                }}
                className="h-7 rounded-md border border-[var(--color-border-soft)] bg-[var(--color-bg)] px-2 text-sm text-[var(--color-text)] outline-none focus:border-[var(--color-accent)]"
              >
                <option value={60}>Every hour</option>
                <option value={360}>Every 6 hours</option>
                <option value={720}>Every 12 hours</option>
                <option value={1440}>Every 24 hours</option>
              </Select>
              <Button
                size="sm"
                variant={cacheStatus?.schedule?.enabled ? "secondary" : "primary"}
                disabled={scheduleBusy || !activeTenant}
                onClick={() =>
                  void handleScheduleChange(!(cacheStatus?.schedule?.enabled ?? false))
                }
              >
                {scheduleBusy
                  ? "Saving"
                  : cacheStatus?.schedule?.enabled
                    ? "Disable"
                    : "Enable"}
              </Button>
            </div>
          }
        />
        {cacheStatus?.schedule?.nextRunAt && (
          <div className="rounded-lg bg-[var(--color-bg-raised)] px-3 py-2 text-sm text-[var(--color-text-muted)] ring-1 ring-[var(--color-border-soft)]">
            Next cache refresh {formatDateTime(cacheStatus.schedule.nextRunAt)}
          </div>
        )}
        {cacheStatus?.schedule?.lastError && (
          <div className="rounded-lg bg-[var(--color-danger-soft)] px-3 py-2 text-sm text-[var(--color-danger)] ring-1 ring-[var(--color-danger)]/30">
            {cacheStatus.schedule.lastError}
          </div>
        )}

        <SettingRow
          id="local-self-training"
          description="Approved suggestions write local agent overlay files. They cannot add scopes, change mode, alter connector egress, or bypass confirmation."
          control={
            <Button
              size="sm"
              variant={learningSettings.enabled ? "primary" : "secondary"}
              leadingIcon={<IconShield size={12} />}
              onClick={() => void handleToggleLearning()}
            >
              {learningSettings.enabled ? "Enabled" : "Enable"}
            </Button>
          }
        />

        <Card>
          <div className="p-5">
            <div className="mb-3 flex items-center justify-between gap-3">
              <div>
                <div className="text-base font-medium text-[var(--color-text)]">
                  Self-training suggestions
                </div>
                <div className="mt-0.5 text-sm text-[var(--color-text-muted)]">
                  Nothing becomes active until accepted here.
                </div>
              </div>
              <Pill tone={pendingSuggestions.length > 0 ? "warning" : "default"}>
                {pendingSuggestions.length} pending
              </Pill>
            </div>
            <div className="flex flex-col gap-2">
              {pendingSuggestions.length === 0 ? (
                <div className="rounded-lg bg-[var(--color-bg-raised)] p-3 text-sm text-[var(--color-text-muted)] ring-1 ring-[var(--color-border-soft)]">
                  No pending suggestions.
                </div>
              ) : (
                pendingSuggestions.map((suggestion) => (
                  <div
                    key={suggestion.id}
                    className="rounded-lg bg-[var(--color-bg-raised)] p-3 ring-1 ring-[var(--color-border-soft)]"
                  >
                    <div className="text-sm font-medium text-[var(--color-text)]">
                      {suggestion.agentSlug}
                    </div>
                    <div className="mt-1 text-sm leading-5 text-[var(--color-text-soft)]">
                      {suggestion.text}
                    </div>
                    <div className="mt-3 flex gap-2">
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => void handleSuggestionDecision(suggestion, "accept")}
                      >
                        Accept
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => void handleSuggestionDecision(suggestion, "reject")}
                      >
                        Reject
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </div>

            {activeLearningAgents.length > 0 && (
              <div className="mt-5">
                <div className="mb-2 text-xs font-medium text-[var(--color-text-muted)]">
                  Active overlays
                </div>
                <div className="flex flex-col gap-2">
                  {activeLearningAgents.map(([agentSlug, count]) => (
                    <div
                      key={agentSlug}
                      className="flex items-center justify-between gap-2 rounded-lg bg-[var(--color-bg-raised)] p-3 ring-1 ring-[var(--color-border-soft)]"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-sm text-[var(--color-text)]">
                          {agentSlug}
                        </div>
                        <div className="text-xs text-[var(--color-text-muted)]">
                          {count} approved {count === 1 ? "instruction" : "instructions"}
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => void handleResetLearning(agentSlug)}
                      >
                        Reset
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {decidedSuggestions.length > 0 && (
              <div className="mt-5">
                <div className="mb-2 text-xs font-medium text-[var(--color-text-muted)]">
                  Recent decisions
                </div>
                <div className="flex flex-col gap-1.5">
                  {decidedSuggestions.slice(0, 5).map((suggestion) => (
                    <div
                      key={suggestion.id}
                      className="flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="truncate text-[var(--color-text-soft)]">
                        {suggestion.agentSlug}
                      </span>
                      <Pill tone={suggestion.status === "accepted" ? "success" : "default"}>
                        {suggestion.status}
                      </Pill>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </Card>
      </div>
      <ClearLocalDataModal
        target={clearTarget}
        activeTenantName={activeTenant?.displayName}
        busy={clearTarget !== null && clearingLocalData === clearTarget}
        onClose={() => setClearTarget(null)}
        onConfirm={() => void handleClearLocalData()}
      />
    </div>
  );
}

function LocalDataMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-[var(--color-bg-raised)] p-3 ring-1 ring-[var(--color-border-soft)]">
      <div className="text-xs font-medium text-[var(--color-text-muted)]">
        {label}
      </div>
      <div className="mt-1 truncate text-sm text-[var(--color-text)]">
        {value}
      </div>
    </div>
  );
}

function ClearLocalDataModal({
  target,
  activeTenantName,
  busy,
  onClose,
  onConfirm,
}: {
  target: "chat" | "graph" | null;
  activeTenantName?: string;
  busy: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const title =
    target === "chat" ? "Clear chat history" : "Clear active tenant cache";
  const detail =
    target === "chat"
      ? "This removes all local Chat conversations, messages, and chat tool-call records. It does not clear Graph cache rows, disconnect tenants, or alter agent run history."
      : `This removes cached Graph rows and cache status for ${activeTenantName ?? "the active tenant"}. The next chat that needs tenant context will refresh the required resources again.`;

  return (
    <Modal open={target !== null} onClose={onClose} size="md">
      <ModalHeader
        title={title}
        subtitle="Local SQLite cleanup"
        badge={<Pill tone="danger">Local deletion</Pill>}
        onClose={onClose}
      />
      <div className="space-y-4 p-6">
        <div className="rounded-lg bg-[var(--color-danger-soft)] px-4 py-3 text-sm leading-relaxed text-[var(--color-danger)] ring-1 ring-[var(--color-danger)]/25">
          {detail}
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" disabled={busy} onClick={onConfirm}>
            {busy ? "Clearing" : "Clear"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function DesktopMcpClientSetup() {
  const [status, setStatus] = useState<DesktopMcpSetupStatus | null>(null);
  const [pending, setPending] = useState<DesktopMcpSetupClient | null>(null);
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);
  const api = window.openAdminOS;
  const permissions = status?.permissions;

  useEffect(() => {
    let active = true;
    const request = api?.getDesktopMcpSetupStatus?.();
    if (!request) {
      setStatus({ unavailableReason: "Open this section in the desktop app to set up a client." });
      return;
    }
    request.then((result) => {
      if (active) setStatus(result);
    }).catch(() => {
      if (active) {
        setStatus({ unavailableReason: "Could not check the desktop helper. Reopen Settings and try again." });
      }
    });
    return () => { active = false; };
  }, [api]);

  async function openClient(client: DesktopMcpSetupClient, label: string) {
    if (pending || !api?.openDesktopMcpClientSetup) return;
    setPending(client);
    setNotice(null);
    try {
      const { unavailableReason } = await api.openDesktopMcpClientSetup(client);
      setNotice(unavailableReason
        ? { text: unavailableReason, error: true }
        : { text: `Review the installation in ${label}.`, error: false });
    } catch {
      setNotice({ text: `Could not open ${label}. Try again from Settings.`, error: true });
    } finally {
      setPending(null);
    }
  }

  return (
    <SettingRow
      id="desktop-mcp-client-setup"
      stacked
      control={
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            {([["cursor", "Cursor"], ["vscode", "Visual Studio Code"]] as const).map(([client, label]) => (
              <UiButton
                key={client}
                variant="secondary"
                size="sm"
                disabled={!status || Boolean(status.unavailableReason) || !api?.openDesktopMcpClientSetup || pending !== null}
                onClick={() => void openClient(client, label)}
              >
                {pending === client ? `Opening ${label}…` : `Add to ${label}`}
              </UiButton>
            ))}
          </div>
          <p role={notice?.error ? "alert" : "status"} className="text-sm text-[var(--color-text-muted)]">
            {notice?.text ?? (status ? status.unavailableReason ?? "Uses the bundled helper. Tenant pairing is unnecessary." : "Checking the bundled desktop helper…")}
          </p>
          {permissions && (
            <p className="text-sm text-[var(--color-text-muted)]">
              Screen Recording is {permissions.screenRecording === "granted" ? "granted" : "not granted"} to {permissions.holder} · Accessibility is {permissions.accessibility === "granted" ? "granted" : "not granted"} to {permissions.holder}. When Visual Studio Code or Cursor starts the helper, macOS checks that app's grants.
            </p>
          )}
        </div>
      }
    />
  );
}

function GatewaySection({
  tenants,
  activeTenantId,
}: {
  tenants: TenantRecord[];
  activeTenantId?: string;
}) {
  const fallbackTenantId = activeTenantId ?? tenants[0]?.id ?? "";
  const [gatewayStatus, setGatewayStatus] =
    useState<GatewayPublicStatus | null>(null);
  const [selectedTenantId, setSelectedTenantId] = useState(fallbackTenantId);
  const [portInput, setPortInput] = useState("");
  const [pairingToken, setPairingToken] = useState<
    { clientName: string; token: string } | null
  >(null);
  const [clientNameInput, setClientNameInput] = useState("");
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deviceControlConfirmation, setDeviceControlConfirmation] = useState<string | null>(null);
  const [endpointCopied, setEndpointCopied] = useState(false);
  const [pendingConfirmation, setPendingConfirmation] = useState<
    | { kind: "revoke"; clientId: string; clientName: string }
    | { kind: "disable" }
    | null
  >(null);
  const gatewayAvailable = Boolean(
    window.openAdminOS?.getGatewayStatus &&
      window.openAdminOS.enableGateway &&
      window.openAdminOS.disableGateway &&
      window.openAdminOS.pairGatewayClient &&
      window.openAdminOS.revokeGatewayClient,
  );

  useEffect(() => {
    let cancelled = false;
    const api = window.openAdminOS;
    if (!api?.getGatewayStatus) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    void api
      .getGatewayStatus()
      .then((status) => {
        if (cancelled) return;
        setGatewayStatus(status);
        setSelectedTenantId(status.boundTenantId ?? fallbackTenantId);
      })
      .catch((caught: unknown) => {
        if (!cancelled) {
          setError(
            gatewayActionError(
              "Gateway status could not be loaded",
              caught,
              "Restart OpenAdminOS, then open Gateway settings again.",
            ),
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [fallbackTenantId]);

  const boundTenant = gatewayStatus?.boundTenantId
    ? tenants.find((tenant) => tenant.id === gatewayStatus.boundTenantId)
    : undefined;
  const listeningPort = gatewayStatus
    ? (gatewayStatus.listeningPort ?? gatewayStatus.port)
    : undefined;
  const endpoint = listeningPort
    ? `http://127.0.0.1:${listeningPort}/`
    : undefined;
  const pairedClientCount =
    gatewayStatus?.clients.filter((client) => !client.needsPairing).length ?? 0;

  const enableGateway = async (event?: FormEvent<HTMLFormElement>) => {
    event?.preventDefault();
    const api = window.openAdminOS;
    if (!api?.enableGateway || busyAction) return;
    if (!selectedTenantId) {
      setError("Select a connected tenant before enabling the gateway.");
      return;
    }
    const trimmedPort = portInput.trim();
    const parsedPort = trimmedPort ? Number(trimmedPort) : undefined;
    if (
      parsedPort !== undefined &&
      (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65_535)
    ) {
      setError("Port must be a whole number between 1 and 65535.");
      return;
    }
    setBusyAction("enable");
    setError(null);
    try {
      setGatewayStatus(
        await api.enableGateway({
          boundTenantId: selectedTenantId,
          ...(parsedPort !== undefined ? { port: parsedPort } : {}),
        }),
      );
    } catch (caught) {
      // The organization went away: its own copy says what to do, and
      // the port is not the problem.
      setError(
        hostErrorMessage(caught) === GATEWAY_TENANT_NOT_CONNECTED_COPY
          ? GATEWAY_TENANT_NOT_CONNECTED_COPY
          : gatewayActionError(
              "The gateway could not be enabled",
              caught,
              "Check that the port is available, then try again.",
            ),
      );
    } finally {
      setBusyAction(null);
    }
  };

  const pairClient = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const api = window.openAdminOS;
    if (!api?.pairGatewayClient || busyAction) return;
    const name = clientNameInput.trim();
    if (!name) {
      setError("Enter a name for the client, for example Claude Code, then select Pair client.");
      return;
    }
    setBusyAction("pair");
    setError(null);
    try {
      const result = await api.pairGatewayClient({ name });
      setGatewayStatus(result.status);
      setPairingToken({ clientName: result.client.name, token: result.token });
      setClientNameInput("");
    } catch (caught) {
      setError(
        gatewayActionError(
          "The client could not be paired",
          caught,
          "No token was issued. Check the name, then try again.",
        ),
      );
    } finally {
      setBusyAction(null);
    }
  };

  const setDeviceControl = async (clientId: string, enabled: boolean) => {
    const api = window.openAdminOS;
    if (!api?.setGatewayClientDeviceControl || busyAction) return;
    setBusyAction(`device-control:${clientId}`);
    setError(null);
    try {
      setGatewayStatus(await api.setGatewayClientDeviceControl(clientId, enabled));
      setDeviceControlConfirmation(null);
    } catch (caught) {
      setError(gatewayActionError("Device control access could not be changed", caught, "Check the pairing and try again."));
    } finally {
      setBusyAction(null);
    }
  };

  const revokeClient = async (clientId: string) => {
    const api = window.openAdminOS;
    if (!api?.revokeGatewayClient || busyAction) return;
    setBusyAction(`revoke:${clientId}`);
    setError(null);
    try {
      setGatewayStatus(await api.revokeGatewayClient(clientId));
      setPairingToken(null);
    } catch (caught) {
      setError(
        gatewayActionError(
          "The client pairing could not be revoked",
          caught,
          "Check that the gateway is available, then try again.",
        ),
      );
    } finally {
      setBusyAction(null);
    }
  };

  const disableGateway = async () => {
    const api = window.openAdminOS;
    if (!api?.disableGateway || busyAction) return;
    setBusyAction("disable");
    setError(null);
    try {
      setGatewayStatus(await api.disableGateway());
      setPairingToken(null);
    } catch (caught) {
      setError(
        gatewayActionError(
          "The gateway could not be disabled",
          caught,
          "Check the listener status, then try again.",
        ),
      );
    } finally {
      setBusyAction(null);
    }
  };

  const copyEndpoint = async () => {
    if (!endpoint) return;
    try {
      await copyTextToClipboard(endpoint);
      setEndpointCopied(true);
      window.setTimeout(() => setEndpointCopied(false), 1500);
    } catch (caught) {
      setError(
        gatewayActionError(
          "The loopback URL could not be copied",
          caught,
          "Select the URL and copy it manually.",
        ),
      );
    }
  };

  const confirmGatewayAction = async () => {
    if (!pendingConfirmation || busyAction) return;
    if (pendingConfirmation.kind === "revoke") {
      await revokeClient(pendingConfirmation.clientId);
    } else {
      await disableGateway();
    }
    setPendingConfirmation(null);
  };

  const confirmationCopy = gatewayConfirmationCopy(pendingConfirmation);

  return (
    <div className="max-w-[1040px] overflow-hidden rounded-[10px] bg-[var(--color-surface)] ring-1 ring-[var(--color-border)]">
        {!gatewayAvailable ? (
            <div className="p-5 text-base leading-5 text-[var(--color-text-soft)]">
              Gateway controls are unavailable in this build. Open this section in
              the desktop app with gateway support enabled.
            </div>
        ) : loading ? (
            <div role="status" className="p-5 text-base text-[var(--color-text-muted)]">
              Loading local gateway status…
            </div>
        ) : gatewayStatus === null ? (
            <div className="p-5 text-base leading-5 text-[var(--color-text-soft)]">
              Gateway status is unavailable. Use the recovery below, then reload
              this section.
            </div>
        ) : !gatewayStatus?.enabled ? (
            <form onSubmit={(event) => void enableGateway(event)} className="p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="max-w-[620px]">
                  <div className="text-base font-medium text-[var(--color-text)]">
                    Local MCP gateway
                  </div>
                  <p className="mt-1 text-sm leading-5 text-[var(--color-text-soft)]">
                    The gateway is a local, loopback-only MCP server. It lets
                    external AI clients read one bound tenant and propose changes
                    that you still confirm by hand.
                  </p>
                </div>
                <Badge tone="neutral">Off</Badge>
              </div>

              <div className="mt-5 grid gap-4 sm:grid-cols-[minmax(0,1fr)_180px]">
                <div>
                  <label
                    htmlFor="gateway-tenant"
                    className="block text-sm font-medium text-[var(--color-text-soft)]"
                  >
                    Bound tenant
                  </label>
                  <Select
                    id="gateway-tenant"
                    name="gateway-tenant"
                    required
                    value={selectedTenantId}
                    onChange={(event) => setSelectedTenantId(event.target.value)}
                    disabled={busyAction !== null || tenants.length === 0}
                    className="mt-1.5 h-9 w-full rounded-lg bg-[var(--color-bg-raised)] px-3 text-base text-[var(--color-text)] ring-1 ring-[var(--color-border)] focus:outline-none focus:ring-[var(--color-accent)] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {tenants.length === 0 ? (
                      <option value="">No connected tenant</option>
                    ) : (
                      tenants.map((tenant) => (
                        <option key={tenant.id} value={tenant.id}>
                          {tenant.displayName}
                        </option>
                      ))
                    )}
                  </Select>
                </div>
                <div>
                  <label
                    htmlFor="gateway-port"
                    className="block text-sm font-medium text-[var(--color-text-soft)]"
                  >
                    Port (optional)
                  </label>
                  <input
                    id="gateway-port"
                    name="gateway-port"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={65_535}
                    step={1}
                    autoComplete="off"
                    value={portInput}
                    onChange={(event) => setPortInput(event.target.value)}
                    placeholder={String(gatewayStatus?.port ?? 47_891)}
                    disabled={busyAction !== null}
                    className="mt-1.5 h-9 w-full rounded-lg bg-[var(--color-bg-raised)] px-3 text-base tabular-nums text-[var(--color-text)] ring-1 ring-[var(--color-border)] placeholder:text-[var(--color-text-placeholder)] focus:outline-none focus:ring-[var(--color-accent)] disabled:cursor-not-allowed disabled:opacity-50"
                  />
                </div>
              </div>

              <p className="mt-4 text-sm leading-5 text-[var(--color-text-muted)]">
                Reads use the selected tenant. Write proposals require typed confirmation in this app.
              </p>

              <div className="mt-5 flex justify-end">
                <Switch
                  className="w-auto gap-3"
                  checked={false}
                  disabled={busyAction !== null || !selectedTenantId}
                  onCheckedChange={(checked) => {
                    if (checked) void enableGateway();
                  }}
                  label={busyAction === "enable" ? "Enabling" : "Enable gateway"}
                />
              </div>
            </form>
        ) : (
          <>
              <div className="p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="text-base font-medium text-[var(--color-text)]">
                      Local gateway
                    </div>
                    <p className="mt-1 text-sm leading-5 text-[var(--color-text-soft)]">
                      The listener accepts paired clients on this device only.
                    </p>
                  </div>
                  <Badge tone={gatewayStatus.running ? "success" : "warning"}>
                    <StatusDot tone={gatewayStatus.running ? "success" : "warning"} />
                    {gatewayStatus.running ? "Running" : "Listener stopped"}
                  </Badge>
                  <Switch
                    className="w-auto gap-3"
                    checked
                    disabled={busyAction !== null}
                    onCheckedChange={(checked) => {
                      if (!checked) setPendingConfirmation({ kind: "disable" });
                    }}
                    label="Gateway enabled"
                  />
                </div>

                <dl className="mt-4 grid gap-3 rounded-lg bg-[var(--color-bg-raised)] p-4 ring-1 ring-[var(--color-border-soft)] sm:grid-cols-3">
                  <GatewayFact
                    label="Bound tenant"
                    value={
                      boundTenant?.displayName ??
                      gatewayStatus.boundTenantId ??
                      "No tenant"
                    }
                  />
                  <GatewayFact
                    label="Listener port"
                    value={listeningPort ? String(listeningPort) : "Not listening"}
                    mono
                  />
                  <GatewayFact
                    label="Paired clients"
                    value={pairedClientCount.toLocaleString()}
                  />
                </dl>

                {endpoint && (
                  <div className="mt-4">
                    <div className="text-xs font-medium text-[var(--color-text-muted)]">
                      Loopback URL
                    </div>
                    <div className="mt-1.5 flex items-center gap-2 rounded-lg bg-[var(--color-bg-raised)] px-3 py-2 ring-1 ring-[var(--color-border-soft)]">
                      <code className="min-w-0 flex-1 break-all font-mono text-sm text-[var(--color-text)]">
                        {endpoint}
                      </code>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => void copyEndpoint()}
                        aria-label="Copy loopback URL"
                      >
                        {endpointCopied ? "Copied" : "Copy"}
                      </Button>
                    </div>
                  </div>
                )}

                <p className="mt-4 text-sm leading-5 text-[var(--color-text-muted)]">
                  Reads are scoped to {boundTenant?.displayName ?? "the bound tenant"}.
                  Write proposals require typed confirmation in this app.
                </p>
              </div>

            {pairingToken && (
                <div className="border-t border-[var(--color-border-soft)] p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="text-base font-medium text-[var(--color-text)]">
                        Pairing token for {pairingToken.clientName}
                      </h3>
                      <p className="mt-1 text-sm leading-5 text-[var(--color-text-soft)]">
                        This token is shown once and is not stored. Copy it now and
                        set it as the Bearer token in this client's MCP configuration.
                        To replace it, revoke the client and pair it again.
                      </p>
                    </div>
                    <Badge tone="warning">Shown once</Badge>
                  </div>
                  <OutputJsonBlock
                    value={pairingToken.token}
                    copyLabel="Copy pairing token"
                    className="mt-4"
                  />
                </div>
            )}

            <div className="border-t border-[var(--color-border-soft)]">
              <div className="border-b border-[var(--color-border-soft)] px-5 py-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <h3 className="text-base font-medium text-[var(--color-text)]">
                      Connected clients
                    </h3>
                    <p className="mt-1 text-sm leading-5 text-[var(--color-text-muted)]">
                      {pairedClientCount.toLocaleString()} paired client
                      {pairedClientCount === 1 ? "" : "s"} for this local gateway. Each
                      client has its own token, and its proposals carry the name you
                      give it here.
                    </p>
                  </div>
                  <form
                    onSubmit={(event) => void pairClient(event)}
                    className="flex max-w-[360px] items-end gap-2"
                  >
                    <div>
                      <label
                        htmlFor="gateway-client-name"
                        className="block text-xs font-medium text-[var(--color-text-muted)]"
                      >
                        Client name
                      </label>
                      <input
                        id="gateway-client-name"
                        name="gateway-client-name"
                        type="text"
                        autoComplete="off"
                        maxLength={100}
                        value={clientNameInput}
                        onChange={(event) => setClientNameInput(event.target.value)}
                        placeholder="Claude Code"
                        disabled={busyAction !== null}
                        className="mt-1.5 h-8 w-[180px] rounded-lg bg-[var(--color-bg-raised)] px-3 text-sm text-[var(--color-text)] ring-1 ring-[var(--color-border)] placeholder:text-[var(--color-text-placeholder)] focus:outline-none focus:ring-[var(--color-accent)] disabled:cursor-not-allowed disabled:opacity-50"
                      />
                    </div>
                    <Button
                      type="submit"
                      size="sm"
                      variant="secondary"
                      disabled={busyAction !== null}
                    >
                      {busyAction === "pair" ? "Pairing…" : "Pair client"}
                    </Button>
                  </form>
                </div>
              </div>

              {gatewayStatus.clients.length === 0 ? (
                <div className="px-5 py-6 text-sm text-[var(--color-text-muted)]">
                  No clients are paired with this gateway.
                </div>
              ) : (
                <ul aria-label="Connected gateway clients" className="divide-y divide-[var(--color-border-soft)]">
                  {gatewayStatus.clients.map((client) => (
                    <li
                      key={client.id}
                      className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-base font-medium text-[var(--color-text)]">
                          {client.name}
                          {client.needsPairing && <Badge tone="warning">Pair again</Badge>}
                        </div>
                        <div className="mt-0.5 text-xs text-[var(--color-text-muted)]">
                          {client.needsPairing
                            ? "Used the shared token from an earlier version, which no longer works. Pair it again under the same name to issue its own token."
                            : `Paired ${formatDateTime(client.createdAt)}`}
                        </div>
                      </div>
                      <Switch
                        data-gateway-device-control
                        className="w-auto! gap-2 py-1 [&>span>span]:text-xs"
                        checked={client.deviceControl === true}
                        label={`Device control: ${client.deviceControl ? "On" : "Off"}`}
                        aria-label={`Device control for ${client.name}`}
                        disabled={busyAction !== null || client.needsPairing || !window.openAdminOS?.setGatewayClientDeviceControl}
                        onCheckedChange={enabled => {
                          if (enabled) setDeviceControlConfirmation(client.id);
                          else void setDeviceControl(client.id, false);
                        }}
                      />
                      <Button
                        type="button"
                        size="sm"
                        variant="danger"
                        disabled={busyAction !== null}
                        onClick={() =>
                          setPendingConfirmation({
                            kind: "revoke",
                            clientId: client.id,
                            clientName: client.name,
                          })
                        }
                        aria-label={`Revoke ${client.name}`}
                      >
                        {busyAction === `revoke:${client.id}` ? "Revoking…" : "Revoke"}
                      </Button>
                      {deviceControlConfirmation === client.id ? (
                        <div className="w-full space-y-3 rounded-lg bg-[var(--color-bg-raised)] p-3 text-sm text-[var(--color-text-soft)]">
                          <p>{client.name} can ask to control portals and apps on this device. Each session needs your Allow in OpenAdminOS, and every action waits for your confirmation.</p>
                          <div className="flex flex-wrap justify-end gap-2">
                            <Button size="sm" variant="ghost" disabled={busyAction !== null} onClick={() => setDeviceControlConfirmation(null)}>Cancel</Button>
                            <Button size="sm" variant="primary" disabled={busyAction !== null} onClick={() => void setDeviceControl(client.id, true)}>Enable device control</Button>
                          </div>
                        </div>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}

              <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--color-border-soft)] px-5 py-4">
                <p className="max-w-[560px] text-sm leading-5 text-[var(--color-text-muted)]">
                  Disabling stops the loopback listener and revokes every paired
                  client. Pair clients again after you enable it.
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="danger"
                  disabled={busyAction !== null}
                  onClick={() => setPendingConfirmation({ kind: "disable" })}
                >
                  {busyAction === "disable" ? "Disabling…" : "Disable gateway"}
                </Button>
              </div>
            </div>
          </>
        )}

        {error && (
          <div
            role="alert"
            className="border-t border-[var(--color-border-soft)] bg-[var(--color-danger-soft)] px-5 py-4 text-sm leading-5 text-[var(--color-danger)]"
          >
            {error}
          </div>
        )}
      <Modal
        open={pendingConfirmation !== null}
        onClose={() => {
          if (!busyAction) setPendingConfirmation(null);
        }}
        size="md"
      >
        <ModalHeader
          title={confirmationCopy.title}
          subtitle="This changes local gateway access."
          onClose={() => {
            if (!busyAction) setPendingConfirmation(null);
          }}
        />
        <div className="p-6">
          <p className="text-base leading-relaxed text-[var(--color-text-soft)]">
            {confirmationCopy.detail}
          </p>
          <div className="mt-6 flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              disabled={busyAction !== null}
              onClick={() => setPendingConfirmation(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="danger"
              disabled={busyAction !== null}
              onClick={() => void confirmGatewayAction()}
            >
              {busyAction ? confirmationCopy.busyLabel : confirmationCopy.confirmLabel}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

function GatewayFact({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium text-[var(--color-text-muted)]">
        {label}
      </dt>
      <dd
        className={`mt-1 truncate text-sm text-[var(--color-text)] ${mono ? "font-mono" : ""}`}
        title={value}
      >
        {value}
      </dd>
    </div>
  );
}

/** The message the main process threw, without the wrapper Electron adds to it. */
function hostErrorMessage(caught: unknown): string {
  const raw = caught instanceof Error ? caught.message : String(caught);
  return raw.replace(/^Error invoking remote method ['"][^'"]+['"]: (?:\w*Error: )?/, "").trim();
}

function gatewayActionError(
  prefix: string,
  caught: unknown,
  recovery: string,
): string {
  const reason = userFacingErrorReason(hostErrorMessage(caught));
  return reason ? `${prefix}: ${reason} ${recovery}` : `${prefix}. ${recovery}`;
}

function gatewayConfirmationCopy(
  confirmation:
    | { kind: "revoke"; clientId: string; clientName: string }
    | { kind: "disable" }
    | null,
): { title: string; detail: string; confirmLabel: string; busyLabel: string } {
  if (confirmation?.kind === "revoke") {
    return {
      title: `Revoke ${confirmation.clientName}?`,
      detail:
        "Its token stops working on the next request. It can connect again only after you pair it again and update its configuration with the new token.",
      confirmLabel: "Revoke client",
      busyLabel: "Revoking…",
    };
  }
  return {
    title: "Disable gateway?",
    detail:
      "The loopback listener will stop and every paired client is revoked. After you enable the gateway again, pair each client again.",
    confirmLabel: "Disable gateway now",
    busyLabel: "Disabling…",
  };
}

function GeneralSection() {
  const { state, refresh } = useAppState();
  const { answerFont, setAnswerFont } = useAnswerFont();
  const { density, setDensity } = useDensity();
  const [schedulerLaunch, setSchedulerLaunch] =
    useState<SchedulerLaunchSettings | null>(null);
  const [companionLaunch, setCompanionLaunch] =
    useState<CompanionLaunchSettings | null>(null);
  const [sandboxSettings, setSandboxSettings] =
    useState<SandboxSettings | null>(null);
  const [runHistoryRetention, setRunHistoryRetention] =
    useState<RunHistoryRetentionSettings | null>(null);
  const [runHistoryDraft, setRunHistoryDraft] =
    useState<RunHistoryRetentionDraft>(() =>
      runHistoryRetentionDraftFromSettings(null),
    );
  const [lastPruneResult, setLastPruneResult] =
    useState<RunHistoryPruneResult | null>(null);
  const [driftRetention, setDriftRetention] =
    useState<DriftRetentionSettings | null>(null);
  const [driftDraft, setDriftDraft] =
    useState<DriftRetentionDraft>(() => driftRetentionDraftFromSettings(null));
  const [lastDriftPruneResult, setLastDriftPruneResult] =
    useState<DriftHistoryPruneResult | null>(null);
  const [schedulerBusy, setSchedulerBusy] = useState(false);
  const [companionBusy, setCompanionBusy] = useState(false);
  const [sandboxBusy, setSandboxBusy] = useState(false);
  const [runHistoryBusy, setRunHistoryBusy] =
    useState<"saving" | "pruning" | null>(null);
  const [driftBusy, setDriftBusy] =
    useState<"saving" | "pruning" | null>(null);
  const [auditExportFormat, setAuditExportFormat] =
    useState<AuditLogExportFormat>("json");
  const [auditExportBusy, setAuditExportBusy] = useState(false);
  const [auditExportNotStartedByPerson, setAuditExportNotStartedByPerson] = useState(false);
  const [auditLogStatus, setAuditLogStatus] = useState<AuditLogStatus | null>(null);
  const [schedulerError, setSchedulerError] = useState<string | null>(null);
  const [companionError, setCompanionError] = useState<string | null>(null);
  const [sandboxError, setSandboxError] = useState<string | null>(null);
  const [runHistoryError, setRunHistoryError] = useState<string | null>(null);
  const [runHistoryNotice, setRunHistoryNotice] = useState<string | null>(null);
  const [driftError, setDriftError] = useState<string | null>(null);
  const [driftNotice, setDriftNotice] = useState<string | null>(null);
  const [auditExportNotice, setAuditExportNotice] = useState<string | null>(null);
  const activeTenant = state.activeTenantId
    ? state.tenants.find((tenant) => tenant.id === state.activeTenantId)
    : undefined;
  const scheduledCount = state.installedAgents.filter(
    (agent) => agent.schedule?.enabled === true,
  ).length;

  useEffect(() => {
    let cancelled = false;
    const api = window.openAdminOS;
    if (!api) return;
    api
      .getSchedulerLaunchSettings()
      .then((settings) => {
        if (!cancelled) setSchedulerLaunch(settings);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setSchedulerError(error instanceof Error ? error.message : String(error));
        }
      });
    api
      .getCompanionLaunchSettings()
      .then((settings) => {
        if (!cancelled) setCompanionLaunch(settings);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setCompanionError(error instanceof Error ? error.message : String(error));
        }
      });
    api
      .getSandboxSettings()
      .then((settings) => {
        if (!cancelled) setSandboxSettings(settings);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setSandboxError(error instanceof Error ? error.message : String(error));
        }
      });
    api
      .getAuditLogStatus()
      .then((status) => {
        if (!cancelled) setAuditLogStatus(status);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setAuditLogStatus({
            lastFailure: {
              failedAt: new Date().toISOString(),
              message: `Its status could not be read. ${error instanceof Error ? error.message : String(error)}`,
            },
          });
        }
      });
    api
      .getRunHistoryRetentionSettings()
      .then((settings) => {
        if (!cancelled) {
          setRunHistoryRetention(settings);
          setRunHistoryDraft(runHistoryRetentionDraftFromSettings(settings));
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setRunHistoryError(error instanceof Error ? error.message : String(error));
        }
      });
    api
      .getDriftRetentionSettings()
      .then((settings) => {
        if (!cancelled) {
          setDriftRetention(settings);
          setDriftDraft(driftRetentionDraftFromSettings(settings));
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setDriftError(error instanceof Error ? error.message : String(error));
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const toggleSchedulerLaunch = async () => {
    if (!schedulerLaunch?.supported) return;
    setSchedulerBusy(true);
    setSchedulerError(null);
    try {
      const next = await window.openAdminOS?.setSchedulerLaunchEnabled(
        !schedulerLaunch.enabled,
      );
      if (next) setSchedulerLaunch(next);
    } catch (error) {
      setSchedulerError(error instanceof Error ? error.message : String(error));
    } finally {
      setSchedulerBusy(false);
    }
  };

  const toggleCompanionLaunch = async () => {
    if (!companionLaunch?.supported) return;
    setCompanionBusy(true);
    setCompanionError(null);
    try {
      const next = await window.openAdminOS?.setCompanionLaunchEnabled(
        !companionLaunch.enabled,
      );
      if (next) setCompanionLaunch(next);
    } catch (error) {
      setCompanionError(error instanceof Error ? error.message : String(error));
    } finally {
      setCompanionBusy(false);
    }
  };

  const toggleSandboxedCode = async () => {
    setSandboxBusy(true);
    setSandboxError(null);
    try {
      const next = await window.openAdminOS?.setSandboxedCodeEnabled(
        !sandboxSettings?.enabled,
      );
      if (next) setSandboxSettings(next);
    } catch (error) {
      setSandboxError(error instanceof Error ? error.message : String(error));
    } finally {
      setSandboxBusy(false);
    }
  };

  const saveRunHistoryRetention = async () => {
    const api = window.openAdminOS;
    if (!api || runHistoryBusy) return;
    if (
      !runHistoryDraft.neverPrune &&
      !runHistoryDraft.keepLastRunsEnabled &&
      !runHistoryDraft.keepDaysEnabled
    ) {
      setRunHistoryError("Enable at least one retention rule, or choose never prune.");
      return;
    }
    setRunHistoryBusy("saving");
    setRunHistoryError(null);
    setRunHistoryNotice(null);
    try {
      const next = await api.setRunHistoryRetentionSettings({
        neverPrune: runHistoryDraft.neverPrune,
        keepLastRuns: runHistoryDraft.keepLastRunsEnabled
          ? runHistoryDraft.keepLastRuns
          : null,
        keepDays: runHistoryDraft.keepDaysEnabled
          ? runHistoryDraft.keepDays
          : null,
      });
      setRunHistoryRetention(next);
      setRunHistoryDraft(runHistoryRetentionDraftFromSettings(next));
      setRunHistoryNotice("Run-history retention saved.");
    } catch (error) {
      setRunHistoryError(error instanceof Error ? error.message : String(error));
    } finally {
      setRunHistoryBusy(null);
    }
  };

  const pruneRunHistoryNow = async () => {
    const api = window.openAdminOS;
    if (!api || runHistoryBusy) return;
    setRunHistoryBusy("pruning");
    setRunHistoryError(null);
    setRunHistoryNotice(null);
    try {
      const result = await api.pruneRunHistoryNow();
      setLastPruneResult(result);
      setRunHistoryNotice(result.reason);
      await refresh();
    } catch (error) {
      setRunHistoryError(error instanceof Error ? error.message : String(error));
    } finally {
      setRunHistoryBusy(null);
    }
  };

  const saveDriftRetention = async () => {
    const api = window.openAdminOS;
    if (!api || driftBusy) return;
    setDriftBusy("saving");
    setDriftError(null);
    setDriftNotice(null);
    try {
      const next = await api.setDriftRetentionSettings({
        neverPrune: driftDraft.neverPrune,
        keepDays: driftDraft.neverPrune ? null : driftDraft.keepDays,
      });
      setDriftRetention(next);
      setDriftDraft(driftRetentionDraftFromSettings(next));
      setDriftNotice("Change-history retention saved.");
    } catch (error) {
      setDriftError(error instanceof Error ? error.message : String(error));
    } finally {
      setDriftBusy(null);
    }
  };

  const pruneDriftHistoryNow = async () => {
    const api = window.openAdminOS;
    if (!api || driftBusy) return;
    setDriftBusy("pruning");
    setDriftError(null);
    setDriftNotice(null);
    try {
      const result = await api.pruneDriftHistoryNow();
      setLastDriftPruneResult(result);
      setDriftNotice(result.reason);
    } catch (error) {
      setDriftError(error instanceof Error ? error.message : String(error));
    } finally {
      setDriftBusy(null);
    }
  };

  const exportAuditLog = async () => {
    const api = window.openAdminOS;
    if (!api || auditExportBusy) return;
    setAuditExportBusy(true);
    setRunHistoryError(null);
    setRunHistoryNotice(null);
    setAuditExportNotice(null);
    try {
      const exported = await api.exportAuditLog({
        format: auditExportFormat,
        saveToFile: true,
        ...(auditExportNotStartedByPerson ? { notStartedByPerson: true } : {}),
      });
      const saved = exported.savedFile;
      if (!saved) throw new Error("The desktop did not return a save result. Restart the app and try again.");
      if (saved.canceled) {
        setAuditExportNotice("Audit log export cancelled.");
        return;
      }
      setAuditExportNotice(
        `Audit log saved locally. ${exported.eventCount.toLocaleString()} events. Final hash ${exported.hashChain.finalHash.slice(0, 12)}...`,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      // A failed integrity check, or an audit log that could not be read,
      // carries its own next step; another folder would not help.
      setRunHistoryError(
        /integrity check|nothing was exported/.test(message)
          ? `Audit log export failed: ${message}`
          : `Audit log export failed: ${message} Try again and choose a writable local folder in the save dialog.`,
      );
    } finally {
      setAuditExportBusy(false);
      // An export records what the state shows, so a failure may be new or cleared.
      void api.getAuditLogStatus().then(setAuditLogStatus).catch(() => undefined);
    }
  };

  return (
    <div className="max-w-[720px]">
      <div className="overflow-hidden rounded-[10px] bg-[var(--color-surface)] ring-1 ring-[var(--color-border)]">
        <SettingRow
          id="answer-font"
          description="Used for Chat answers. This preference is stored on this device."
          control={
            <SegmentedControl
              ariaLabel="Answer font"
              value={answerFont}
              options={[
                { id: "serif", label: "Serif" },
                { id: "sans", label: "Sans" },
              ]}
              onValueChange={(value) => setAnswerFont(value === "sans" ? "sans" : "serif")}
            />
          }
        />
        <SettingRow
          id="density"
          description="Changes list, table, and navigation spacing on this device."
          control={
            <SegmentedControl
              ariaLabel="Density"
              value={density}
              options={[
                { id: "comfortable", label: "Comfortable" },
                { id: "compact", label: "Compact" },
              ]}
              onValueChange={(value) => setDensity(value === "compact" ? "compact" : "comfortable")}
            />
          }
        />
        <SettingRow
          id="menu-bar-companion"
          description={
            companionLaunch?.supported
              ? companionLaunch.status === "requires-approval"
                ? `${companionLaunch.detail} The companion uses the same local store, active tenant, provider, schedules, and Chat path as the full app.`
                : `${companionLaunch.detail} It opens as a compact macOS status item and routes setup, hosted-provider confirmation, and write review back to the full app.`
              : (companionLaunch?.detail ?? "The menu bar companion is available on macOS only.")
          }
          control={
            <Switch
              className="w-auto gap-3"
              checked={companionLaunch?.enabled ?? false}
              disabled={!companionLaunch?.supported || companionBusy}
              onCheckedChange={() => void toggleCompanionLaunch()}
              label={companionBusy
                ? "Saving..."
                : companionLaunchLabel(companionLaunch)}
            />
          }
        />
        {companionError && (
          <div className="rounded-lg bg-[var(--color-danger-soft)] px-3 py-2 text-sm text-[var(--color-danger)] ring-1 ring-[var(--color-danger)]/30">
            {companionError}
          </div>
        )}
        <SettingRow
          id="os-scheduler"
          description={
            schedulerLaunch?.supported
              ? schedulerLaunch.requiresTenant
                ? `Connect a Microsoft 365 tenant before enabling scheduled background runs. ${scheduledCount} active schedule${scheduledCount === 1 ? "" : "s"}.`
                : `${schedulerLaunch.detail} Due schedules run through the signed OpenAdminOS app and write results to local history. ${scheduledCount} active schedule${scheduledCount === 1 ? "" : "s"}.`
              : (schedulerLaunch?.detail ?? "Background launch support is unavailable on this platform.")
          }
          control={
            <Switch
              className="w-auto gap-3"
              checked={schedulerLaunch?.enabled ?? false}
              disabled={!schedulerLaunch?.supported || schedulerLaunch.requiresTenant || schedulerBusy}
              onCheckedChange={() => void toggleSchedulerLaunch()}
              label={schedulerBusy
                ? "Saving…"
                : schedulerLaunch?.enabled
                  ? "OS scheduled"
                  : schedulerLaunch?.requiresTenant
                    ? "Tenant required"
                    : "Manual only"}
            />
          }
        />
        {schedulerError && (
          <div className="rounded-lg bg-[var(--color-danger-soft)] px-3 py-2 text-sm text-[var(--color-danger)] ring-1 ring-[var(--color-danger)]/30">
            {schedulerError}
          </div>
        )}
        {schedulerLaunch?.supported && (
          <div className="border-b border-[var(--color-border-soft)] bg-[var(--color-bg-raised)] px-5 py-3">
            <dl className="grid gap-x-6 md:grid-cols-2">
              <KeyValue label="Last wake" value={schedulerLaunch.lastWakeAt ? formatRelative(schedulerLaunch.lastWakeAt) : "Not yet"} />
              <KeyValue label="Last success" value={schedulerLaunch.lastSuccessAt ? formatRelative(schedulerLaunch.lastSuccessAt) : "Not yet"} />
              <KeyValue label="Next due" value={schedulerLaunch.nextDueAt ? `${schedulerLaunch.nextDueAgentName ?? "Agent"} · ${formatFuture(schedulerLaunch.nextDueAt)}` : "None"} />
              <KeyValue label="Active schedules" value={`${schedulerLaunch.activeScheduleCount ?? scheduledCount}`} />
            </dl>
            {schedulerLaunch.lastError && (
              <div className="mt-3 rounded-md bg-[var(--color-danger-soft)] px-3 py-2 text-sm text-[var(--color-danger)] ring-1 ring-[var(--color-danger)]/30">
                {schedulerLaunch.lastError}
              </div>
            )}
          </div>
        )}
        <SettingRow
          id="default-tenant-scope"
          description={
            activeTenant
              ? "Agents use this tenant unless overridden at run time. Change in Connections."
              : "No tenant connected. Connect one from Connections."
          }
          control={
            activeTenant ? (
              <Badge tone="success">{activeTenant.displayName}</Badge>
            ) : (
              <Badge tone="warning">None</Badge>
            )
          }
        />
        <SettingRow
          id="run-history-retention"
          stacked
          description="Pruning removes old run records from local history. Workspace-linked or workspace-pinned runs, queued/running runs, and runs awaiting confirmation are kept. The job runs at startup and on the scheduler tick."
          control={
            <RunHistoryRetentionControls
              draft={runHistoryDraft}
              saved={runHistoryRetention}
              runCount={state.runs.length}
              busy={runHistoryBusy}
              lastResult={lastPruneResult}
              onChange={setRunHistoryDraft}
              onSave={() => void saveRunHistoryRetention()}
              onPruneNow={() => void pruneRunHistoryNow()}
            />
          }
        />
        <SettingRow
          id="experimental-sandboxed-code"
          description={
            sandboxSettings?.enabled
              ? `${formatSandboxValue(sandboxSettings.diagnostics)}. Only code-backed preview agents use MXC; YAML agents keep using the manifest interpreter.`
              : "Off by default. Enables MXC only for built-in code-backed preview agents such as Intune Device Posture Auditor."
          }
          control={
            <Switch
              className="w-auto gap-3"
              checked={sandboxSettings?.enabled ?? false}
              disabled={sandboxBusy}
              onCheckedChange={() => void toggleSandboxedCode()}
              label={sandboxBusy
                ? "Saving…"
                : sandboxSettings?.enabled
                  ? sandboxSettings.diagnostics.status === "available"
                    ? "Enabled"
                    : "Enabled, unavailable"
                  : "Disabled"}
            />
          }
        />
        {sandboxError && (
          <div className="border-b border-[var(--color-border-soft)] bg-[var(--color-danger-soft)] px-5 py-3 text-sm text-[var(--color-danger)]">
            {sandboxError}
          </div>
        )}
        <SettingRow
          id="destructive-confirmation"
          description="Always on. Cannot be disabled. See the spec for why."
          control={
            <Badge tone="success">
              <IconLock size={10} /> Always on
            </Badge>
          }
        />
        <SettingRow
          id="change-history"
          description="Pruning removes old local drift snapshots and historical object versions. Current object state is never deleted. The job runs at startup and on the scheduler tick."
          control={
            <DriftRetentionControls
              draft={driftDraft}
              saved={driftRetention}
              busy={driftBusy}
              lastResult={lastDriftPruneResult}
              onChange={setDriftDraft}
              onSave={() => void saveDriftRetention()}
              onPruneNow={() => void pruneDriftHistoryNow()}
            />
          }
        />
        <SettingRow
          id="audit-log-export"
          description="Exports run events, write confirmations, Graph write attempts and results, connector deliveries, hosted-provider consent acknowledgements, and changes to connections, organizations, provider, model, public references and schedule assignments. Events are recorded when they happen and kept for 10 years, whatever run-history retention removes."
          control={
            <AuditLogExportControls
              format={auditExportFormat}
              busy={auditExportBusy}
              notStartedByPerson={auditExportNotStartedByPerson}
              onNotStartedByPersonChange={setAuditExportNotStartedByPerson}
              onFormatChange={setAuditExportFormat}
              onExport={() => void exportAuditLog()}
            />
          }
        />
        {auditLogStatus?.lastFailure && (
          <AuditLogFailureNotice failure={auditLogStatus.lastFailure} />
        )}
        {auditLogStatus?.unrecordedResults && (
          <AuditLogUnrecordedResultsNotice unrecorded={auditLogStatus.unrecordedResults} />
        )}
        {(runHistoryError || runHistoryNotice || driftError || driftNotice || auditExportNotice) && (
          <div
            role={runHistoryError || driftError ? "alert" : "status"}
            aria-live={runHistoryError || driftError ? "assertive" : "polite"}
            className={`rounded-lg px-3 py-2 text-sm ring-1 ${
              runHistoryError || driftError
                ? "bg-[var(--color-danger-soft)] text-[var(--color-danger)] ring-[var(--color-danger)]/30"
                : "bg-[var(--color-bg-raised)] text-[var(--color-text-muted)] ring-[var(--color-border-soft)]"
            }`}
          >
            {runHistoryError ?? driftError ?? runHistoryNotice ?? driftNotice ?? auditExportNotice}
          </div>
        )}
      </div>
    </div>
  );
}

function RunHistoryRetentionControls({
  draft,
  saved,
  runCount,
  busy,
  lastResult,
  onChange,
  onSave,
  onPruneNow,
}: {
  draft: RunHistoryRetentionDraft;
  saved: RunHistoryRetentionSettings | null;
  runCount: number;
  busy: "saving" | "pruning" | null;
  lastResult: RunHistoryPruneResult | null;
  onChange: (draft: RunHistoryRetentionDraft) => void;
  onSave: () => void;
  onPruneNow: () => void;
}) {
  const controlsDisabled = busy !== null || draft.neverPrune;
  const valid =
    draft.neverPrune || draft.keepLastRunsEnabled || draft.keepDaysEnabled;

  return (
    <div className="w-[430px] max-w-[52vw] space-y-2 text-xs">
      <div className="flex items-center justify-between gap-3">
        <Badge tone={draft.neverPrune ? "warning" : "neutral"}>
          {draft.neverPrune ? "Never prune" : runHistoryRetentionSummary(saved)}
        </Badge>
        <span className="text-[var(--color-text-muted)]">
          {runCount.toLocaleString()} records
        </span>
      </div>

      <label
        htmlFor="run-history-never-prune"
        className="flex items-center gap-2 rounded-md bg-[var(--color-bg-raised)] px-2 py-1.5 text-[var(--color-text-soft)] ring-1 ring-[var(--color-border-soft)]"
      >
        <input
          id="run-history-never-prune"
          name="run-history-never-prune"
          type="checkbox"
          checked={draft.neverPrune}
          disabled={busy !== null}
          onChange={(event) =>
            onChange({ ...draft, neverPrune: event.currentTarget.checked })
          }
        />
        <span>Never prune</span>
      </label>

      <div className="grid grid-cols-2 gap-2">
        <div
          className={`rounded-md bg-[var(--color-bg-raised)] p-2 ring-1 ring-[var(--color-border-soft)] ${
            controlsDisabled ? "opacity-60" : ""
          }`}
        >
          <label
            htmlFor="run-history-keep-last-runs-enabled"
            className="flex items-center gap-2 text-[var(--color-text-soft)]"
          >
            <input
              id="run-history-keep-last-runs-enabled"
              name="run-history-keep-last-runs-enabled"
              type="checkbox"
              checked={draft.keepLastRunsEnabled}
              disabled={controlsDisabled}
              onChange={(event) =>
                onChange({
                  ...draft,
                  keepLastRunsEnabled: event.currentTarget.checked,
                })
              }
            />
            Keep newest
          </label>
          <label htmlFor="run-history-keep-last-runs" className="sr-only">
            Runs to keep
          </label>
          <input
            id="run-history-keep-last-runs"
            name="run-history-keep-last-runs"
            type="number"
            min={1}
            max={100000}
            inputMode="numeric"
            value={draft.keepLastRuns}
            disabled={controlsDisabled || !draft.keepLastRunsEnabled}
            onChange={(event) =>
              onChange({
                ...draft,
                keepLastRuns: boundedRetentionValue(
                  event.currentTarget.valueAsNumber,
                  draft.keepLastRuns,
                  1,
                  100_000,
                ),
              })
            }
            className="mt-2 h-7 w-full rounded-md border border-[var(--color-border-soft)] bg-[var(--color-bg)] px-2 text-sm text-[var(--color-text)] outline-none focus:border-[var(--color-accent)]"
          />
        </div>

        <div
          className={`rounded-md bg-[var(--color-bg-raised)] p-2 ring-1 ring-[var(--color-border-soft)] ${
            controlsDisabled ? "opacity-60" : ""
          }`}
        >
          <label
            htmlFor="run-history-keep-days-enabled"
            className="flex items-center gap-2 text-[var(--color-text-soft)]"
          >
            <input
              id="run-history-keep-days-enabled"
              name="run-history-keep-days-enabled"
              type="checkbox"
              checked={draft.keepDaysEnabled}
              disabled={controlsDisabled}
              onChange={(event) =>
                onChange({
                  ...draft,
                  keepDaysEnabled: event.currentTarget.checked,
                })
              }
            />
            Keep newer than
          </label>
          <div className="mt-2 flex items-center gap-2">
            <label htmlFor="run-history-keep-days" className="sr-only">
              Run age days to keep
            </label>
            <input
              id="run-history-keep-days"
              name="run-history-keep-days"
              type="number"
              min={1}
              max={3650}
              inputMode="numeric"
              value={draft.keepDays}
              disabled={controlsDisabled || !draft.keepDaysEnabled}
              onChange={(event) =>
                onChange({
                  ...draft,
                  keepDays: boundedRetentionValue(
                    event.currentTarget.valueAsNumber,
                    draft.keepDays,
                    1,
                    3_650,
                  ),
                })
              }
              className="h-7 min-w-0 flex-1 rounded-md border border-[var(--color-border-soft)] bg-[var(--color-bg)] px-2 text-sm text-[var(--color-text)] outline-none focus:border-[var(--color-accent)]"
            />
            <span className="text-[var(--color-text-muted)]">days</span>
          </div>
        </div>
      </div>

      <div className="text-xs leading-4 text-[var(--color-text-muted)]">
        Deletes only records outside every enabled rule. Keeps workspace evidence,
        queued/running runs, and write confirmations.
      </div>

      {lastResult && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-md bg-[var(--color-bg-raised)] px-2 py-1.5 text-xs leading-4 text-[var(--color-text-muted)] ring-1 ring-[var(--color-border-soft)]"
        >
          {formatRunHistoryPruneResult(lastResult)}
        </div>
      )}

      <div className="flex justify-end gap-2">
        <Button
          size="sm"
          variant="secondary"
          disabled={busy !== null || !valid}
          onClick={onSave}
        >
          {busy === "saving" ? "Saving" : "Save"}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          leadingIcon={<IconRefresh size={12} />}
          disabled={busy !== null}
          onClick={onPruneNow}
        >
          {busy === "pruning" ? "Pruning" : "Prune now"}
        </Button>
      </div>
    </div>
  );
}

function DriftRetentionControls({
  draft,
  saved,
  busy,
  lastResult,
  onChange,
  onSave,
  onPruneNow,
}: {
  draft: DriftRetentionDraft;
  saved: DriftRetentionSettings | null;
  busy: "saving" | "pruning" | null;
  lastResult: DriftHistoryPruneResult | null;
  onChange: (draft: DriftRetentionDraft) => void;
  onSave: () => void;
  onPruneNow: () => void;
}) {
  const controlsDisabled = busy !== null || draft.neverPrune;
  const retentionCopy = draft.neverPrune
    ? "Configuration change history is kept locally until you change this setting. Current object state is never deleted."
    : `Configuration change history is kept locally for ${draft.keepDays.toLocaleString()} days. Current object state is never deleted.`;

  return (
    <div className="w-[430px] max-w-[52vw] space-y-2 text-xs">
      <div className="flex items-center justify-between gap-3">
        <Badge tone={draft.neverPrune ? "warning" : "neutral"}>
          {driftRetentionSummary(saved)}
        </Badge>
        <span className="text-[var(--color-text-muted)]">local snapshots</span>
      </div>

      <label
        htmlFor="drift-never-prune"
        className="flex items-center gap-2 rounded-md bg-[var(--color-bg-raised)] px-2 py-1.5 text-[var(--color-text-soft)] ring-1 ring-[var(--color-border-soft)]"
      >
        <input
          id="drift-never-prune"
          name="drift-never-prune"
          type="checkbox"
          checked={draft.neverPrune}
          disabled={busy !== null}
          onChange={(event) =>
            onChange({ ...draft, neverPrune: event.currentTarget.checked })
          }
        />
        <span>Never prune</span>
      </label>

      <div
        className={`rounded-md bg-[var(--color-bg-raised)] p-2 ring-1 ring-[var(--color-border-soft)] ${
          controlsDisabled ? "opacity-60" : ""
        }`}
      >
        <label
          htmlFor="drift-keep-days"
          className="block text-[var(--color-text-soft)]"
        >
          Retention days
        </label>
        <div className="mt-2 flex items-center gap-2">
          <input
            id="drift-keep-days"
            name="drift-keep-days"
            type="number"
            min={30}
            max={730}
            inputMode="numeric"
            value={draft.keepDays}
            disabled={controlsDisabled}
            onChange={(event) =>
              onChange({
                ...draft,
                keepDays: boundedRetentionValue(
                  event.currentTarget.valueAsNumber,
                  draft.keepDays,
                  30,
                  730,
                ),
              })
            }
            className="h-7 min-w-0 flex-1 rounded-md border border-[var(--color-border-soft)] bg-[var(--color-bg)] px-2 text-sm text-[var(--color-text)] outline-none focus:border-[var(--color-accent)]"
          />
          <span className="text-[var(--color-text-muted)]">days</span>
        </div>
      </div>

      <div className="text-xs leading-4 text-[var(--color-text-muted)]">
        {retentionCopy}
      </div>

      {lastResult && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-md bg-[var(--color-bg-raised)] px-2 py-1.5 text-xs leading-4 text-[var(--color-text-muted)] ring-1 ring-[var(--color-border-soft)]"
        >
          {formatDriftPruneResult(lastResult)}
        </div>
      )}

      <div className="flex justify-end gap-2">
        <Button
          size="sm"
          variant="secondary"
          aria-label="Save change-history retention"
          disabled={busy !== null}
          onClick={onSave}
        >
          {busy === "saving" ? "Saving" : "Save"}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          aria-label="Prune change history now"
          leadingIcon={<IconRefresh size={12} />}
          disabled={busy !== null}
          onClick={onPruneNow}
        >
          {busy === "pruning" ? "Pruning" : "Prune now"}
        </Button>
      </div>
    </div>
  );
}

function AuditLogFailureNotice({
  failure,
}: {
  failure: NonNullable<AuditLogStatus["lastFailure"]>;
}) {
  const failedAt = new Date(failure.failedAt);
  return (
    <div
      role="alert"
      className="border-b border-[var(--color-border-soft)] bg-[var(--color-warning-soft)] px-5 py-3"
    >
      <div className="flex items-start gap-2">
        <IconWarning size={14} className="mt-0.5 shrink-0 text-[var(--color-warning)]" />
        <div>
          <div className="text-sm font-medium text-[var(--color-warning)]">
            The audit log could not record an event
          </div>
          <p className="mt-1 text-sm leading-relaxed text-[var(--color-text-soft)]">
            {Number.isNaN(failedAt.getTime()) ? "" : `${failedAt.toLocaleString()}: `}
            {failure.message} Missed run and configuration events are recorded with the next
            change, and a change that would remove them first is refused. Graph writes are not
            sent while the audit log cannot record them. Check free disk space and permissions of
            the OpenAdminOS data folder. This notice clears once the audit log records the next
            change to settings or runs.
          </p>
        </div>
      </div>
    </div>
  );
}

function AuditLogUnrecordedResultsNotice({
  unrecorded,
}: {
  unrecorded: NonNullable<AuditLogStatus["unrecordedResults"]>;
}) {
  const { count, unreadableFile, inMemoryOnly } = unrecorded;
  return (
    <div
      role="alert"
      className="border-b border-[var(--color-border-soft)] bg-[var(--color-warning-soft)] px-5 py-3"
    >
      <div className="flex items-start gap-2">
        <IconWarning size={14} className="mt-0.5 shrink-0 text-[var(--color-warning)]" />
        <div>
          <div className="text-sm font-medium text-[var(--color-warning)]">
            {count === 0
              ? "Kept audit events cannot be read"
              : count === 1
                ? "1 audit event is not in the audit log yet"
                : `${count.toLocaleString("en-US")} audit events are not in the audit log yet`}
          </div>
          {count > 0 && inMemoryOnly && (
            <p className="mt-1 text-sm font-medium leading-relaxed text-[var(--color-warning)]">
              {count === 1 ? "This event could" : "Some of these events could"} not be saved to
              disk either, so {count === 1 ? "it is" : "they are"} only in memory and lost if
              OpenAdminOS quits before the audit log records {count === 1 ? "it" : "them"}. Keep
              OpenAdminOS open and free disk space in the OpenAdminOS data folder
              {unreadableFile ? `, and move ${unreadableFile} out of it` : ""}. OpenAdminOS saves{" "}
              {count === 1 ? "it" : "them"} to disk with the next audit log entry or when this page
              is opened again.
            </p>
          )}
          {count > 0 && (
            <p className="mt-1 text-sm leading-relaxed text-[var(--color-text-soft)]">
              {count === 1 ? "It is" : "They are"} kept on this device and recorded with the next
              audit log entry. A kept Graph write result means the write was sent and its attempt is
              recorded; a kept hosted-provider consent was given and is waiting to be recorded. Check free disk space
              and permissions of the OpenAdminOS data folder. This notice clears once{" "}
              {count === 1 ? "it is" : "they are"} recorded.
            </p>
          )}
          {unreadableFile && (
            <p className="mt-1 text-sm leading-relaxed text-[var(--color-text-soft)]">
              {unreadableFile} in the app data folder holds audit events kept from an earlier session and
              cannot be read, so they cannot be recorded. Keep a copy of it for review, then remove
              it{inMemoryOnly ? "; do not quit OpenAdminOS while events are only in memory" : " and restart OpenAdminOS"}.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

function AuditLogExportControls({
  format,
  busy,
  notStartedByPerson,
  onNotStartedByPersonChange,
  onFormatChange,
  onExport,
}: {
  format: AuditLogExportFormat;
  busy: boolean;
  notStartedByPerson: boolean;
  onNotStartedByPersonChange: (value: boolean) => void;
  onFormatChange: (format: AuditLogExportFormat) => void;
  onExport: () => void;
}) {
  return (
    <div className="w-[430px] max-w-[52vw] space-y-2 text-xs">
      <div
        role="group"
        aria-label="Audit log export format"
        className="grid grid-cols-2 gap-1 rounded-lg bg-[var(--color-bg)] p-1 ring-1 ring-[var(--color-border-soft)]"
      >
        {(["json", "csv"] satisfies AuditLogExportFormat[]).map((option) => {
          const active = format === option;
          return (
            <button
              key={option}
              type="button"
              aria-pressed={active}
              disabled={busy}
              onClick={() => onFormatChange(option)}
              className={`h-7 rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-focus)] ${
                active
                  ? "bg-[var(--color-accent-soft)] text-[var(--color-accent)]"
                  : "text-[var(--color-text-muted)] hover:bg-[var(--color-surface)] hover:text-[var(--color-text)]"
              } ${busy ? "opacity-60" : ""}`}
            >
              {option}
            </button>
          );
        })}
      </div>
      <label
        htmlFor="audit-log-not-started-by-person"
        className="flex items-start gap-2 rounded-md bg-[var(--color-bg-raised)] px-2 py-1.5 text-[var(--color-text-soft)] ring-1 ring-[var(--color-border-soft)]"
      >
        <input
          id="audit-log-not-started-by-person"
          name="audit-log-not-started-by-person"
          type="checkbox"
          className="mt-0.5"
          checked={notStartedByPerson}
          disabled={busy}
          onChange={(event) => onNotStartedByPersonChange(event.currentTarget.checked)}
        />
        <span>
          Only runs no person started
          <span className="block text-[var(--color-text-muted)]">
            Schedules, Agent Team assignments, write gateway proposals and rollbacks.
          </span>
        </span>
      </label>
      <div className="rounded-md bg-[var(--color-bg-raised)] px-2 py-1.5 text-xs leading-4 text-[var(--color-text-muted)] ring-1 ring-[var(--color-border-soft)]">
        Saved through the local file dialog. Nothing is uploaded. CSV includes the
        per-entry hash; JSON includes the full hash-chain header.
      </div>
      <div className="flex justify-end">
        <Button
          size="sm"
          variant="secondary"
          leadingIcon={<IconHash size={12} />}
          disabled={busy}
          onClick={onExport}
        >
          {busy ? "Exporting" : "Export audit log"}
        </Button>
      </div>
    </div>
  );
}

function AppearanceSection() {
  const appearance = useAppearance();

  return (
    <div className="max-w-[680px]">
      <SettingRow
        id="theme"
        description={appearance.error ?? "Choose System, Light, Dark, or Midnight. This device-only preference is shared with the menu bar companion."}
        control={
          <SegmentedControl
            ariaLabel="Color theme"
            value={appearance.theme}
            onValueChange={(value) => appearance.setAppearance(value as (typeof THEMES)[number]["id"])}
            options={THEMES.map((theme) => ({ id: theme.id, label: theme.label }))}
          />
        }
      />
    </div>
  );
}

function PrivacySwitch({ name, enabled, disabled, locked, onChange }: {
  name: string;
  enabled: boolean;
  disabled: boolean;
  locked?: boolean;
  onChange: (enabled: boolean) => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {locked && <SetByItBadge />}
      <div className="w-fit shrink-0">
        <Switch
          className="gap-3"
          checked={enabled}
          disabled={disabled || locked}
          aria-label={name}
          label={enabled ? "On" : "Off"}
          onCheckedChange={onChange}
        />
      </div>
    </div>
  );
}

export function RedactionSettingsSection() {
  const { state, refresh } = useAppState();
  const settings = state.redaction;
  const organization = activeOrganizationOf(state);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  if (!settings) return null;

  async function save(setting: RedactionSettingChange["setting"], value: boolean) {
    if (!window.openAdminOS) return;
    setSaving(true);
    setError(undefined);
    try {
      await window.openAdminOS.setRedaction({ setting, value, ...(organization ? { organizationId: organization.id } : {}) });
      await refresh({ rethrow: true });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The redaction setting could not be saved. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section id="setting-redaction" tabIndex={-1} aria-labelledby="redaction-heading" className="setting-row mb-5 rounded-[10px] bg-[var(--color-surface)] p-4 ring-1 ring-[var(--color-border)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]">
      <h3 id="redaction-heading" className="font-medium">{SETTINGS_ITEMS.redaction.title}</h3>
      <ul className="mt-2 list-disc space-y-1 pl-4 text-sm text-[var(--color-text-muted)]">
        <li>OpenAdminOS finds sensitive values in known fields, the local cache, and common identifier formats.</li>
        <li>Pseudonyms stay stable within a conversation or run.</li>
        <li>OpenAdminOS restores real values in answers on this device.</li>
        <li>A final check blocks sending if it finds a remaining value from an enabled category.</li>
        <li>A name typed in free text can still be sent if it is missing from the cache and matches no pattern.</li>
      </ul>
      <div className="mt-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-medium">Redact for this organization</p>
            <p className="text-[var(--color-warning)]">Turning this off sends real names, device names and identifiers to the hosted provider.</p>
            {!organization && <p className="text-[var(--color-text-muted)]">Select an organization to change this setting.</p>}
          </div>
          <PrivacySwitch name="Redact for this organization" enabled={settings.enabled} disabled={saving || !organization}
            locked={settings.locks.enabled} onChange={value => void save("enabled", value)} />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-medium">Also replace identifiers for local models</span>
          <PrivacySwitch name="Also replace identifiers for local models" enabled={settings.localModels} disabled={saving}
            locked={settings.locks.localModels} onChange={value => void save("localModels", value)} />
        </div>
        <h4 className="text-sm font-medium">What gets replaced</h4>
        {REDACTION_CATEGORIES.map(category => {
          const example = REDACTION_EXAMPLES[category];
          return (
            <div key={category} className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-border-soft)] pt-3">
              <div className="min-w-0 flex-1 text-sm">
                <p className="font-medium">{example.label}</p>
                <p className="break-all text-[var(--color-text-muted)]">
                  <code>{String(example.before)}</code> → <code>{example.after}</code>
                </p>
                {category === "scripts" && <p className="text-[var(--color-text-muted)]">Script bodies in recognized fields are withheld with a hash and size.</p>}
                {category === "posture" && <p className="text-[var(--color-text-muted)]">Only covered fields are withheld. The model cannot answer posture questions that depend on those fields when this is on.</p>}
              </div>
              <PrivacySwitch name={example.label} enabled={settings.categories[category]} disabled={saving}
                locked={settings.locks.categories.includes(category)} onChange={value => void save(category, value)} />
            </div>
          );
        })}
        <p className="border-t border-[var(--color-border-soft)] pt-3 text-sm text-[var(--color-text-muted)]">Secrets are always removed from hosted model requests.</p>
        {error && <p role="alert" className="text-sm text-[var(--color-warning)]">{error}</p>}
      </div>
    </section>
  );
}

function PrivacySection({
  trust,
  registrySource,
  registryRefreshError,
  lastRegistryRefresh,
  automaticNetworkRequestsEnabled,
  registryInstallCountsEnabled,
  policy,
  onSetAutomaticNetworkRequestsEnabled,
  onSetRegistrySource,
  onSetRegistryInstallCountsEnabled,
}: {
  trust: TrustState;
  registrySource: string;
  registryRefreshError: string | null;
  lastRegistryRefresh: string | null;
  automaticNetworkRequestsEnabled: boolean;
  registryInstallCountsEnabled: boolean;
  policy: ManagedPolicyStatus | undefined;
  onSetAutomaticNetworkRequestsEnabled: (enabled: boolean) => Promise<void>;
  onSetRegistrySource: (
    url: string,
    options?: { confirmExternalSource?: boolean },
  ) => Promise<{ error: string | null; fromCache: boolean; cachedAt: string | null }>;
  onSetRegistryInstallCountsEnabled: (enabled: boolean) => Promise<void>;
}) {
  const platform = window.openAdminOS?.platform ?? "unknown";
  const { settings: updateChannelSettings, loadError: updateChannelError } = useUpdateChannel();
  // The channel only applies where the in-app updater runs. Null until the
  // main process answers, so a nightly install never flashes "Stable".
  const updateChannel = updateChannelSettings
    ? updateChannelSettings.unavailableReason
      ? "stable"
      : updateChannelSettings.channel
    : null;
  const [privacySaving, setPrivacySaving] = useState(false);
  const [privacyError, setPrivacyError] = useState<string | null>(null);
  const [retrievalAutoInstall, setRetrievalAutoInstall] = useState<boolean | null>(null);
  const networkLocked = policy?.locked.includes("automaticNetworkRequests") ?? false;
  const countsLocked = policy?.locked.includes("registryInstallCounts") ?? false;
  const [registryModalOpen, setRegistryModalOpen] = useState(false);
  const [retrievalStatus, setRetrievalStatus] = useState<RetrievalStatus | null>(null);
  const [retrievalLoading, setRetrievalLoading] = useState(true);
  const [retrievalRefreshing, setRetrievalRefreshing] = useState(false);
  const [retrievalInstalling, setRetrievalInstalling] = useState(false);
  const [retrievalError, setRetrievalError] = useState<string | null>(null);
  const isOfficialRegistry = isOfficialRegistrySource(registrySource);
  const loadRetrievalStatus = useCallback(async () => {
    const getStatus = window.openAdminOS?.getRetrievalStatus;
    setRetrievalLoading(true);
    setRetrievalError(null);
    if (!getStatus) {
      setRetrievalStatus({
        available: false,
        reason: "Documentation retrieval is unavailable in this build.",
      });
      setRetrievalLoading(false);
      return;
    }

    try {
      setRetrievalStatus(await getStatus());
    } catch (error) {
      setRetrievalStatus(null);
      setRetrievalError(
        error instanceof Error
          ? error.message
          : "The documentation index status could not be checked.",
      );
    } finally {
      setRetrievalLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRetrievalStatus();
  }, [loadRetrievalStatus]);

  const refreshRetrievalStatus = async () => {
    const refreshIndex = window.openAdminOS?.refreshRetrievalIndex;
    if (!refreshIndex) {
      setRetrievalError("Documentation index refresh is unavailable in this build.");
      return;
    }
    if (retrievalInstalling) return;

    setRetrievalRefreshing(true);
    setRetrievalError(null);
    try {
      setRetrievalStatus(await refreshIndex());
    } catch (error) {
      setRetrievalError(error instanceof Error ? error.message : String(error));
    } finally {
      setRetrievalRefreshing(false);
    }
  };

  const installRetrievalIndex = async (source: "download" | "folder" = "download") => {
    const install = window.openAdminOS?.installRetrievalIndex;
    if (!install || retrievalInstalling || retrievalRefreshing) return;
    setRetrievalInstalling(true);
    setRetrievalError(null);
    try {
      // No argument opens a folder picker in the host. An index copied
      // onto the machine works without any network access, which is the
      // only option some tenants allow.
      // "download" fetches the published release asset; "folder" opens a
      // picker in the host so an air-gapped machine can install a copy.
      setRetrievalStatus(await install(source === "download" ? { source } : {}));
    } catch (caught) {
      setRetrievalError(
        caught instanceof Error ? caught.message : String(caught),
      );
    } finally {
      setRetrievalInstalling(false);
    }
  };

  useEffect(() => {
    const getPreference = window.openAdminOS?.getRetrievalAutoInstall;
    if (!getPreference) return;
    let active = true;
    void getPreference().then((enabled) => {
      if (active) setRetrievalAutoInstall(enabled);
    }).catch(() => {
      if (active) setPrivacyError("Could not read the automatic documentation setting. Reopen Privacy to try again.");
    });
    return () => { active = false; };
  }, []);

  const savePrivacySetting = async (label: string, save: () => Promise<void>) => {
    setPrivacySaving(true);
    setPrivacyError(null);
    try {
      await save();
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      setPrivacyError(`${label} could not be changed. ${reason}`);
    } finally {
      setPrivacySaving(false);
    }
  };

  const changeRetrievalAutoInstall = async (enabled: boolean) => {
    const setPreference = window.openAdminOS?.setRetrievalAutoInstall;
    if (!setPreference) return;
    const status = await setPreference(enabled);
    setRetrievalAutoInstall(enabled);
    setRetrievalStatus(status);
  };

  return (
    <div className="max-w-[720px]">
      <RedactionSettingsSection />
      <div className="overflow-hidden rounded-[10px] bg-[var(--color-surface)] ring-1 ring-[var(--color-border)]">
        <SettingRow
          id="tenant-telemetry"
          description="The app sends no tenant data, prompts, run results, or crash logs to OpenAdminOS as telemetry."
          control={
            <Badge tone="success">
              <StatusDot tone="success" /> Not collected
            </Badge>
          }
        />
        <SettingRow
          id="automatic-network-requests"
          description="Allows automatic app update checks, agent registry refreshes, documentation index and embedding model downloads, llama.cpp downloads for pooled inference, and registry install counts. Schedules, tenant cache refreshes, connector deliveries and model checks you set up still run."
          control={
            <PrivacySwitch
              name="Automatic network requests"
              enabled={automaticNetworkRequestsEnabled}
              disabled={privacySaving}
              locked={networkLocked}
              onChange={(enabled) => void savePrivacySetting(
                "Automatic network requests", () => onSetAutomaticNetworkRequestsEnabled(enabled),
              )}
            />
          }
        />
        <SettingRow
          id="registry-install-counts"
          description={automaticNetworkRequestsEnabled
            ? "Sends the agent slug, app version, and platform when you install a public registry agent. This device sends at most one count per agent each calendar year (UTC)."
            : "Paused while Automatic network requests is off."}
          control={
            <PrivacySwitch
              name="Registry install counts"
              enabled={automaticNetworkRequestsEnabled && registryInstallCountsEnabled}
              disabled={privacySaving || !automaticNetworkRequestsEnabled}
              locked={countsLocked}
              onChange={(enabled) => void savePrivacySetting(
                "Registry install counts", () => onSetRegistryInstallCountsEnabled(enabled),
              )}
            />
          }
        />
        <SettingRow
          id="documentation-auto-install"
          description={automaticNetworkRequestsEnabled
            ? "Downloads the index and embedding model at launch when Ollama is running. You can also install the index below."
            : "Paused while Automatic network requests is off. You can still install the index below."}
          control={
            <PrivacySwitch
              name="Automatically install the documentation index"
              enabled={automaticNetworkRequestsEnabled && retrievalAutoInstall === true}
              disabled={privacySaving || retrievalAutoInstall === null ||
                !automaticNetworkRequestsEnabled || !window.openAdminOS?.setRetrievalAutoInstall ||
                retrievalInstalling}
              onChange={(enabled) => void savePrivacySetting(
                "Automatic documentation installation", () => changeRetrievalAutoInstall(enabled),
              )}
            />
          }
        />
        {privacyError && (
          <div role="alert" className="mx-5 my-3 rounded-lg bg-[var(--color-danger-soft)] px-3 py-2 text-sm text-[var(--color-danger)] ring-1 ring-[var(--color-danger)]/30">
            {privacyError}
          </div>
        )}
        <SettingRow
          id="agent-registry-source"
          description={
            registryRefreshError
              ? `Using cache or bundled agents after the last refresh failed. Source: ${formatRegistrySource(registrySource)}.`
              : lastRegistryRefresh
                ? `Last refreshed ${formatRelative(lastRegistryRefresh)} from ${formatRegistrySource(registrySource)}.`
                : `No registry refresh recorded yet. Source: ${formatRegistrySource(registrySource)}.`
          }
          control={
            <div className="flex items-center gap-2">
              <Badge tone={isOfficialRegistry ? "success" : "warning"}>
                <StatusDot tone={isOfficialRegistry ? "success" : "warning"} />
                {isOfficialRegistry ? "Official" : "Custom"}
              </Badge>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setRegistryModalOpen(true)}
              >
                Change
              </Button>
            </div>
          }
        />
        {registryRefreshError && (
          <div className="rounded-lg bg-[var(--color-warning-soft)] px-3 py-2 text-sm text-[var(--color-warning)] ring-1 ring-[var(--color-warning)]/30">
            {registryRefreshError}
          </div>
        )}
        <div className="border-b border-[var(--color-border-soft)]">
          <section id="setting-documentation-grounding" tabIndex={-1} aria-labelledby="documentation-grounding-title" className="px-5 py-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0 max-w-[520px]">
                <h3
                  id="documentation-grounding-title"
                  className="text-base font-medium text-[var(--color-text)]"
                >
                  Documentation grounding
                </h3>
                <p className="mt-1 text-sm leading-relaxed text-[var(--color-text-muted)]">
                  Retrieval grounds answers in local Microsoft documentation. It runs
                  on this device and never sends the question to a remote service when
                  a local provider is selected.
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                leadingIcon={<IconRefresh size={12} />}
                disabled={
                  retrievalLoading ||
                  retrievalRefreshing ||
                  // An install replies with the status after it: a Refresh beside it could answer with the older one.
                  retrievalInstalling ||
                  !window.openAdminOS?.refreshRetrievalIndex
                }
                onClick={() => void refreshRetrievalStatus()}
              >
                {retrievalRefreshing
                  ? "Checking…"
                  : retrievalStatus?.available
                    ? "Refresh"
                    : "Check for index"}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={
                  retrievalLoading ||
                  retrievalInstalling ||
                  retrievalRefreshing ||
                  !window.openAdminOS?.installRetrievalIndex
                }
                onClick={() => void installRetrievalIndex("download")}
              >
                {retrievalInstalling ? "Installing…" : "Download index"}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={
                  retrievalLoading ||
                  retrievalInstalling ||
                  retrievalRefreshing ||
                  !window.openAdminOS?.installRetrievalIndex
                }
                onClick={() => void installRetrievalIndex("folder")}
              >
                Install from folder…
              </Button>
            </div>

            <div aria-live="polite" aria-busy={retrievalLoading || retrievalRefreshing}>
              {retrievalLoading ? (
                <div
                  role="status"
                  className="mt-4 rounded-lg bg-[var(--color-bg-raised)] px-4 py-3 text-sm text-[var(--color-text-muted)] ring-1 ring-[var(--color-border-soft)]"
                >
                  Checking the local documentation index…
                </div>
              ) : retrievalStatus?.available ? (
                <div className="mt-4">
                  <Badge tone="success">
                    <StatusDot tone="success" /> Available
                  </Badge>
                  {automaticNetworkRequestsEnabled && retrievalAutoInstall && retrievalStatus.updateAvailable ? (
                    <p className="mt-2 text-sm text-[var(--color-text-muted)]">
                      Version {retrievalStatus.updateAvailable} is available and
                      installs automatically in the background.
                    </p>
                  ) : null}
                  <dl className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <RetrievalDetail
                      label="Version"
                      value={retrievalStatus.version ?? "Not recorded"}
                    />
                    <RetrievalDetail
                      label="Built"
                      value={
                        retrievalStatus.builtAt
                          ? formatRetrievalBuildDate(retrievalStatus.builtAt)
                          : "Not recorded"
                      }
                      dateTime={retrievalStatus.builtAt}
                    />
                    <RetrievalDetail
                      label="Chunks"
                      value={
                        retrievalStatus.chunkCount === undefined
                          ? "Not recorded"
                          : retrievalStatus.chunkCount.toLocaleString()
                      }
                    />
                    <RetrievalDetail
                      label="Embedding model"
                      value={retrievalStatus.embeddingModel ?? "Not recorded"}
                      mono
                    />
                  </dl>
                  <p className="mt-3 text-xs leading-relaxed text-[var(--color-text-muted)]">
                    Built from Microsoft's published documentation for Intune,
                    Entra, and Defender, used under{" "}
                    <a
                      href="https://creativecommons.org/licenses/by/4.0/"
                      target="_blank"
                      rel="noreferrer"
                      className="underline decoration-dotted underline-offset-2 hover:text-[var(--color-text-soft)]"
                    >
                      CC BY 4.0
                    </a>
                    . Microsoft does not endorse this project.
                  </p>
                </div>
              ) : (
                <div className="mt-4 rounded-lg bg-[var(--color-bg-raised)] px-4 py-3 ring-1 ring-[var(--color-border-soft)]">
                  <div className="flex items-center gap-2 text-sm font-medium text-[var(--color-text-soft)]">
                    <StatusDot tone="muted" /> Not documentation-grounded yet
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-[var(--color-text-muted)]">
                    {retrievalStatus?.reason ?? "No local documentation index is available yet."}
                  </p>
                </div>
              )}
              {!retrievalLoading && retrievalStatus?.embeddingModelInstalled === false ? (
                <p role={retrievalStatus.embeddingModelError ? "alert" : undefined} className="mt-2 text-sm text-[var(--color-warning)]">
                  {retrievalStatus.embeddingModelError
                    ?? (retrievalStatus.ollamaReachable === false
                      ? "Ollama not reachable. Start Ollama on this device, then refresh the documentation index status."
                      : automaticNetworkRequestsEnabled && retrievalAutoInstall
                        ? "The embedding model is not installed yet. OpenAdminOS downloads it through Ollama at launch."
                        : "The embedding model is not installed. Run ollama pull nomic-embed-text to install it.")}
                </p>
              ) : null}
            </div>
            {retrievalError && (
              <div
                role="alert"
                className="mt-3 rounded-lg bg-[var(--color-danger-soft)] px-3 py-2 text-sm text-[var(--color-danger)] ring-1 ring-[var(--color-danger)]/30"
              >
                {retrievalError}
              </div>
            )}
          </section>
        </div>
        <SettingRow
          id="crash-reporting"
          description="No crash reports are sent. Errors stay local."
          control={
            <Badge tone="success">
              <StatusDot tone="success" /> Not collected
            </Badge>
          }
        />
        <SettingRow
          id="tenant-data-residency"
          description={trust.detail}
          control={
            <Badge tone={trust.isLocal ? "success" : "warning"}>
              <IconHardDrive size={10} /> {trust.label}
            </Badge>
          }
        />
        <SettingRow
          id="graph-writes"
          description="Write-mode agents always call Microsoft Graph for real when a tenant is connected. There is no global toggle: every write run pauses for a typed-phrase confirmation against the live diff, which is the only place to authorize a change."
          control={
            <Badge tone="warning">
              <StatusDot tone="warning" /> Confirmed per run
            </Badge>
          }
        />
        <SettingRow
          id="update-channel"
          description={
            platform === "linux"
              ? "Stable-only. Linux updates are installed through the signed apt repository or by downloading the next package; the app does not replace unsigned Linux executables automatically."
              : updateChannelError
                ? updateChannelLoadErrorText(updateChannelError)
                : `${updateChannel === "nightly" ? "Nightly prereleases, plus any newer stable release." : updateChannel === "stable" ? "Stable releases only." : "Reading the update channel."} ${platform === "windows" ? "Microsoft Store builds update through the Store. Other signed builds check" : "Signed builds check"} on launch and every four hours, download the update in the background, then ask before restarting. If you choose Later it is applied the next time you quit. Change the channel under About.`
          }
          control={
            updateChannel === null ? (
              <Badge tone="neutral">{updateChannelError ? "Unknown" : "Reading"}</Badge>
            ) : updateChannel === "nightly" ? (
              <Badge tone="warning">
                <StatusDot tone="warning" /> Nightly
              </Badge>
            ) : (
              <Badge tone="success">
                <StatusDot tone="success" /> Stable
              </Badge>
            )
          }
        />
      </div>

      <RegistrySourceModal
        open={registryModalOpen}
        currentSource={registrySource}
        onClose={() => setRegistryModalOpen(false)}
        onSave={onSetRegistrySource}
      />
    </div>
  );
}

function RetrievalDetail({
  label,
  value,
  dateTime,
  mono = false,
}: {
  label: string;
  value: string;
  dateTime?: string;
  mono?: boolean;
}) {
  return (
    <div className="rounded-lg bg-[var(--color-bg-raised)] px-3 py-2 ring-1 ring-[var(--color-border-soft)]">
      <dt className="text-xs font-medium text-[var(--color-text-muted)]">
        {label}
      </dt>
      <dd
        className={`mt-1 break-words text-xs text-[var(--color-text-soft)] ${mono ? "font-mono" : ""}`}
      >
        {dateTime ? <time dateTime={dateTime}>{value}</time> : value}
      </dd>
    </div>
  );
}

function RegistrySourceModal({
  open,
  currentSource,
  onClose,
  onSave,
}: {
  open: boolean;
  currentSource: string;
  onClose: () => void;
  onSave: (
    url: string,
    options?: { confirmExternalSource?: boolean },
  ) => Promise<{ error: string | null; fromCache: boolean; cachedAt: string | null }>;
}) {
  const [draft, setDraft] = useState(currentSource);
  const [confirmed, setConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setDraft(currentSource);
    setConfirmed(false);
    setError(null);
    setNotice(null);
  }, [open]);

  const trimmedDraft = draft.trim();
  const customSource = trimmedDraft.length > 0 && !isOfficialRegistrySource(trimmedDraft);
  const changed =
    normalizeRegistrySourceForComparison(trimmedDraft) !==
    normalizeRegistrySourceForComparison(currentSource);
  const canSave = trimmedDraft.length > 0 && changed && (!customSource || confirmed) && !saving;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!canSave) return;

    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const result = await onSave(trimmedDraft, {
        confirmExternalSource: customSource,
      });
      if (result.error) {
        setNotice(
          `Source saved, but the refresh did not complete: ${result.error}`,
        );
      } else if (result.fromCache) {
        setNotice("Source saved. OpenAdminOS is using the cached registry index.");
      } else {
        onClose();
      }
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : String(caughtError));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} size="md">
      <ModalHeader
        title="Agent registry source"
        subtitle="Choose where OpenAdminOS reads agent metadata and updates."
        onClose={onClose}
        badge={
          <Badge tone={customSource ? "warning" : "success"}>
            <StatusDot tone={customSource ? "warning" : "success"} />
            {customSource ? "Custom source" : "Official source"}
          </Badge>
        }
      />
      <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-5 p-6">
        <div>
          <label
            htmlFor="registry-source"
            className="text-xs font-medium text-[var(--color-text-muted)]"
          >
            Registry URL
          </label>
          <input
            id="registry-source"
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
              setConfirmed(false);
              setError(null);
              setNotice(null);
            }}
            spellCheck={false}
            className="mt-2 w-full rounded-lg border border-[var(--color-border-soft)] bg-[var(--color-bg-raised)] px-3 py-2 font-mono text-sm text-[var(--color-text)] outline-none transition-colors focus:border-[var(--color-accent)]"
            placeholder={OFFICIAL_REGISTRY_SOURCE}
          />
          <p className="mt-2 text-sm leading-relaxed text-[var(--color-text-muted)]">
            Point to the agent directory. The host app fetches `index.json` from this
            location after validation.
          </p>
        </div>

        <div className="rounded-lg bg-[var(--color-bg-raised)] p-3 ring-1 ring-[var(--color-border-soft)]">
          <div className="flex items-start gap-2">
            <IconShield size={14} className="mt-0.5 text-[var(--color-text-muted)]" />
            <div>
              <div className="text-sm font-medium text-[var(--color-text)]">
                What changes when this changes
              </div>
              <p className="mt-1 text-sm leading-relaxed text-[var(--color-text-muted)]">
                Tenant data does not go to the registry. The source controls which
                agent manifests, versions, Graph scopes, and update metadata the app
                shows to the admin.
              </p>
            </div>
          </div>
        </div>

        {customSource && (
          <div className="rounded-lg bg-[var(--color-warning-soft)] p-3 ring-1 ring-[var(--color-warning)]/30">
            <div className="flex items-start gap-2">
              <IconWarning size={14} className="mt-0.5 shrink-0 text-[var(--color-warning)]" />
              <div>
                <div className="text-sm font-medium text-[var(--color-warning)]">
                  Review this source before using it
                </div>
                <p className="mt-1 text-sm leading-relaxed text-[var(--color-text-soft)]">
                  Custom registries can advertise agents with different Graph scopes,
                  write actions, connector egress, and update requirements. Install
                  and update flows still run their normal trust review.
                </p>
              </div>
            </div>
            <label className="mt-3 flex cursor-pointer items-start gap-2 text-sm leading-relaxed text-[var(--color-text-soft)]">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(event) => setConfirmed(event.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-[var(--color-border-strong)] bg-[var(--color-bg-raised)] accent-[var(--color-accent)]"
              />
              <span>
                I trust this registry source and understand it changes the agent
                catalog OpenAdminOS will read from.
              </span>
            </label>
          </div>
        )}

        <div className="rounded-lg bg-[var(--color-surface)] p-3 text-sm leading-relaxed text-[var(--color-text-muted)] ring-1 ring-[var(--color-border-soft)]">
          Host validation requires HTTPS, rejects credentials, query strings,
          fragments, and `index.json` paths, and only allows private or localhost
          sources when the explicit dev registry override is enabled.
        </div>

        {error && (
          <div className="rounded-lg bg-[var(--color-danger-soft)] px-3 py-2 text-sm text-[var(--color-danger)] ring-1 ring-[var(--color-danger)]/30">
            {userFacingErrorReason(error) ??
              "Registry settings could not be updated. Review the source, then try again."}
          </div>
        )}
        {notice && (
          <div className="rounded-lg bg-[var(--color-warning-soft)] px-3 py-2 text-sm text-[var(--color-warning)] ring-1 ring-[var(--color-warning)]/30">
            {notice}
          </div>
        )}

        <div className="flex items-center justify-between gap-3 border-t border-[var(--color-border-soft)] pt-4">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setDraft(OFFICIAL_REGISTRY_SOURCE);
              setConfirmed(false);
              setError(null);
              setNotice(null);
            }}
          >
            <IconExternal size={13} />
            Use official
          </Button>
          <div className="flex items-center gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={!canSave}>
              <IconRefresh size={13} />
              {saving ? "Saving..." : "Save source"}
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  );
}

function updateChannelLoadErrorText(cause: string | null): string {
  const reason = cause ? userFacingErrorReason(cause) : undefined;
  return `The update channel could not be read.${reason ? ` ${reason}` : ""} Reopen Settings to try again.`;
}

// Privacy and About both show the channel; a change saved in About is
// announced so every mounted section follows it without a remount.
const UPDATE_CHANNEL_CHANGED_EVENT = "openadminos:update-channel-changed";

function announceUpdateChannel(settings: UpdateChannelSettings): void {
  window.dispatchEvent(new CustomEvent<UpdateChannelSettings>(UPDATE_CHANNEL_CHANGED_EVENT, { detail: settings }));
}

function useUpdateChannel() {
  const [settings, setSettings] = useState<UpdateChannelSettings | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    const onChanged = (event: Event) => {
      setSettings((event as CustomEvent<UpdateChannelSettings>).detail);
      setLoadError(null);
    };
    window.addEventListener(UPDATE_CHANNEL_CHANGED_EVENT, onChanged);
    window.openAdminOS
      ?.getUpdateChannel()
      .then((next) => {
        if (!cancelled) setSettings((current) => current ?? next);
      })
      .catch((error: unknown) => {
        if (!cancelled) setLoadError(error instanceof Error ? error.message : String(error));
      });
    return () => {
      cancelled = true;
      window.removeEventListener(UPDATE_CHANNEL_CHANGED_EVENT, onChanged);
    };
  }, []);
  return { settings, loadError };
}

function updateStatusText(state: UpdateState, channel: UpdateChannelSettings["channel"]): string {
  switch (state.status) {
    case "checking":
      return "Checking for updates";
    case "not-available":
      return `Up to date on the ${channel} channel.`;
    case "available":
    case "downloading":
      return `Downloading ${state.version ?? "the update"} in the background.`;
    case "ready":
      return `${state.version ?? "The update"} is ready. Restart to install, or it installs on the next quit.`;
    case "error":
      return state.message ?? "The update check failed. Check the network connection, then try again.";
    default:
      return "Checks on launch and every four hours.";
  }
}

function AppUpdateRows() {
  const { state: { automaticNetworkRequestsEnabled } } = useAppState();
  const { settings, loadError } = useUpdateChannel();
  const sharedUpdates = useUpdateStateOptional();
  const [fallbackState, setFallbackState] = useState<UpdateState>({ status: "idle" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (sharedUpdates) return;
    const api = window.openAdminOS;
    if (!api) return;
    let cancelled = false;
    void api.getUpdateState().then((next) => {
      if (!cancelled) setFallbackState(next);
    }).catch(() => undefined);
    const unsubscribe = api.onUpdateStateChanged(setFallbackState);
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [sharedUpdates]);

  const state = sharedUpdates?.state ?? fallbackState;
  const retryUpdate = async () => {
    if (sharedUpdates) return sharedUpdates.retry();
    const next = await window.openAdminOS?.checkForUpdatesNow();
    if (next) setFallbackState(next);
  };
  const restartUpdate = async () => {
    if (sharedUpdates) return sharedUpdates.restart();
    await window.openAdminOS?.applyUpdateNow();
  };

  const unavailable = settings?.unavailableReason;
  // The channel only applies where the in-app updater runs.
  const nightly = !unavailable && settings?.channel === "nightly";
  const busy = state.status === "checking" || state.status === "downloading";

  const setNightly = async (next: boolean) => {
    const api = window.openAdminOS;
    if (!api) return;
    setSaving(true);
    setError(null);
    try {
      announceUpdateChannel(await api.setUpdateChannel(next ? "nightly" : "stable"));
    } catch (cause) {
      const reason = userFacingErrorReason(cause instanceof Error ? cause.message : String(cause));
      setError(`The update channel was not changed.${reason ? ` ${reason}` : ""} Try again.`);
    } finally {
      setSaving(false);
    }
  };

  const checkNow = async () => {
    setError(null);
    try {
      await retryUpdate();
    } catch (cause) {
      const reason = userFacingErrorReason(cause instanceof Error ? cause.message : String(cause));
      setError(`The update check did not start.${reason ? ` ${reason}` : ""} Try again.`);
    }
  };

  return (
    <div className="border-t border-[var(--color-border-soft)]">
      <SettingRow
        id="nightly-builds"
        description={
          unavailable
            ? UPDATE_UNAVAILABLE_DETAIL[unavailable]
            : !automaticNetworkRequestsEnabled
              ? "Manual update checks use the selected channel. Switching discards an update waiting to install."
              : "Nightly builds are built from every merge to main and signed like stable releases, but they are less tested. A newer stable release is still offered. Turning this off moves you back to the current stable release, even if it is older than the installed nightly. Switching discards an update waiting to install."
        }
        control={
          <Switch
            className="w-auto gap-3"
            aria-label="Get nightly builds"
            checked={nightly}
            disabled={!settings || Boolean(unavailable) || saving}
            onCheckedChange={(next) => void setNightly(next)}
            label={saving ? "Saving..." : unavailable ? "Not available" : nightly ? "Nightly" : "Stable"}
          />
        }
      />
      <SettingRow
        id="app-updates"
        description={
          unavailable
            ? "This install does not use the in-app updater."
            : !automaticNetworkRequestsEnabled && state.status === "idle"
              ? "Automatic checks are paused in Settings > Privacy. You can still check here."
              : settings
                ? updateStatusText(state, settings.channel)
                : undefined
        }
        control={
          state.status === "ready" && !unavailable ? (
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                restartUpdate().catch((cause: unknown) => {
                  const reason = userFacingErrorReason(cause instanceof Error ? cause.message : String(cause));
                  setError(`The update did not start installing.${reason ? ` ${reason}` : ""} Quit OpenAdminOS to install it, or try again.`);
                });
              }}
            >
              Restart to install
            </Button>
          ) : (
            <Button
              variant="secondary"
              size="sm"
              disabled={!settings || Boolean(unavailable) || busy}
              onClick={() => void checkNow()}
            >
              <IconRefresh size={13} />
              {state.status === "checking" ? "Checking" : state.status === "error" ? "Retry" : "Check for updates"}
            </Button>
          )
        }
      />
      {(error ?? loadError) && (
        <div
          role="alert"
          className="mx-5 mb-4 rounded-lg bg-[var(--color-danger-soft)] px-3 py-2 text-sm text-[var(--color-danger)] ring-1 ring-[var(--color-danger)]/30"
        >
          {error ?? updateChannelLoadErrorText(loadError)}
        </div>
      )}
    </div>
  );
}

function AboutSection() {
  const { openSetup } = useSetupFlow();
  const { state } = useAppState();
  const openReportIssue = useReportIssue();
  const [diagnostics, setDiagnostics] = useState<ReleaseDiagnostics | null>(null);
  const activeTenant = state.activeTenantId
    ? state.tenants.find((tenant) => tenant.id === state.activeTenantId)
    : undefined;
  const activeProvider = state.providers.find(
    (provider) => provider.id === state.activeProviderId,
  );
  const codexProvider = state.providers.find((provider) => provider.id === "openai");
  const ollamaProvider = state.providers.find((provider) => provider.id === "ollama");
  const activeModel = resolveProviderDefaultModel(
    activeProvider,
    state.activeModelByProviderId,
  ).model;
  const codexModel = resolveProviderDefaultModel(
    codexProvider,
    state.activeModelByProviderId,
  ).model;
  const ollamaModel = resolveProviderDefaultModel(
    ollamaProvider,
    state.activeModelByProviderId,
  ).model;

  useEffect(() => {
    window.openAdminOS
      ?.getReleaseDiagnostics()
      .then(setDiagnostics)
      .catch(() => setDiagnostics(null));
  }, []);

  return (
    <div className="max-w-[680px]">
      <SettingRow
        label="Version"
        description="OpenAdminOS desktop"
        control={
          <div className="flex items-center gap-2">
            <IconLogo size={22} className="text-[var(--color-text)]" />
            <span className="font-mono text-sm text-[var(--color-text-soft)]">{__APP_VERSION__}</span>
            {isNightlyVersion(__APP_VERSION__) ? <Badge tone="warning"><StatusDot tone="warning" />Nightly</Badge> : null}
          </div>
        }
      />
      <AppUpdateRows />
      <SettingRow
        label="Source code and license"
        description="OpenAdminOS is open source under the MIT license."
        control={<Button variant="ghost" size="sm" onClick={() => { void window.openAdminOS?.openExternal("https://github.com/OpenAdminOS/OpenAdminOS"); }}>View source</Button>}
      />
      <SettingRow
        label="Trademarks"
        description={TRADEMARK_NOTICE}
        control={null}
      />
      <SettingRow
        label="Project"
        description="Tenant setup, release notes, and support."
        stacked
        control={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" onClick={openSetup}>Connect tenant</Button>
            <Button variant="ghost" size="sm" onClick={() => { void window.openAdminOS?.openExternal("https://github.com/OpenAdminOS/OpenAdminOS/blob/main/CHANGELOG.md"); }}>What's new</Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => openReportIssue({ source: "settings-about", title: "OpenAdminOS issue", description: "I found an issue while using OpenAdminOS. Details are below." })}
            >
              Report a problem
            </Button>
          </div>
        }
      />

      <details className="border-t border-[var(--color-border-soft)] py-4">
        <summary className="cursor-pointer text-base font-medium text-[var(--color-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]">
          Readiness diagnostics
        </summary>
        <p className="mt-2 text-sm text-[var(--color-text-muted)]">
          Local release and support checks. They leave this device only when included in a confirmed public issue.
        </p>
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
          <ReadinessRow
            label="Build"
            value={diagnostics?.packaged ? "Packaged app" : "Dev run"}
            tone={diagnostics?.packaged ? "success" : "warning"}
            detail={
              diagnostics?.signed
                ? "Signed/notarized build expected."
                : "Running through Electron dev tooling."
            }
          />
          <ReadinessRow
            label="Notifications"
            value={
              diagnostics?.notificationSupported
                ? diagnostics.notificationPermission === "granted"
                  ? "Available"
                  : `Permission ${diagnostics.notificationPermission}`
                : "Unavailable"
            }
            tone={diagnostics?.notificationSupported ? "success" : "danger"}
            detail="Scheduled runs use native OS notifications when allowed."
          />
          <ReadinessRow
            label="OS scheduler"
            value={
              diagnostics?.scheduler.enabled
                ? "Registered"
                : diagnostics?.scheduler.requiresTenant
                  ? "Tenant required"
                  : "Manual only"
            }
            tone={diagnostics?.scheduler.enabled ? "success" : "warning"}
            detail={diagnostics?.scheduler.detail ?? "Scheduler state unavailable."}
          />
          <ReadinessRow
            label="Menu bar"
            value={companionLaunchLabel(diagnostics?.companion)}
            tone={companionLaunchTone(diagnostics?.companion)}
            detail={diagnostics?.companion.detail ?? "Menu bar companion diagnostics unavailable."}
          />
          <ReadinessRow
            label="Agent sandbox"
            value={formatSandboxValue(diagnostics?.sandbox)}
            tone={sandboxTone(diagnostics?.sandbox)}
            detail={formatSandboxDetail(diagnostics?.sandbox)}
          />
          <ReadinessRow
            label="Active tenant"
            value={activeTenant?.displayName ?? "None"}
            tone={activeTenant ? "success" : "danger"}
            detail={activeTenant?.username ?? "Connect a tenant before running agents."}
          />
          <ReadinessRow
            label="Active LLM"
            value={
              activeProvider
                ? `${activeProvider.name}${activeModel ? ` · ${activeModel}` : ""}`
                : state.activeProviderId
            }
            tone={activeProvider?.status === "connected" ? "success" : "warning"}
            detail={state.trust.label}
          />
          <ReadinessRow
            label="OpenAI Codex"
            value={codexProvider?.status === "connected" ? "Detected" : "Not connected"}
            tone={codexProvider?.status === "connected" ? "success" : "warning"}
            detail={codexModel ?? codexProvider?.detail ?? "Codex CLI not detected."}
          />
          <ReadinessRow
            label="Ollama"
            value={ollamaProvider?.status === "connected" ? "Detected" : "Not connected"}
            tone={ollamaProvider?.status === "connected" ? "success" : "warning"}
            detail={ollamaModel ?? ollamaProvider?.detail ?? "Ollama is not running."}
          />
          <ReadinessRow
            label="Registry"
            value={state.registryRefreshError ? "Using cache" : "Ready"}
            tone={state.registryRefreshError ? "warning" : "success"}
            detail={
              state.lastRegistryRefresh
                ? `Last refreshed ${formatRelative(state.lastRegistryRefresh)} from ${formatRegistrySource(state.registrySource)}.`
                : `No registry refresh recorded yet. Source: ${formatRegistrySource(state.registrySource)}.`
            }
          />
          <ReadinessRow
            label="Registry install counts"
            value={!state.registryInstallCountsEnabled ? "Disabled" : state.automaticNetworkRequestsEnabled ? "Enabled" : "Paused"}
            tone={state.registryInstallCountsEnabled && state.automaticNetworkRequestsEnabled ? "success" : "warning"}
            detail="Sends the agent slug, app version, and platform for aggregate public registry stats."
          />
        </div>
      </details>
    </div>
  );
}

function ReadinessRow({
  label,
  value,
  detail,
  tone,
}: {
  label: string;
  value: string;
  detail: string;
  tone: "success" | "warning" | "danger";
}) {
  return (
    <div className="border-t border-[var(--color-border-soft)] py-3 first:border-t-0">
      <div className="flex items-center justify-between gap-3">
        <div className="text-sm font-medium text-[var(--color-text-muted)]">
          {label}
        </div>
        <Badge tone={tone}>{value}</Badge>
      </div>
      <div className="mt-1 text-sm leading-5 text-[var(--color-text-muted)]">
        {detail}
      </div>
    </div>
  );
}

function companionLaunchLabel(
  companion: CompanionLaunchSettings | null | undefined,
): string {
  if (!companion) return "Unknown";
  if (!companion.supported) return "macOS only";
  if (companion.status === "requires-approval") return "Approval needed";
  return companion.enabled ? "Launch at login" : "Manual";
}

function companionLaunchTone(
  companion: CompanionLaunchSettings | null | undefined,
): "success" | "warning" | "danger" {
  if (!companion?.supported) return "warning";
  if (companion.status === "requires-approval") return "warning";
  return companion.enabled ? "success" : "warning";
}

function formatSandboxValue(
  sandbox: ReleaseDiagnostics["sandbox"] | undefined,
): string {
  if (!sandbox) return "Unknown";
  if (sandbox.status === "disabled") return "Disabled";
  if (sandbox.status === "available") {
    return sandbox.containment ? `MXC ${sandbox.containment}` : "MXC available";
  }
  if (sandbox.status === "unavailable") return "Unavailable";
  return "Probe error";
}

function sandboxTone(
  sandbox: ReleaseDiagnostics["sandbox"] | undefined,
): "success" | "warning" | "danger" {
  if (!sandbox) return "warning";
  if (sandbox.status === "available") return "success";
  if (sandbox.status === "error") return "danger";
  return "warning";
}

function formatSandboxDetail(
  sandbox: ReleaseDiagnostics["sandbox"] | undefined,
): string {
  if (!sandbox) return "Sandbox diagnostics unavailable.";
  const parts = [sandbox.detail];
  if (sandbox.status === "disabled") {
    parts.push("YAML agents still use the manifest interpreter.");
  }
  if (sandbox.remediation) parts.push(sandbox.remediation);
  if (sandbox.warning) parts.push(sandbox.warning);
  return parts.join(" ");
}

function SectionTitle({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div>
      <h2 className="text-lg font-semibold text-[var(--color-text)]">
        {title}
      </h2>
      <p className="mt-1 max-w-[640px] text-base leading-relaxed text-[var(--color-text-soft)]">
        {subtitle}
      </p>
    </div>
  );
}

export function Stat({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="rounded-lg bg-[var(--color-surface)] p-4 ring-1 ring-[var(--color-border-soft)]">
      <div className="text-xs font-medium text-[var(--color-text-muted)]">
        {label}
      </div>
      <div
        className={`mt-1 text-base text-[var(--color-text)] ${mono ? "font-mono" : ""}`}
      >
        {value}
      </div>
    </div>
  );
}

function runHistoryRetentionDraftFromSettings(
  settings: RunHistoryRetentionSettings | null,
): RunHistoryRetentionDraft {
  return {
    neverPrune: settings?.neverPrune ?? false,
    keepLastRunsEnabled: settings?.keepLastRuns !== undefined,
    keepLastRuns:
      settings?.keepLastRuns ?? DEFAULT_RUN_HISTORY_RETENTION_KEEP_LAST_RUNS,
    keepDaysEnabled: settings?.keepDays !== undefined,
    keepDays: settings?.keepDays ?? DEFAULT_RUN_HISTORY_RETENTION_KEEP_DAYS,
  };
}

function driftRetentionDraftFromSettings(
  settings: DriftRetentionSettings | null,
): DriftRetentionDraft {
  return {
    neverPrune: settings?.neverPrune ?? false,
    keepDays: settings?.keepDays ?? DEFAULT_DRIFT_RETENTION_DAYS,
  };
}

function boundedRetentionValue(
  value: number,
  fallback: number,
  min: number,
  max: number,
): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

function runHistoryRetentionSummary(
  settings: RunHistoryRetentionSettings | null,
): string {
  if (!settings) return "Loading";
  if (settings.neverPrune) return "Never prune";
  const rules: string[] = [];
  if (settings.keepLastRuns !== undefined) {
    rules.push(`${settings.keepLastRuns.toLocaleString()} runs`);
  }
  if (settings.keepDays !== undefined) {
    rules.push(`${settings.keepDays.toLocaleString()} days`);
  }
  return rules.length > 0 ? rules.join(" / ") : "No rule";
}

function driftRetentionSummary(settings: DriftRetentionSettings | null): string {
  if (!settings) return "Loading";
  if (settings.neverPrune) return "Never prune";
  return `${(settings.keepDays ?? DEFAULT_DRIFT_RETENTION_DAYS).toLocaleString()} days`;
}

function formatRunHistoryPruneResult(result: RunHistoryPruneResult): string {
  const protectedParts: string[] = [];
  if (result.protectedWorkspaceCount > 0) {
    protectedParts.push(
      `${result.protectedWorkspaceCount.toLocaleString()} workspace-linked`,
    );
  }
  if (result.protectedActiveCount > 0) {
    protectedParts.push(`${result.protectedActiveCount.toLocaleString()} active`);
  }
  if (result.protectedAwaitingConfirmationCount > 0) {
    protectedParts.push(
      `${result.protectedAwaitingConfirmationCount.toLocaleString()} awaiting confirmation`,
    );
  }
  const protectedText =
    protectedParts.length > 0 ? ` Kept ${protectedParts.join(", ")}.` : "";
  return `${result.reason} ${formatDateTime(result.prunedAt)}. ${result.afterCount.toLocaleString()} run records remain.${protectedText}`
    .replace(/\s+/g, " ")
    .trim();
}

function formatDriftPruneResult(result: DriftHistoryPruneResult): string {
  const removed = result.snapshotsDeleted + result.versionsDeleted;
  return `${result.reason} ${formatDateTime(result.prunedAt)}. ${removed.toLocaleString()} local history rows removed.`
    .replace(/\s+/g, " ")
    .trim();
}

function formatRelative(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(ms)) return "-";
  if (ms < 60_000) return "just now";
  if (ms < 60 * 60 * 1000) return `${Math.floor(ms / 60_000)}m ago`;
  if (ms < 24 * 60 * 60 * 1000) return `${Math.floor(ms / (60 * 60_000))}h ago`;
  return new Date(iso).toLocaleDateString();
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"] as const;
  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  const maximumFractionDigits = unitIndex === 0 ? 0 : 1;
  return `${value.toLocaleString(undefined, { maximumFractionDigits })} ${units[unitIndex]}`;
}

function formatFuture(iso: string): string {
  const ms = new Date(iso).getTime() - Date.now();
  if (Number.isNaN(ms)) return "-";
  if (ms <= 0) return "due";
  if (ms < 60_000) return `${Math.ceil(ms / 1000)}s`;
  if (ms < 60 * 60 * 1000) return `${Math.ceil(ms / 60_000)}m`;
  if (ms < 24 * 60 * 60 * 1000) return `${Math.ceil(ms / (60 * 60_000))}h`;
  return new Date(iso).toLocaleDateString();
}

function formatRetrievalBuildDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(date);
}

function formatDateTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}
