import { useEffect, useState } from "react";
import type { NovaRequest, NovaSpeechDownload, NovaSpeechStatus } from "@openadminos/agent-sdk";
import { Link } from "react-router";
import { Button } from "../components/Button";

export function LocalSpeechSetup({ showModel = false, automaticNetworkRequests = true, onChange, openSettings }: {
  showModel?: boolean;
  automaticNetworkRequests?: boolean;
  openSettings?: () => void;
  onChange?: (status: NovaSpeechStatus) => void;
}) {
  const [status, setStatus] = useState<NovaSpeechStatus>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const api = window.openAdminOS;
  useEffect(() => {
    if (!api?.nova) return;
    let disposed = false;
    const refresh = () => void api.nova({ action: "speech-status" }).then(result => {
      if (!disposed && result?.speech) {
        setStatus(result.speech);
        onChange?.(result.speech);
      }
    }).catch(() => { if (!disposed) setError("Local voice status could not be checked. Reopen Nova to retry."); });
    refresh();
    const timer = setInterval(refresh, 600);
    return () => { disposed = true; clearInterval(timer); };
  }, [api, onChange]);
  async function act(input: NovaRequest) {
    if (!api) return;
    setError("");
    if (input.action !== "speech-cancel") setBusy(true);
    try {
      const result = await api.nova(input);
      if (result.speech) {
        setStatus(result.speech);
        onChange?.(result.speech);
      }
    } catch (caught) {
      setError(String(caught).replace(/^Error invoking remote method ['"][^'"]+['"]: (?:Error: )?/, ""));
    } finally {
      if (input.action !== "speech-cancel") setBusy(false);
    }
  }
  if (!status && !error) return null;
  const downloading = status?.download !== undefined;
  const configure = (change: Partial<Pick<NovaSpeechStatus, "source" | "model" | "language" | "autoDownloadLanguages">>) => void act({
    action: "speech-configure", source: status!.source, model: status!.model, language: status!.language, ...change,
  });
  const row = (item: string, name: string, state: Pick<NovaSpeechDownload, "installed" | "bytes"> & { repairNeeded?: boolean }, detail?: string) => (
    <SpeechDownload key={item} name={name} detail={detail} state={state}
      progress={status?.download?.item === item ? status.download : undefined}
      failure={status?.failure?.item === item ? status.failure.message : undefined}
      disabled={busy || downloading} openSettings={openSettings}
      onInstall={() => void act({ action: "speech-install", item })}
      onRemove={showModel ? () => void act({ action: "speech-remove", item }) : undefined}
      onCancel={() => void act({ action: "speech-cancel" })} />
  );
  return (
    <section className="nova-local-setup grid gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-3 text-sm" aria-label="Local voice setup">
      {status && <>
        {showModel && <label className="nova-field">
          Local voice source
          <select value={status.source} disabled={busy || downloading} onChange={event => configure({ source: event.target.value as NovaSpeechStatus["source"] })}>
            <option value="builtin">Built-in</option>
            <option value="servers">My own servers (advanced)</option>
          </select>
        </label>}
        {showModel && status.preferences && <fieldset disabled={busy} className="grid gap-2">
          <legend>Local voice controls</legend>
          <p>Applies to the next conversation.</p>
          <label className="nova-field">
            Voice mode
            <select value={status.preferences.interaction} onChange={event => void act({
              action: "speech-preferences",
              preferences: { ...status.preferences!, interaction: event.target.value as "hands-free" | "hold-to-talk" },
            })}>
              <option value="hands-free">Hands-free</option>
              <option value="hold-to-talk">Hold to talk</option>
            </select>
          </label>
          {status.preferences.interaction === "hands-free" && <>
            <label className="nova-field">
              End-of-speech wait
              <select value={status.preferences.silenceMs} onChange={event => void act({
                action: "speech-preferences",
                preferences: { ...status.preferences!, silenceMs: Number(event.target.value) },
              })}>
                {![500, 800, 1400].includes(status.preferences.silenceMs) &&
                  <option value={status.preferences.silenceMs}>Saved setting ({status.preferences.silenceMs} ms)</option>}
                <option value={500}>Responsive (500 ms)</option>
                <option value={800}>Balanced (800 ms)</option>
                <option value={1400}>Relaxed (1400 ms)</option>
              </select>
            </label>
            <label className="nova-field">
              Microphone inactivity timeout
              <select value={status.preferences.idleSeconds} onChange={event => void act({
                action: "speech-preferences",
                preferences: { ...status.preferences!, idleSeconds: Number(event.target.value) },
              })}>
                {![60, 120, 300].includes(status.preferences.idleSeconds) &&
                  <option value={status.preferences.idleSeconds}>Saved setting ({status.preferences.idleSeconds} seconds)</option>}
                <option value={60}>1 minute</option>
                <option value={120}>2 minutes</option>
                <option value={300}>5 minutes</option>
              </select>
            </label>
          </>}
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={status.preferences.showTimings} onChange={event => void act({
              action: "speech-preferences", preferences: { ...status.preferences!, showTimings: event.target.checked },
            })} />
            Show timings
          </label>
        </fieldset>}
        {status.source === "servers" && !showModel && <p>Using your local servers. {openSettings ? <button className="underline" onClick={openSettings}>Change in Settings</button> : <Link className="underline" to="/settings/nova">Change in Settings</Link>}</p>}
        {status.source === "builtin" && <>
          {showModel && <label className="nova-field">
            Speech recognition
            <select value={status.model} disabled={busy || downloading} onChange={event => configure({ model: event.target.value as NovaSpeechStatus["model"] })}>
              <option value="tinyasr">TinyASR (built in)</option>
              <option value="turbo">{status.gpuAccelerated ? "Whisper Large v3 Turbo" : "Whisper Large v3 Turbo · slow on this device"}</option>
            </select>
          </label>}
          {!status.available && <p role="status">This build is missing the speech runtime. Install a desktop release or use your own servers.</p>}
          {status.available && status.ready && <strong>Speech recognition is ready</strong>}
          {(status.model === "turbo" || (showModel && status.turbo.installed)) && row("turbo", "Whisper Large v3 Turbo", status.turbo)}
          {(showModel || !status.voice.installed) && row("voice", "Nova's voice", status.voice,
            status.voice.installed ? undefined : "Until you download it, Nova reads answers with a system voice.")}
          {showModel && status.unusedBytes > 0 && <p>
            Whisper Small from an earlier version takes {megabytes(status.unusedBytes)} MB and is no longer used.{" "}
            <button type="button" className="underline" disabled={busy || downloading} onClick={() => void act({ action: "speech-remove", item: "whisper-small" })}>Remove Whisper Small</button>
          </p>}
          {status.failure && !showModel && status.failure.item !== "voice" && status.failure.item !== "turbo" && <p role="alert">{status.failure.message}</p>}
        </>}
        {showModel && <>
          <label className="nova-field">
            Spoken language
            <select value={status.language} disabled={busy || downloading} onChange={event => configure({ language: event.target.value })}>
              <option value="auto">Automatic</option>
              {spokenLanguages(status).map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
            </select>
          </label>
          <details>
            <summary>Languages ({status.packs.filter(pack => pack.installed).length} installed){status.packs.some(pack => pack.id === status.download?.item) && " · Downloading…"}</summary>
            <div className="mt-2 grid gap-2">
              <p>These settings apply to Chat dictation and Nova with TinyASR.</p>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={status.autoDownloadLanguages} disabled={busy || downloading || !automaticNetworkRequests}
                  onChange={event => configure({ autoDownloadLanguages: event.target.checked })} />
                Download missing languages automatically
              </label>
              {!automaticNetworkRequests && <p>Paused while Automatic network requests is off in Settings &gt; Privacy. You can still download languages below.</p>}
              <p>With Automatic selected, a confident detection can download a pack from Hugging Face.
                Short commands never trigger downloads. Hugging Face sees which pack you request. Audio stays on this device.</p>
              {[...status.packs].sort((a, b) => Number(b.bundled) - Number(a.bundled) || packName(a.languages).localeCompare(packName(b.languages))).map(pack => pack.bundled
                ? <p key={pack.id}>{packName(pack.languages)} · Built in</p>
                : row(pack.id, packName(pack.languages), pack))}
            </div>
          </details>
        </>}
      </>}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

function SpeechDownload({ name, detail, state, progress, failure, disabled, openSettings, onInstall, onRemove, onCancel }: {
  name: string;
  detail?: string;
  state: Pick<NovaSpeechDownload, "installed" | "bytes"> & { repairNeeded?: boolean };
  progress?: { receivedBytes: number; totalBytes: number };
  failure?: string;
  disabled: boolean;
  openSettings?: () => void;
  onInstall: () => void;
  onRemove?: () => void;
  onCancel: () => void;
}) {
  const action = state.repairNeeded ? "Download again" : failure ? "Retry download" : "Download";
  return (
    <div className="grid gap-1">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1">{name} · {state.installed ? "Installed" : `${megabytes(state.bytes)} MB from Hugging Face`}</span>
        {progress ? (openSettings
          ? <Button size="sm" onClick={openSettings}>Manage download in Settings</Button>
          : <Button size="sm" onClick={onCancel}>Cancel download</Button>)
          : !state.installed ? <Button size="sm" disabled={disabled} aria-label={`${action}: ${name}`} onClick={onInstall}>{action}</Button>
          : onRemove && <Button size="sm" variant="ghost" disabled={disabled} aria-label={`Remove: ${name}`} onClick={onRemove}>Remove</Button>}
      </div>
      {detail && <p>{detail}</p>}
      {progress && <>
        <div role="progressbar" aria-label={`Download of ${name}`} aria-valuemin={0} aria-valuemax={progress.totalBytes}
          aria-valuenow={progress.receivedBytes} className="h-1.5 overflow-hidden rounded-full bg-[var(--color-border)]">
          <div className="h-full rounded-full bg-[var(--color-accent)]" style={{ width: `${100 * progress.receivedBytes / progress.totalBytes}%` }} />
        </div>
        <p role="status">{Math.floor(progress.receivedBytes / 1_000_000)} of {megabytes(progress.totalBytes)} MB downloaded</p>
      </>}
      {failure && <p role="alert">{failure}</p>}
    </div>
  );
}

const megabytes = (bytes: number) => Math.ceil(bytes / 1_000_000);

const languageNames = new Intl.DisplayNames(["en"], { type: "language" });
/** Packs also name scripts and dialects, some in codes that Intl does not accept. */
const variants: Record<string, string> = {
  sr_latn: "Serbian (Latin)", "ar-Levantine": "Arabic (Levantine)", "ar-Gulf": "Arabic (Gulf)",
  "hi-Deva": "Hindi (Devanagari)", "mr-Deva": "Marathi (Devanagari)", "ja-Hira": "Japanese (Hiragana)", "ja-Kana": "Japanese (Katakana)",
  "ku-Kurmanji": "Kurdish (Kurmanji)", "ku-Sorani": "Kurdish (Sorani)", "no-Bokmål": "Norwegian (Bokmål)", "no-Nynorsk": "Norwegian (Nynorsk)",
  "uz-Latin-Russian": "Uzbek (Latin, with Russian)",
};
const languageName = (code: string) => variants[code] ?? languageNames.of(code) ?? code;

function packName(languages: string[]): string {
  return [...new Set(languages.map(code => languageNames.of(code.split(/[-_]/)[0]!) ?? code))].join(", ");
}

function spokenLanguages(status: NovaSpeechStatus) {
  const codes = new Set(status.packs.filter(pack => pack.installed).flatMap(pack => pack.languages));
  // Keep a saved choice visible when its pack was removed.
  if (status.language !== "auto") codes.add(status.language);
  return [...codes].map(code => ({ code, name: languageName(code) })).sort((a, b) => a.name.localeCompare(b.name));
}
