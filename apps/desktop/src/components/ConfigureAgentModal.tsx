import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "./Button";
import { DirectoryPicker, settingInputClass } from "./DirectoryPicker";
import { Modal, ModalHeader } from "./Modal";
import { useAppState } from "../state/AppStateContext";
import {
  agentSettingError, effectiveAgentSettings, matchesSetting, settingSelectionError, settingValues,
  type AgentSettingsSuggestions, type AgentSummary, type AgentTemplate, type TemplateSetting,
} from "../shared/openAdminOS";

type FormValues = Record<string, string | boolean>;
const noSettings: TemplateSetting[] = [];
const noOverrides = {};

export function ConfigureAgentModal({ open, onClose, agent, manifest, initialOverrides, focusField, precheck, onSave }: {
  open: boolean;
  onClose: () => void;
  agent: AgentSummary;
  manifest: AgentTemplate;
  initialOverrides?: Record<string, unknown>;
  focusField?: string;
  precheck?: boolean;
  onSave: (values: Record<string, unknown>) => Promise<void>;
}) {
  const { state } = useAppState();
  const tenantId = state.activeTenantId ?? null;
  const declared = manifest.definition.settings ?? noSettings;
  const persisted = agent.settings ?? noOverrides;
  const previous = useMemo(() => seedValues(declared, persisted), [declared, persisted]);
  const [values, setValues] = useState<FormValues>(previous);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<{ text: string; tone: "danger" | "warning" }>();
  const [submitting, setSubmitting] = useState(false);
  const [suggestions, setSuggestions] = useState<AgentSettingsSuggestions>({});
  const [suggestionError, setSuggestionError] = useState(false);
  const [suggestionRetry, retrySuggestions] = useState(0);
  const suggestionCache = useRef(new Map<FormValues[string] | undefined, Promise<AgentSettingsSuggestions>>());
  const steps = values.steps;

  useEffect(() => {
    suggestionCache.current.clear();
  }, [open, tenantId, agent.slug]);

  useEffect(() => {
    if (!open) return;
    setValues(seedValues(declared, { ...persisted, ...initialOverrides }));
    setErrors({});
    setMessage(undefined);
    setSubmitting(false);
    // Each opening begins a new editing session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    setSuggestions({});
    setSuggestionError(false);
    const bridge = window.openAdminOS;
    if (!open || !precheck || !tenantId || !bridge?.suggestAgentSettings) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      let request = suggestionCache.current.get(steps);
      if (!request) {
        request = bridge.suggestAgentSettings(agent.slug, tenantId, steps === undefined ? {} : { steps });
        suggestionCache.current.set(steps, request);
      }
      void request
        .then(next => { if (!cancelled) setSuggestions(next); })
        .catch(() => { if (!cancelled) setSuggestionError(true); });
    }, 350);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [open, precheck, tenantId, agent.slug, steps, suggestionRetry]);

  const visible = declared.filter(setting => !setting.showWhen || matchesSetting(setting.showWhen, values));
  const required = (setting: TemplateSetting) => setting.required === true ||
    (!!setting.requiredWhen && matchesSetting(setting.requiredWhen, values));
  const defaults = seedValues(declared);
  const onlyDefaults = visible.every(setting => defaults[setting.id] === values[setting.id]);
  const defaultLabels = onlyDefaults ? visible.flatMap(setting => setting.options?.filter(option =>
    settingValues(defaults[setting.id]).includes(option.value)).map(option => option.label) ?? []) : [];
  const dirty = visible.some(setting => previous[setting.id] !== values[setting.id]);

  const focus = (field: string) => window.requestAnimationFrame(() => document.getElementById(`setting-${field}`)?.focus());
  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    setMessage(undefined);
    const next: Record<string, unknown> = { ...persisted };
    const invalid: Record<string, string> = {};
    for (const setting of visible) {
      const raw = values[setting.id];
      const text = typeof raw === "string" ? raw.trim() : "";
      if (setting.type !== "boolean" && !text && required(setting)) {
        invalid[setting.id] = "Choose or enter a value.";
      } else if (setting.type === "integer" && text && !Number.isInteger(Number(text))) {
        invalid[setting.id] = "Enter a whole number.";
      } else {
        const error = settingSelectionError(setting, raw);
        if (error) invalid[setting.id] = error;
      }
      if (setting.type === "boolean") next[setting.id] = raw === true;
      else if (setting.type === "integer" && text) next[setting.id] = Number(text);
      else if (setting.type === "string" && (text || setting.default !== undefined)) next[setting.id] = raw;
      else delete next[setting.id];
    }
    setErrors(invalid);
    const first = Object.keys(invalid)[0];
    if (first) { focus(first); return; }

    setSubmitting(true);
    try {
      let warning: string | undefined;
      if (precheck) {
        const result = await window.openAdminOS?.precheckAgent(agent.slug, tenantId, next).catch(error =>
          ({ ok: false as const, error: agentSettingError(error) }));
        if (result?.ok === false) {
          const { field, message: error } = result.error;
          if (field && visible.some(setting => setting.id === field)) {
            setErrors({ [field]: error });
            focus(field);
            return;
          }
          warning = error;
        }
      }
      await onSave(next);
      if (warning) setMessage({ text: `Settings saved. The organization check did not finish. ${warning}`, tone: "warning" });
      else onClose();
    } catch (error) {
      setMessage({ text: agentSettingError(error).message, tone: "danger" });
    } finally {
      setSubmitting(false);
    }
  };

  const close = () => { if (!submitting) onClose(); };
  return (
    <Modal open={open} onClose={close} size="md" closeOnScrim={!submitting}>
      <ModalHeader title={`Configure ${agent.name}`} onClose={close} regularWeight />
      <form noValidate onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col text-base">
        <div className="min-h-0 flex-1 overflow-y-auto">
          <fieldset disabled={submitting} className="min-w-0 space-y-4 px-6 py-4">
            {defaultLabels.length > 0 && <p className="text-[var(--color-text-muted)] [text-wrap:pretty]">
              A default run prepares a plan for {defaultLabels.join(", ")}.
              {visible.every(setting => !required(setting) || Boolean(values[setting.id])) ? " No other settings are needed." : ""}
            </p>}
            {declared.length === 0 && <p className="text-[var(--color-text-muted)]">This agent has no configurable settings.</p>}
            {visible.map(setting => <SettingField key={setting.id} slug={agent.slug} setting={setting} value={values[setting.id]}
              focus={focusField === setting.id} required={required(setting)} error={errors[setting.id]} suggestions={suggestions[setting.id]}
              onChange={value => {
                setValues(current => ({ ...current, [setting.id]: value }));
                setErrors(current => ({ ...current, [setting.id]: "" }));
                setMessage(undefined);
              }} />)}
            {suggestionError && <p className="text-[var(--color-text-muted)]">Suggestions could not be loaded. Search for objects directly or{" "}
              <button type="button" className="underline" onClick={() => {
                suggestionCache.current.delete(steps);
                retrySuggestions(last => last + 1);
              }}>retry suggestions</button>.
            </p>}
          </fieldset>
        </div>
        {message && <p role={message.tone === "danger" ? "alert" : "status"}
          className="shrink-0 break-words px-6 py-2 [text-wrap:pretty]"
          style={{ color: `var(--color-${message.tone})` }}>{message.text}</p>}
        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--color-border-soft)] px-6 py-3">
          <Button type="button" variant="ghost" disabled={submitting} onClick={close}>{message?.tone === "warning" ? "Close" : "Cancel"}</Button>
          <Button type="submit" variant="primary" disabled={!dirty || submitting}>
            {submitting ? precheck ? "Checking settings…" : "Saving…" : "Save"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function SettingField({ slug, setting, value, error, required, focus, onChange, suggestions }: {
  slug: string;
  setting: TemplateSetting;
  value: string | boolean | undefined;
  error?: string;
  required: boolean;
  focus: boolean;
  onChange: (value: string | boolean) => void;
  suggestions?: AgentSettingsSuggestions[string];
}) {
  const id = `setting-${setting.id}`;
  const text = typeof value === "string" ? value : "";
  const selected = settingValues(text);
  const describedBy = [setting.description ? id + "-description" : "", setting.hint ? id + "-hint" : "", error ? id + "-error" : ""].filter(Boolean).join(" ");
  const control = { id, "aria-invalid": !!error, "aria-describedby": describedBy || undefined, "data-autofocus": focus ? true : undefined };
  const descriptionClass = "text-[var(--color-text-muted)] [text-wrap:pretty]";
  const label = <>{setting.label}{required && <span aria-hidden="true" className="ml-1 text-[var(--color-danger)]">*</span>}</>;
  const checklist = setting.options && setting.multiple;
  return (
    <div className="min-w-0 space-y-1.5" {...(checklist ? { role: "group", "aria-labelledby": id + "-label" } : {})}>
      {checklist ? <p id={id + "-label"} className="font-medium">{label}</p>
        : <label htmlFor={id} className="block font-medium">{label}</label>}
      {setting.description && <p className={descriptionClass} id={id + "-description"}>{setting.description}</p>}
      {setting.picker ? <DirectoryPicker id={id} slug={slug} setting={setting} value={text} onChange={onChange}
        describedBy={describedBy} invalid={!!error} required={required} focus={focus} suggestions={suggestions} />
        : setting.options ? setting.multiple ? (
          <div className="divide-y divide-[var(--color-border-soft)]">
            {setting.options.map((option, index) => <label key={option.value} className="flex gap-2.5 py-1.5">
              <input {...control} id={index === 0 ? id : undefined} data-autofocus={index === 0 && focus ? true : undefined}
                type="checkbox" className="mt-1 h-4 w-4 shrink-0 accent-[var(--color-accent)]" checked={selected.includes(option.value)}
                onChange={event => {
                  const allowed = selected.filter(entry => setting.options?.some(choice => choice.value === entry));
                  onChange((event.target.checked ? [...allowed, option.value] : allowed.filter(entry => entry !== option.value)).join(","));
                }} />
              <span className="min-w-0">
                <span className="block font-medium">{option.label}</span>
                {option.description && <span className={descriptionClass}>{option.description}</span>}
              </span>
            </label>)}
          </div>
        ) : <select {...control} className={settingInputClass} value={text} onChange={event => onChange(event.target.value)}>
          <option value="">Choose an option</option>
          {setting.options.map(option => <option value={option.value} key={option.value}>{option.label}</option>)}
        </select>
        : setting.type === "boolean" ? <label className="flex items-center gap-2">
          <input {...control} type="checkbox" checked={value === true} onChange={event => onChange(event.target.checked)} />
          {value === true ? "Enabled" : "Disabled"}
        </label>
        : <input {...control} className={settingInputClass} type={setting.type === "integer" ? "number" : "text"}
          placeholder={setting.default !== undefined ? `default: ${String(setting.default)}` : undefined}
          value={text} onChange={event => onChange(event.target.value)} />}
      {setting.options && !setting.multiple && <p className={`${descriptionClass} empty:hidden`}>
        {setting.options.find(option => option.value === text)?.description}
      </p>}
      {setting.hint && <p className={descriptionClass} id={id + "-hint"}>{setting.hint}</p>}
      {error && <p id={id + "-error"} role="alert" className="break-words text-[var(--color-danger)] [text-wrap:pretty]">{error}</p>}
    </div>
  );
}

function seedValues(declared: TemplateSetting[], overrides?: Record<string, unknown>): FormValues {
  const settings = effectiveAgentSettings(declared, overrides);
  return Object.fromEntries(declared.map(setting => {
    const value = settings[setting.id];
    return [setting.id, setting.type === "boolean" ? value === true
      : String((setting.options && value === "" && (setting.required || setting.requiredWhen) ? setting.default : value) ?? "")];
  }));
}
