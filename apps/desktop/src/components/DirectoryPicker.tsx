import { useEffect, useState } from "react";
import { useAppState } from "../state/AppStateContext";
import { agentSettingError, settingValues, type DirectoryChoice, type DirectoryLookup, type TemplateSetting } from "../shared/openAdminOS";
import { Button } from "./Button";

export const settingInputClass = "h-9 w-full min-w-0 rounded-md bg-[var(--color-surface)] px-3 text-base text-[var(--color-text)] ring-1 ring-[var(--color-border)] placeholder:text-[var(--color-text-placeholder)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]";

export function DirectoryPicker({ slug, setting, id, describedBy, value, invalid, required, focus, onChange, suggestions = [] }: {
  slug: string;
  setting: TemplateSetting;
  id: string;
  describedBy: string;
  value: string;
  invalid: boolean;
  required: boolean;
  focus: boolean;
  onChange: (value: string) => void;
  suggestions?: DirectoryChoice[];
}) {
  const { state, refresh } = useAppState();
  const tenantId = state.activeTenantId ?? null;
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [active, setActive] = useState(-1);
  const [revision, retry] = useState(0);
  const [accessError, setAccessError] = useState("");
  const [granting, setGranting] = useState(false);
  const [known, setKnown] = useState<{ tenantId: string | null; items: Record<string, DirectoryChoice> }>();
  const [search, setSearch] = useState<{ tenantId: string | null; query: string; reply: DirectoryLookup }>();
  const chosen = settingValues(value);
  const searchApi = window.openAdminOS?.searchDirectory;
  const current = search?.tenantId === tenantId && search.query === query ? search.reply : undefined;
  const results = current?.status === "ok" ? current.items.filter(item => !chosen.includes(item.id)) : [];
  const names = setting.picker === "entra-user" ? "users" : setting.picker === "intune-scope-tag" ? "scope tags" : "groups";
  const listId = id + "-results";
  const knownItems = known?.tenantId === tenantId ? known.items : {};

  useEffect(() => {
    if (!searchApi || !tenantId || !value) return;
    let cancelled = false;
    const ids = settingValues(value);
    void Promise.all(Array.from({ length: Math.ceil(ids.length / 40) }, (_, index) =>
      searchApi(slug, setting.id, tenantId, "", ids.slice(index * 40, index * 40 + 40))))
      .then(replies => {
        if (cancelled) return;
        const items = replies.flatMap(reply => reply.status === "ok" ? reply.items : []);
        setKnown(previous => ({
          tenantId, items: { ...(previous?.tenantId === tenantId ? previous.items : {}),
            ...Object.fromEntries(items.map(item => [item.id, item])) },
        }));
      }).catch(() => { /* An unresolved selection remains visible by its saved ID. */ });
    return () => { cancelled = true; };
  }, [searchApi, slug, setting.id, tenantId, value, revision]);

  useEffect(() => {
    if (!searchApi || !tenantId || !expanded || query.length > 160) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void searchApi(slug, setting.id, tenantId, query, []).then(reply => {
        if (!cancelled) setSearch({ tenantId, query, reply });
      }).catch(() => {
        if (!cancelled) setSearch({ tenantId, query, reply: {
          status: "error", message: "The directory search did not finish. Retry or paste an ID.",
        } });
      });
    }, query ? 250 : 0);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [searchApi, slug, setting.id, tenantId, expanded, query, revision]);

  const add = (items: DirectoryChoice[]) => {
    setKnown({ tenantId, items: { ...knownItems, ...Object.fromEntries(items.map(item => [item.id, item])) } });
    const ids = items.map(item => item.id);
    onChange((setting.multiple ? [...new Set([...chosen, ...ids])] : ids.slice(0, 1)).join(","));
    setQuery("");
    setActive(-1);
    setExpanded(false);
  };
  const paste = () => add(settingValues(query).map(token => ({ id: token, label: token })));
  const grant = async () => {
    if (!tenantId || !window.openAdminOS?.grantDirectoryAccess) return;
    setGranting(true);
    setAccessError("");
    try {
      await window.openAdminOS.grantDirectoryAccess(slug, setting.id, tenantId);
      await refresh({ rethrow: true });
      retry(last => last + 1);
    } catch (error) {
      setAccessError(agentSettingError(error).message);
    } finally {
      setGranting(false);
    }
  };
  const popup = expanded && !!results.length;
  return (
    <div className="min-w-0 space-y-2" onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setExpanded(false);
    }}>
      {chosen.length > 0 && <ul aria-label="Selected items" className="flex flex-wrap gap-2">
        {chosen.map(token => {
          const label = knownItems[token]?.label ?? suggestions.find(item => item.id === token)?.label ?? token;
          return <li key={token} className="flex max-w-full items-center gap-1 rounded-md bg-[var(--color-accent-soft)] px-2">
            <span className="break-all">{label}</span>
            <button type="button" className="shrink-0 px-1 py-1" aria-label={`Remove ${label}`}
              onClick={() => onChange(chosen.filter(entry => entry !== token).join(","))}>×</button>
          </li>;
        })}
      </ul>}
      <div className="flex items-center gap-2">
        <input id={id} data-autofocus={focus || undefined} role="combobox" aria-autocomplete="list" aria-expanded={popup}
          aria-controls={popup ? listId : undefined} aria-activedescendant={popup && results[active] ? listId + "-" + active : undefined}
          aria-describedby={describedBy || undefined} aria-required={required} aria-invalid={invalid} value={query} maxLength={setting.multiple ? 4000 : 320}
          placeholder={`Search ${names} or paste an ID`} className={settingInputClass}
          onFocus={() => setExpanded(true)} onChange={event => { setQuery(event.target.value); setExpanded(true); setActive(-1); }}
          onKeyDown={event => {
            if (event.key === "Escape" && expanded) {
              event.stopPropagation();
              setExpanded(false);
            } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              setExpanded(true);
              if (results.length) setActive(index => event.key === "ArrowDown"
                ? (index + 1) % results.length : (index <= 0 ? results.length - 1 : index - 1));
            } else if (event.key === "Enter") {
              event.preventDefault();
              if (expanded && results[active]) add([results[active]]);
            }
          }}
        />
        {query.trim() && <Button variant="secondary" size="sm" type="button" className="shrink-0" onClick={paste}>Use ID</Button>}
      </div>
      {popup && <ul id={listId} role="listbox" aria-label={names} className="max-h-44 overflow-y-auto divide-y divide-[var(--color-border-soft)]">
        {results.map((item, index) => <li id={listId + "-" + index} role="option" aria-selected={active === index}
          key={item.id} className={`cursor-pointer break-words px-2 py-1.5 hover:bg-[var(--color-accent-soft)] ${active === index ? "bg-[var(--color-accent-soft)]" : ""}`}
          onMouseDown={event => event.preventDefault()} onClick={() => add([item])}>
          <div className="font-medium">{item.label}</div>
          {item.detail && <div className="text-[var(--color-text-muted)]">{item.detail}</div>}
        </li>)}
      </ul>}
      <div aria-live="polite" className="text-[var(--color-text-muted)] [text-wrap:pretty] empty:hidden">
        {!tenantId ? `Connect an organization to search ${names}. You can paste an ID now.`
          : expanded && current && current.status !== "ok" ? current.message
          : expanded && query.trim().length > 160 ? "Use a shorter search term, or select Use ID."
          : expanded && query.trim() && current?.status === "ok" && !results.length ? `No matching ${names}. Try another name, or paste an ID.`
          : expanded && query.trim() && !current ? "Searching…" : null}
        {accessError && <p role="alert">{accessError}</p>}
      </div>
      {expanded && current?.status === "consent" && <Button variant="secondary" size="sm" type="button"
        onClick={() => void grant()} disabled={granting}>{granting ? "Opening sign-in…" : "Grant read access"}</Button>}
      {expanded && current?.status === "error" && <Button variant="secondary" size="sm" type="button"
        onClick={() => retry(last => last + 1)}>Retry</Button>}
      {suggestions.some(item => !chosen.includes(item.id)) && <div className="flex flex-wrap items-center gap-2">
        <span className="text-[var(--color-text-muted)]">Suggested</span>
        {suggestions.filter(item => !chosen.includes(item.id)).map(item =>
          <Button type="button" key={item.id} variant="secondary" size="sm" className="!h-auto max-w-full !whitespace-normal break-all py-1.5" onClick={() => add([item])}>{item.label}</Button>)}
      </div>}
    </div>
  );
}
