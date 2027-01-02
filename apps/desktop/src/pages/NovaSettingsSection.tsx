import { DEFAULT_NOVA_ELEMENT_PICKER_KEY, DEFAULT_NOVA_KEY, NOVA_KEY_FORMAT, novaKeyLabel, novaKeyProblem, parseNovaKey, recordNovaKey } from "../shared/nova-keyboard";
import { LocalSpeechSetup } from "../voice/LocalSpeechSetup";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Link } from "react-router";

import { SetByItBadge } from "../components/ManagedPolicy";
import { Button as UiButton, Switch } from "../components/ui";
import type {
  ConnectorSummary,
  NovaCapabilityName,
  NovaFollowUp,
  NovaInstructionRevision,
  NovaNote,
  NovaProfilePatch,
  NovaProfileView,
  NovaRecordsRequest,
  NovaRecordsView,
  NovaShortcut,
  NovaVoiceMode,
} from "../shared/openAdminOS";
import { useAppState } from "../state";
import { NOVA_SEND_CONNECTOR_IDS } from "../shared/nova-session";
import { SettingRow } from "./SettingRow";
const INSTRUCTIONS_MAX = 4000;

export function showCallAssistSetting(available: boolean | undefined, profile: NovaProfileView["effective"] | undefined) {
  return available === true && profile?.allowedVoiceModes.includes("local") === true;
}

/** How much of the profile each model receives, and what is shortened first when it does not fit. */
export const NOVA_PROFILE_LIMITS_TEXT =
  "Nova gives most models all of the instructions, the organization instructions and recent notes. A small on-device model, such as Apple Intelligence, gets a shortened version: the oldest notes are left out first, then the organization instructions and these instructions are cut at the end. Nova says so when a conversation starts.";
const ADDENDUM_MAX = 1000;
const NAME_MAX = 40;
const SHORTCUT_NAME_MAX = 40;
const SHORTCUT_PROMPT_MAX = 600;
const NOTE_MAX = 300;

/** What a follow-up state means, as the main process records it. */
const FOLLOW_UP_STATE_TEXT: Record<NovaFollowUp["status"], string> = {
  pending: "Pending",
  running: "Running now",
  completed: "Answered in Chat",
  cancelled: "Cancelled",
  "skipped-organization": "Not run: the organization it was set in was not active or not connected at that time.",
  "skipped-provider": "Not run: the agent provider or model changed after it was set.",
  missed: "Not run within an hour of its time: OpenAdminOS was not running, or earlier follow-ups ran first.",
  failed: "Started, but Chat did not return an answer.",
};

/** The stored reason names why a provider skip happened (policy, endpoint); the generic text is the fallback. */
function followUpStateText(followUp: NovaFollowUp): string {
  if (followUp.status === "skipped-provider" && followUp.reason) return `Not run: ${followUp.reason}`;
  return FOLLOW_UP_STATE_TEXT[followUp.status];
}

function utc(value: string): string {
  return `${value.slice(0, 16).replace("T", " ")} UTC`;
}

const CAPABILITIES: { id: NovaCapabilityName; label: string; description: string }[] = [
  { id: "webSearch", label: "Web search", description: "Hosted voice may search the public web. Searches go to OpenAI." },
  { id: "screenQuestions", label: "Screen questions", description: "Nova can read an area you select and show the extracted text for review." },
  { id: "navigation", label: "Open pages", description: "Nova may open app pages when you ask." },
  { id: "startAgents", label: "Start agents", description: "Nova may prepare agent runs. Each run still needs your click, and write plans their review." },
];

const VOICE_MODE_LABELS: Record<NovaVoiceMode, string> = {
  openai: "OpenAI · GPT-Live-1",
  local: "Local (on this device)",
};

const inputClass =
  "w-full rounded-lg border border-[var(--color-border-soft)] bg-[var(--color-bg-raised)] px-3 py-2 text-sm text-[var(--color-text)] outline-none transition-colors focus:border-[var(--color-accent)] disabled:opacity-60";

function hostError(caught: unknown): string {
  const raw = caught instanceof Error ? caught.message : String(caught);
  return raw.replace(/^Error invoking remote method ['"][^'"]+['"]: (?:\w*Error: )?/, "").trim() || "Nova settings could not be saved. Try again.";
}

function versionLabel(revision: NovaInstructionRevision): string {
  const when = revision.at.slice(0, 16).replace("T", " ");
  const how = revision.via === "nova-proposal" ? "confirmed on a Nova card" : revision.via === "revert" ? "restored" : revision.via === "migration" ? "moved from this device" : "saved in Settings";
  return `${when} UTC · ${how}`;
}

function Counter({ value, max }: { value: string; max: number }) {
  const over = value.length > max;
  return (
    <span className={`text-xs tabular-nums ${over ? "text-[var(--color-danger)]" : "text-[var(--color-text-muted)]"}`}>
      {value.length} of {max}
    </span>
  );
}

/**
 * Settings, Nova: the profile Nova uses in every conversation on this
 * device. Values the IT policy sets are shown read-only; the main process
 * refuses them too.
 */
export function NovaSettingsSection() {
  const { state, refresh } = useAppState();
  const api = window.openAdminOS;
  const [keyError, setKeyError] = useState("");
  const onMac = api?.platform === "macos";
  const [pickerKeyError, setPickerKeyError] = useState("");
  const [recordingKey, setRecordingKey] = useState<"globalShortcut" | "elementPickerShortcut">();
  const updatePickerKeyError = useCallback(() => {
    if (!onMac) return;
    void api?.novaWindow?.("element-picker-shortcut-error").then(value => setPickerKeyError(value ?? "")).catch(error => setPickerKeyError(hostError(error)));
  }, [api, onMac]);
  useEffect(updatePickerKeyError, [updatePickerKeyError, state.activeProviderId, state.activeModelByProviderId,
    state.novaProfile?.capabilities.screenQuestions, state.novaElementPickerRegisteredShortcut, state.managedPolicy]);
  const updateKeyError = useCallback(() => {
    void api?.novaWindow?.("shortcut-error").then(value => setKeyError(value ?? "")).catch(error => setKeyError(hostError(error)));
  }, [api]);
  useEffect(updateKeyError, [updateKeyError]);
  const [view, setView] = useState<NovaProfileView>();
  const [connectors, setConnectors] = useState<ConnectorSummary[]>();
  const [connectorsError, setConnectorsError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const [instructions, setInstructions] = useState("");
  const [addendum, setAddendum] = useState("");
  const [shortcutDraft, setShortcutDraft] = useState<{ id?: string; name: string; prompt: string }>();
  const [records, setRecords] = useState<NovaRecordsView>();
  const [noteDraft, setNoteDraft] = useState<{ id: string; text: string }>();
  // What was loaded is bound to the organization it was loaded for: after a
  // switch, the previous organization's instructions, notes and drafts are
  // neither shown nor saved under the new one.
  const [loadedFor, setLoadedFor] = useState<{ organizationId: string | undefined }>();
  const [profileLoadError, setProfileLoadError] = useState<string | null>(null);
  const [recordsLoadError, setRecordsLoadError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const activeOrganizationId = state.activeOrganizationId;
  const activeOrganization = useRef(activeOrganizationId);
  activeOrganization.current = activeOrganizationId;
  const organization = state.organizations?.find((entry) => entry.id === activeOrganizationId);
  const organizationReady = loadedFor !== undefined && loadedFor.organizationId === activeOrganizationId;

  // The values last taken from the main process. A text field whose draft
  // still equals it has no unsaved change and follows the new value; an
  // edited one keeps the draft, unless the save was for that field.
  const adopted = useRef({ name: "", instructions: "", addendum: "" });
  const adopt = useCallback((next: NovaProfileView, organizationId: string | undefined, saved: readonly ("name" | "instructions" | "addendum")[] = []) => {
    // A reply stamped for another organization than the one it was asked for is not shown.
    if ((next.effective.organizationId ?? undefined) !== organizationId) return false;
    const previous = adopted.current;
    const follow = (field: "name" | "instructions" | "addendum", value: string) => (current: string) =>
      saved.includes(field) || current === previous[field] ? value : current;
    setName(follow("name", next.effective.greetingName));
    setInstructions(follow("instructions", next.effective.instructions));
    setAddendum(follow("addendum", next.effective.addendum));
    adopted.current = { name: next.effective.greetingName, instructions: next.effective.instructions, addendum: next.effective.addendum };
    setView(next);
    setLoadedFor({ organizationId });
    return true;
  }, []);

  useEffect(() => {
    let cancelled = false;
    const organizationId = activeOrganizationId;
    const current = () => !cancelled && activeOrganization.current === organizationId;
    setLoadedFor(undefined);
    setRecords(undefined);
    setNoteDraft(undefined);
    setAddendum("");
    adopted.current = { ...adopted.current, addendum: "" };
    setProfileLoadError(null);
    setRecordsLoadError(null);
    setConnectorsError(null);
    setError(null);
    setNotice(null);
    if (!api?.novaProfile) return;
    void api
      .novaProfile({ action: "get" })
      .then((next) => {
        if (current() && !adopt(next, organizationId)) setProfileLoadError("The settings returned were for another organization.");
      })
      .catch((caught) => { if (current()) setProfileLoadError(hostError(caught)); });
    void api
      .novaRecords?.({ action: "list" })
      .then((next) => {
        if (!current()) return;
        // A reply for another organization is not shown, and the page does not wait on it either.
        if ((next.organizationId ?? undefined) === organizationId) setRecords(next);
        else setRecordsLoadError("The notes and follow-ups returned were for another organization.");
      })
      .catch((caught) => { if (current()) setRecordsLoadError(hostError(caught)); });
    void api
      .listConnectors?.()
      .then((list) => { if (!cancelled) setConnectors(list); })
      .catch((caught) => { if (!cancelled) { setConnectors(undefined); setConnectorsError(hostError(caught)); } });
    return () => { cancelled = true; };
  }, [api, adopt, activeOrganizationId, reload]);

  // Notes and follow-ups change outside this page too: a follow-up answers,
  // a note is proposed or confirmed in Nova. Unsaved drafts stay.
  useEffect(() => {
    if (!api?.onAppStateChanged) return;
    return api.onAppStateChanged((info) => {
      const organizationId = activeOrganization.current;
      if (info.reason === "nova-records-changed") {
        void api.novaRecords?.({ action: "list" })
          .then((next) => { if (activeOrganization.current === organizationId && (next.organizationId ?? undefined) === organizationId) { setRecords(next); setRecordsLoadError(null); } })
          .catch((caught) => { if (activeOrganization.current === organizationId) setRecordsLoadError(hostError(caught)); });
      } else if (info.reason === "nova-profile-changed") {
        void api.novaProfile?.({ action: "get" })
          .then((next) => { if (activeOrganization.current === organizationId) adopt(next, organizationId); })
          .catch(() => { /* The page keeps what it shows; the next save reports a failure. */ });
      }
    });
  }, [api, adopt]);

  const run = async (request: Parameters<NonNullable<typeof api>["novaProfile"]>[0], done: string, saved: readonly ("name" | "instructions" | "addendum")[] = []) => {
    if (!api?.novaProfile) return;
    const organizationId = activeOrganization.current;
    // Nothing is saved over settings that did not load for the active organization.
    if (loadedFor?.organizationId !== organizationId) {
      setError(`Nova settings for ${organization?.name ?? "this organization"} are not loaded. Try again before saving.`);
      return false;
    }
    const stillHere = () => activeOrganization.current === organizationId;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const next = await api.novaProfile(request);
      // A reply for an organization that is no longer active is not shown; the new one loads itself.
      if (stillHere()) {
        adopt(next, organizationId, saved);
        setNotice(done);
      }
      await refresh();
      return true;
    } catch (caught) {
      if (stillHere()) setError(hostError(caught));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const savedFields = (patch: NovaProfilePatch): ("name" | "instructions" | "addendum")[] => [
    ...(patch.greetingName !== undefined ? ["name" as const] : []),
    ...(patch.instructions !== undefined ? ["instructions" as const] : []),
    ...(patch.addendum !== undefined ? ["addendum" as const] : []),
  ];
  const save = (patch: NovaProfilePatch, done = "Saved.") => run({ action: "save", patch }, done, savedFields(patch));
  const record = async (request: NovaRecordsRequest, done: string) => {
    if (!api?.novaRecords) return false;
    const organizationId = activeOrganization.current;
    const stillHere = () => activeOrganization.current === organizationId;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const next = await api.novaRecords(request);
      if (stillHere() && (next.organizationId ?? undefined) === organizationId) setRecords(next);
      if (stillHere()) setNotice(done);
      await refresh();
      return true;
    } catch (caught) {
      if (stillHere()) setError(hostError(caught));
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (!view) {
    return (
      <div className="max-w-[1040px] text-sm text-[var(--color-text-muted)]" role={profileLoadError ? "alert" : "status"}>
        {profileLoadError ? `Nova settings could not be loaded: ${profileLoadError}` : "Loading Nova settings."}
        {profileLoadError ? (
          <UiButton className="ml-2" size="sm" variant="ghost" onClick={() => setReload((count) => count + 1)}>Try again</UiButton>
        ) : null}
      </div>
    );
  }
  const retry = <UiButton size="sm" variant="ghost" onClick={() => setReload((count) => count + 1)}>Try again</UiButton>;
  /** The state of a panel for the active organization while its data is not loaded. */
  const notLoaded = (what: string, failure: string | null) =>
    failure ? (
      <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-[var(--color-danger)]">
        <span>{what} for {organization?.name ?? "this organization"} could not be loaded: {failure}</span>
        {retry}
      </div>
    ) : (
      <span role="status" className="text-sm text-[var(--color-text-muted)]">Loading {what.toLowerCase()} for {organization?.name ?? "this organization"}.</span>
    );
  const recordsUnavailable = state.novaRecordsUnavailable;
  const { effective } = view;
  const locked = effective.locked;
  const userRevisions = view.revisions.filter((revision) => revision.scope === "user");
  const addendumRevisions = organizationReady ? view.revisions.filter((revision) => revision.scope === "organization") : [];
  const sendConnectors = NOVA_SEND_CONNECTOR_IDS.map((id) => connectors?.find((connector) => connector.descriptor.id === id)).filter((connector): connector is ConnectorSummary => Boolean(connector));
  // As the main process checks a send: a connector it has no state for is refused there too.
  const connectorAllowed = (id: string) => effective.connectorSendStates?.[id]?.allowed ?? false;
  const connectorLocked = (id: string) => effective.connectorSendStates?.[id]?.locked ?? true;
  // While the settings of the active organization are not loaded, nothing can be changed.
  const blocked = busy || !organizationReady;
  function recordKey(event: KeyboardEvent, setting: typeof recordingKey, report: (message: string) => void, refreshError: () => void) {
    if (!setting || recordingKey !== setting || (event.key === "Tab" && !event.ctrlKey && !event.metaKey && !event.altKey)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat) return;
    if (event.key === "Escape") { setRecordingKey(undefined); return; }
    if (["Control", "Shift", "Alt", "Meta"].includes(event.key)) return;
    const recorded = recordNovaKey(event);
    const problem = novaKeyProblem(recorded);
    const key = parseNovaKey(recorded);
    if (problem || !key) { report(problem ?? NOVA_KEY_FORMAT); return; }
    setRecordingKey(undefined);
    void save({ [setting]: key }).then(refreshError);
  }

  const pickerShortcut = effective.elementPickerShortcut ?? null;


  return (
    <div className="max-w-[1040px]">
      <p className="mb-3 text-sm leading-5 text-[var(--color-text-muted)]">
        Nova uses these settings in every conversation on this device. Instructions shape how it answers. They cannot approve
        actions, choose destinations or skip a confirmation.
        {effective.voiceMode === "openai" ? " In hosted voice, the instructions and the organization's confirmed notes go to OpenAI with the conversation." : ""}
      </p>
      <div className="overflow-hidden rounded-[10px] bg-[var(--color-surface)] ring-1 ring-[var(--color-border)]">
        <SettingRow
          stacked
          id="nova-system-shortcut"
          control={
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span>{novaKeyLabel(effective.globalShortcut)}</span>
                <UiButton type="button" variant="secondary" disabled={blocked} onBlur={() => setRecordingKey(undefined)}
                  onClick={() => setRecordingKey("globalShortcut")} onKeyDown={event => recordKey(event, "globalShortcut", setKeyError, updateKeyError)}>
                  {recordingKey === "globalShortcut" ? "Press a key combination" : "Record shortcut"}
                </UiButton>
                <UiButton variant="secondary" disabled={blocked} onClick={() => void save({ globalShortcut: DEFAULT_NOVA_KEY }).then(updateKeyError)}>Reset to default</UiButton>
                <UiButton variant="secondary" disabled={blocked} onClick={() => void save({ globalShortcut: null }).then(updateKeyError)}>Turn off</UiButton>
              </div>
              {keyError && <p role="alert" className="text-[var(--color-danger)]">{keyError}</p>}
              {state.novaRegisteredShortcut && state.novaRegisteredShortcut !== (effective.globalShortcut ?? DEFAULT_NOVA_KEY) &&
                <p>Still active: {novaKeyLabel(state.novaRegisteredShortcut)}</p>}
            </div>
          }
        />
        {onMac && <SettingRow
          stacked
          id="nova-element-picker-shortcut"
          control={
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span>{novaKeyLabel(pickerShortcut)}</span>
                {!pickerShortcut && effective.globalShortcut !== DEFAULT_NOVA_ELEMENT_PICKER_KEY &&
                  <UiButton type="button" variant="secondary" disabled={blocked}
                    onClick={() => void save({ elementPickerShortcut: DEFAULT_NOVA_ELEMENT_PICKER_KEY }).then(updatePickerKeyError)}>Turn on picker</UiButton>}
                <UiButton type="button" variant="secondary" disabled={blocked} onBlur={() => setRecordingKey(undefined)}
                  onClick={() => setRecordingKey("elementPickerShortcut")}
                  onKeyDown={event => recordKey(event, "elementPickerShortcut", setPickerKeyError, updatePickerKeyError)}>
                  {recordingKey === "elementPickerShortcut" ? "Press a key combination" : "Record picker shortcut"}
                </UiButton>
                {pickerShortcut && <UiButton variant="secondary" disabled={blocked}
                  onClick={() => void save({ elementPickerShortcut: null }).then(updatePickerKeyError)}>Turn off picker</UiButton>}
              </div>
              {pickerKeyError && <p role="status" className="text-[var(--color-danger)]">{pickerKeyError}</p>}
              {state.novaElementPickerRegisteredShortcut && state.novaElementPickerRegisteredShortcut !== pickerShortcut &&
                <p>Still active: {novaKeyLabel(state.novaElementPickerRegisteredShortcut)}</p>}
              {!!state.managedPolicy?.values.macosMcp?.blockedApps?.length &&
                <p>Your IT policy blocks element picking in selected apps. Choose a window in an allowed app.</p>}
            </div>
          }
        />}
        <SettingRow
          id="nova-voice"
          stacked
          control={
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1 text-sm text-[var(--color-text-soft)]">
                <span className="flex items-center gap-2">Voice provider {locked.voiceMode ? <SetByItBadge /> : null}</span>
                {effective.allowedVoiceModes.length === 0 ? (
                  <span className="text-sm text-[var(--color-text)]">Nova voice is turned off by your IT department.</span>
                ) : (
                  <select
                    aria-label="Nova voice provider"
                    className={inputClass}
                    value={effective.voiceMode}
                    disabled={blocked || locked.voiceMode}
                    onChange={(event) => void save({ voiceMode: event.target.value as NovaVoiceMode })}
                  >
                    {effective.allowedVoiceModes.map((mode) => (
                      <option key={mode} value={mode}>{VOICE_MODE_LABELS[mode]}</option>
                    ))}
                  </select>
                )}
              </label>
              <label className="grid gap-1 text-sm text-[var(--color-text-soft)]">
                Greeting name
                <input
                  aria-label="Nova greeting name"
                  className={inputClass}
                  value={name}
                  maxLength={NAME_MAX}
                  disabled={blocked}
                  onChange={(event) => setName(event.target.value)}
                  onBlur={() => { if (name.trim() !== effective.greetingName) void save({ greetingName: name }); }}
                />
              </label>
            </div>
          }
        />
        {effective.allowedVoiceModes.includes("local") && !blocked &&
          <LocalSpeechSetup showModel automaticNetworkRequests={state.automaticNetworkRequestsEnabled} />}
        {showCallAssistSetting(state.novaCallAssistAvailable, effective) && <SettingRow
          id="nova-call-assist"
          control={<Switch label="Show in bubble" aria-label="Call assist" checked={effective.callAssist === true} disabled={blocked}
            onCheckedChange={checked => void save({ callAssist: checked })} />}
        />}
        <SettingRow
          id="nova-instructions"
          stacked
          description={
            effective.instructionsSource === "policy"
              ? locked.instructions
                ? "Your IT department set these instructions. They apply in every conversation."
                : "Your IT department suggests these instructions. Write your own to replace them."
              : "Tell Nova how to answer in every conversation, for example which language to use or what to name first."
          }
          control={
            <div className="grid gap-2">
              {locked.instructions ? <SetByItBadge className="justify-self-start" /> : null}
              <textarea
                aria-label="Nova standing instructions"
                className={`${inputClass} min-h-[120px] resize-y leading-5`}
                value={instructions}
                readOnly={locked.instructions}
                disabled={blocked && !locked.instructions}
                onChange={(event) => setInstructions(event.target.value)}
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Counter value={instructions} max={INSTRUCTIONS_MAX} />
                {!locked.instructions ? (
                  <div className="flex gap-2">
                    <UiButton
                      size="sm"
                      variant="ghost"
                      disabled={blocked || instructions === effective.instructions}
                      onClick={() => setInstructions(effective.instructions)}
                    >
                      Discard changes
                    </UiButton>
                    <UiButton
                      size="sm"
                      disabled={blocked || instructions === effective.instructions || instructions.length > INSTRUCTIONS_MAX}
                      onClick={() => void save({ instructions }, "Instructions saved. Nova uses them from the next conversation.")}
                    >
                      Save instructions
                    </UiButton>
                  </div>
                ) : null}
              </div>
              <p className="text-xs leading-5 text-[var(--color-text-muted)]">{NOVA_PROFILE_LIMITS_TEXT}</p>
            </div>
          }
        />
        <SettingRow
          id="nova-organization-addendum"
          stacked
          description={
            locked.instructions
              ? "Your IT department set Nova's instructions, so instructions for one organization are not used."
              : organization
                ? `Applies only while ${organization.name} is the active organization.`
                : "Select an organization to add instructions that apply to it only."
          }
          control={
            organization && !organizationReady ? (
              notLoaded("Nova instructions", profileLoadError)
            ) : organization ? (
              <div className="grid gap-2">
                {locked.instructions ? <SetByItBadge className="justify-self-start" /> : null}
                <textarea
                  aria-label={`Nova instructions for ${organization.name}`}
                  className={`${inputClass} min-h-[72px] resize-y leading-5`}
                  value={addendum}
                  readOnly={locked.instructions}
                  disabled={blocked && !locked.instructions}
                  onChange={(event) => setAddendum(event.target.value)}
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Counter value={addendum} max={ADDENDUM_MAX} />
                  {locked.instructions ? null : <UiButton
                    size="sm"
                    disabled={blocked || addendum === effective.addendum || addendum.length > ADDENDUM_MAX}
                    onClick={() => void save({ addendum: { organizationId: organization.id, text: addendum } }, `Saved for ${organization.name}.`)}
                  >
                    Save for {organization.name}
                  </UiButton>}
                </div>
              </div>
            ) : (
              <span className="text-sm text-[var(--color-text-muted)]">No organization is active.</span>
            )
          }
        />
        <SettingRow
          id="nova-abilities"
          stacked
          description="Turned-off abilities are refused when Nova prepares an action and again when you confirm it."
          control={
            <div className="grid gap-1">
              {CAPABILITIES.map((capability) => (
                <div key={capability.id} className="flex items-center justify-between gap-3">
                  <Switch
                    className="flex-1"
                    checked={effective.capabilities[capability.id]}
                    disabled={blocked || locked.capabilities[capability.id]}
                    onCheckedChange={(checked) => void save({ capabilities: { [capability.id]: checked } })}
                    label={capability.label}
                    description={capability.description}
                  />
                  {locked.capabilities[capability.id] ? <SetByItBadge /> : null}
                </div>
              ))}
              {connectorsError ? (
                <div role="alert" className="flex flex-wrap items-center gap-2 py-2 text-sm text-[var(--color-danger)]">
                  <span>The messaging connectors could not be read, so sends per connector are not shown: {connectorsError}</span>
                  {retry}
                </div>
              ) : connectors === undefined ? (
                <p role="status" className="py-2 text-sm text-[var(--color-text-muted)]">Loading messaging connectors.</p>
              ) : sendConnectors.length === 0 ? (
                <p className="py-2 text-sm text-[var(--color-text-muted)]">No messaging connectors are set up. Sends per connector appear here once one is.</p>
              ) : (
                sendConnectors.map((connector) => (
                  <div key={connector.descriptor.id} className="flex items-center justify-between gap-3">
                    <Switch
                      className="flex-1"
                      checked={connectorAllowed(connector.descriptor.id)}
                      disabled={blocked || connectorLocked(connector.descriptor.id)}
                      onCheckedChange={(checked) => void save({ connectorSends: { [connector.descriptor.id]: checked } })}
                      label={`Send through ${connector.descriptor.name}`}
                      description={connector.status === "connected" ? "Each message still needs your click on its preview." : "Not set up yet. Open Connections to finish setup."}
                    />
                    {connectorLocked(connector.descriptor.id) ? <SetByItBadge /> : null}
                  </div>
                ))
              )}
            </div>
          }
        />
        <SettingRow
          id="nova-instruction-versions"
          stacked
          control={
            userRevisions.length + addendumRevisions.length === 0 ? (
              <span className="text-sm text-[var(--color-text-muted)]">No saved versions yet.</span>
            ) : (
              <ul className="grid gap-2" aria-label="Instruction versions">
                {[...userRevisions, ...addendumRevisions].map((revision) => {
                  const current = revision.scope === "user" ? effective.instructions : effective.addendum;
                  return (
                    <li key={revision.id} className="rounded-lg bg-[var(--color-bg-raised)] px-3 py-2 ring-1 ring-[var(--color-border-soft)]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs text-[var(--color-text-muted)]">
                          {revision.scope === "user" ? "Standing instructions" : `Instructions for ${organization?.name ?? "this organization"}`} · {versionLabel(revision)}
                        </span>
                        <UiButton
                          size="sm"
                          variant="ghost"
                          disabled={blocked || revision.text === current || locked.instructions}
                          onClick={() => void run({ action: "revert", revisionId: revision.id }, "Version restored.", [revision.scope === "user" ? "instructions" : "addendum"])}
                        >
                          {revision.text === current ? "Current" : "Restore"}
                        </UiButton>
                      </div>
                      <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-sm text-[var(--color-text)]">{revision.text || "Empty"}</p>
                    </li>
                  );
                })}
              </ul>
            )
          }
        />
        <SettingRow
          id="nova-shortcuts"
          stacked
          description="Say “run” and the name, or pick it from the command palette. A shortcut can only ask a read-only question."
          control={
            <ShortcutList
              shortcuts={effective.shortcuts}
              draft={shortcutDraft}
              busy={blocked}
              onDraft={setShortcutDraft}
              onSave={async (draft) => {
                if (await save({ saveShortcut: draft }, draft.id ? "Shortcut saved." : "Shortcut added.")) setShortcutDraft(undefined);
              }}
              onDelete={(shortcut) => void save({ deleteShortcut: shortcut.id }, `Deleted ${shortcut.name}.`)}
            />
          }
        />
        <SettingRow
          id="nova-notes"
          stacked
          description={
            organization
              ? `Facts Nova keeps for ${organization.name}. A note Nova proposes waits here for review and reaches no conversation until you confirm it; unconfirmed notes are removed after 30 days. Disconnecting the organization deletes its notes.`
              : "Select an organization to see the notes Nova keeps for it."
          }
          control={
            <div className="grid gap-2">
              <div className="flex items-center justify-between gap-3">
                <Switch
                  className="flex-1"
                  checked={effective.memoryEnabled}
                  disabled={blocked || locked.memory}
                  onCheckedChange={(checked) => void save({ memoryPaused: !checked }, checked ? "Notes resumed." : "Notes paused. Nova reads and keeps none until you resume them.")}
                  label="Use notes"
                  description={locked.memory ? "Your IT department turned Nova notes off. Existing notes are kept and not used." : "While paused, Nova reads no notes and keeps no new ones."}
                />
                {locked.memory ? <SetByItBadge /> : null}
              </div>
              {organization && recordsUnavailable ? (
                <span role="alert" className="text-sm text-[var(--color-danger)]">{recordsUnavailable}</span>
              ) : organization && !records ? (
                notLoaded("Notes", recordsLoadError)
              ) : organization ? (
                <NoteList
                  notes={records?.notes ?? []}
                  draft={noteDraft}
                  busy={blocked}
                  onDraft={setNoteDraft}
                  onConfirm={(note) => void record({ action: "note-confirm", id: note.id }, "Note confirmed.")}
                  onSave={async (draft) => {
                    if (await record({ action: "note-edit", id: draft.id, text: draft.text }, "Note saved.")) setNoteDraft(undefined);
                  }}
                  onForget={(note) => void record({ action: "note-forget", id: note.id }, "Note forgotten.")}
                />
              ) : null}
            </div>
          }
        />
        <SettingRow
          id="nova-follow-ups"
          stacked
          description={
            organization
              ? `Say “check compliance again in an hour” to Nova. Each runs once, read-only, in ${organization.name} with the provider and model set at the time, and its answer appears in Chat.`
              : "Select an organization to see its follow-ups."
          }
          control={
            organization && recordsUnavailable ? (
              <span role="alert" className="text-sm text-[var(--color-danger)]">{recordsUnavailable}</span>
            ) : organization && !records ? (
              notLoaded("Follow-ups", recordsLoadError)
            ) : organization ? (
              <FollowUpList
                followUps={records?.followUps ?? []}
                busy={blocked}
                onCancel={(followUp) => void record({ action: "follow-up-cancel", id: followUp.id }, "Follow-up cancelled.")}
              />
            ) : (
              <span className="text-sm text-[var(--color-text-muted)]">No organization is active.</span>
            )
          }
        />
      </div>
      {error ? (
        <div role="alert" className="mt-3 rounded-lg bg-[var(--color-danger-soft)] px-3 py-2 text-sm text-[var(--color-danger)] ring-1 ring-[var(--color-danger)]/30">
          {error}
        </div>
      ) : notice ? (
        <p role="status" className="mt-3 text-sm text-[var(--color-text-muted)]">{notice}</p>
      ) : null}
    </div>
  );
}

function ShortcutList({
  shortcuts,
  draft,
  busy,
  onDraft,
  onSave,
  onDelete,
}: {
  shortcuts: NovaShortcut[];
  draft?: { id?: string; name: string; prompt: string };
  busy: boolean;
  onDraft: (draft?: { id?: string; name: string; prompt: string }) => void;
  onSave: (draft: { id?: string; name: string; prompt: string }) => Promise<void>;
  onDelete: (shortcut: NovaShortcut) => void;
}) {
  return (
    <div className="grid gap-2">
      {shortcuts.length === 0 && !draft ? <span className="text-sm text-[var(--color-text-muted)]">No shortcuts yet.</span> : null}
      {shortcuts.length > 0 ? (
        <ul className="grid gap-2" aria-label="Nova shortcuts">
          {shortcuts.map((shortcut) => (
            <li key={shortcut.id} className="flex flex-wrap items-start justify-between gap-2 rounded-lg bg-[var(--color-bg-raised)] px-3 py-2 ring-1 ring-[var(--color-border-soft)]">
              <div className="min-w-0">
                <div className="text-sm font-medium text-[var(--color-text)]">{shortcut.name}</div>
                <div className="text-sm text-[var(--color-text-muted)]">{shortcut.prompt}</div>
              </div>
              <div className="flex gap-1">
                <UiButton size="sm" variant="ghost" disabled={busy} onClick={() => onDraft({ id: shortcut.id, name: shortcut.name, prompt: shortcut.prompt })}>Edit</UiButton>
                <UiButton size="sm" variant="ghost" disabled={busy} onClick={() => onDelete(shortcut)}>Delete</UiButton>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      {draft ? (
        <form
          className="grid gap-2 rounded-lg px-3 py-3 ring-1 ring-[var(--color-border-soft)]"
          aria-label={draft.id ? "Edit shortcut" : "New shortcut"}
          onSubmit={(event) => { event.preventDefault(); void onSave(draft); }}
        >
          <label className="grid gap-1 text-sm text-[var(--color-text-soft)]">
            Name
            <input className={inputClass} value={draft.name} maxLength={SHORTCUT_NAME_MAX} onChange={(event) => onDraft({ ...draft, name: event.target.value })} placeholder="Morning check" />
          </label>
          <label className="grid gap-1 text-sm text-[var(--color-text-soft)]">
            Question
            <textarea className={`${inputClass} min-h-[64px] resize-y`} value={draft.prompt} maxLength={SHORTCUT_PROMPT_MAX} onChange={(event) => onDraft({ ...draft, prompt: event.target.value })} placeholder="How many devices are noncompliant, and which policies fail most?" />
          </label>
          <div className="flex justify-end gap-2">
            <UiButton type="button" size="sm" variant="ghost" disabled={busy} onClick={() => onDraft(undefined)}>Cancel</UiButton>
            <UiButton type="submit" size="sm" disabled={busy || !draft.name.trim() || !draft.prompt.trim()}>{draft.id ? "Save shortcut" : "Add shortcut"}</UiButton>
          </div>
        </form>
      ) : (
        <UiButton className="justify-self-start" size="sm" variant="secondary" disabled={busy || shortcuts.length >= 20} onClick={() => onDraft({ name: "", prompt: "" })}>
          Add shortcut
        </UiButton>
      )}
    </div>
  );
}

function NoteList({
  notes,
  draft,
  busy,
  onDraft,
  onConfirm,
  onSave,
  onForget,
}: {
  notes: NovaNote[];
  draft?: { id: string; text: string };
  busy: boolean;
  onDraft: (draft?: { id: string; text: string }) => void;
  onConfirm: (note: NovaNote) => void;
  onSave: (draft: { id: string; text: string }) => Promise<void>;
  onForget: (note: NovaNote) => void;
}) {
  if (notes.length === 0) return <span className="text-sm text-[var(--color-text-muted)]">No notes yet. Say “remember that …” to Nova.</span>;
  return (
    <ul className="grid gap-2" aria-label="Nova notes">
      {notes.map((note) => (
        <li key={note.id} className="rounded-lg bg-[var(--color-bg-raised)] px-3 py-2 ring-1 ring-[var(--color-border-soft)]">
          {draft?.id === note.id ? (
            <form className="grid gap-2" aria-label="Edit note" onSubmit={(event) => { event.preventDefault(); void onSave(draft); }}>
              <textarea
                aria-label="Note"
                className={`${inputClass} min-h-[56px] resize-y`}
                value={draft.text}
                maxLength={NOTE_MAX}
                onChange={(event) => onDraft({ ...draft, text: event.target.value })}
              />
              <div className="flex items-center justify-between gap-2">
                <Counter value={draft.text} max={NOTE_MAX} />
                <div className="flex gap-1">
                  <UiButton type="button" size="sm" variant="ghost" disabled={busy} onClick={() => onDraft(undefined)}>Cancel</UiButton>
                  <UiButton type="submit" size="sm" disabled={busy || !draft.text.trim() || draft.text.length > NOTE_MAX}>Save note</UiButton>
                </div>
              </div>
            </form>
          ) : (
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="whitespace-pre-wrap text-sm text-[var(--color-text)]">{note.text}</p>
                <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                  {note.reviewState === "proposed"
                    ? `Waiting for review · ${note.source === "user-said" ? "you asked for it" : "worded by Nova"} · ${utc(note.createdAt)}${note.expiresAt ? ` · removed ${utc(note.expiresAt)} unless confirmed` : ""}`
                    : `${note.reviewState === "edited" ? "Edited" : "Confirmed"} ${utc(note.reviewedAt ?? note.createdAt)} · ${note.source === "user-said" ? "you asked for it" : "worded by Nova"}`}
                </p>
              </div>
              <div className="flex gap-1">
                {note.reviewState === "proposed" ? <UiButton size="sm" disabled={busy} onClick={() => onConfirm(note)}>Confirm</UiButton> : null}
                <UiButton size="sm" variant="ghost" disabled={busy} onClick={() => onDraft({ id: note.id, text: note.text })}>Edit</UiButton>
                <UiButton size="sm" variant="ghost" disabled={busy} onClick={() => onForget(note)}>Forget</UiButton>
              </div>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

function FollowUpList({ followUps, busy, onCancel }: { followUps: NovaFollowUp[]; busy: boolean; onCancel: (followUp: NovaFollowUp) => void }) {
  if (followUps.length === 0) return <span className="text-sm text-[var(--color-text-muted)]">No follow-ups.</span>;
  return (
    <ul className="grid gap-2" aria-label="Nova follow-ups">
      {followUps.map((followUp) => (
        <li key={followUp.id} className="flex flex-wrap items-start justify-between gap-2 rounded-lg bg-[var(--color-bg-raised)] px-3 py-2 ring-1 ring-[var(--color-border-soft)]">
          <div className="min-w-0">
            <p className="text-sm text-[var(--color-text)]">{followUp.question}</p>
            <p className="mt-1 text-xs text-[var(--color-text-muted)]">
              {followUp.status === "pending" ? `Due ${utc(followUp.dueAt)}` : `${followUpStateText(followUp)}${followUp.finishedAt ? ` · ${utc(followUp.finishedAt)}` : ""}`}
              {" · "}{followUp.providerId}{followUp.model ? ` · ${followUp.model}` : ""}
            </p>
            {followUp.status === "failed" && followUp.reason ? <p className="mt-1 text-xs text-[var(--color-danger)]">{followUp.reason}</p> : null}
          </div>
          <div className="flex gap-1">
            {followUp.conversationId ? (
              <Link className="text-sm text-[var(--color-accent)] underline-offset-2 hover:underline" to={`/chat/${followUp.conversationId}`}>Open in Chat</Link>
            ) : null}
            {followUp.status === "pending" ? <UiButton size="sm" variant="ghost" disabled={busy} onClick={() => onCancel(followUp)}>Cancel</UiButton> : null}
          </div>
        </li>
      ))}
    </ul>
  );
}
