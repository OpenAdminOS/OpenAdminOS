import { createHash } from "node:crypto";
import { isIP } from "node:net";
import { isGenericTokens, normalizeTokens } from "./redaction-stopwords.js";
import { decodedNameText, nameQueryText, nameRows, personNames } from "./redaction-person-names.js";
import { canonicalEgressText as canonical } from "./canonical-egress.js";
import type { LlmOptions, RedactionCategories, RedactionCategory, RedactionDisclosure, RunLlmApi } from "@openadminos/agent-sdk";

const REGISTRATION_FIELDS = [
  "isMfaRegistered", "isMfaCapable", "isPasswordlessCapable", "isSsprRegistered", "isSsprCapable", "isSsprEnabled",
  "isSystemPreferredAuthenticationMethodEnabled", "methodsRegistered", "defaultMfaMethod",
  "methodsEnabled", "methodsTargeted", "methodsReady", "methodsActive",
  "systemPreferredAuthenticationMethods", "userPreferredMethodForSecondaryAuthentication",
] as const;

export const REDACTION_POSTURE_FIELDS = [
  ...REGISTRATION_FIELDS, "isAdmin", "isRegistered", "isCapable", "authMethods",
  "authenticationMethodConfigurations", "isAttestationEnforced", "isSelfServiceRegistrationAllowed",
  "passkeyEnabled", "fido2Enabled", "isEnabled", "state", "settings",
  "passwordRequired", "passwordMinimumLength", "storageRequireEncryption",
  "secureBootEnabled", "bitLockerEnabled", "firewallEnabled", "antivirusRequired",
] as const;

type Kind = "SCRIPT_BODY" | "USER" | "DEVICE" | "GROUP" | "APP" | "POLICY" | "SCRIPT" | "REMEDIATION" |
  "CERT" | "ORG" | "DOMAIN" | "SITE" | "IP" | "MAC" | "DEVICE_SERIAL" | "IMEI" | "ID";
const CATEGORY: Record<Kind, RedactionCategory> = {
  SCRIPT_BODY: "scripts", USER: "users", DEVICE: "devices", GROUP: "groups", APP: "apps", POLICY: "policies",
  SCRIPT: "scripts", REMEDIATION: "scripts", CERT: "certificates", ORG: "organization",
  DOMAIN: "organization", SITE: "organization", IP: "network", MAC: "network",
  DEVICE_SERIAL: "hardwareIds", IMEI: "hardwareIds", ID: "objectIds",
};

export interface RedactionValue { kind: Kind; value: string }
export interface RedactionEntry extends RedactionValue { token: string }

const FIELD_KINDS: Readonly<Record<string, Kind>> = {
  userprincipalname: "USER", mail: "USER", email: "USER", emailaddress: "USER", othermails: "USER",
  proxyaddresses: "USER", userdisplayname: "USER", username: "USER", givenname: "USER", surname: "USER",
  devicename: "DEVICE", computernames: "DEVICE", computername: "DEVICE", manageddevicename: "DEVICE", hostname: "DEVICE", computer_name: "DEVICE",
  groupname: "GROUP", groupnames: "GROUP", group_name: "GROUP", appname: "APP", applicationname: "APP",
  policyname: "POLICY", profilename: "POLICY", scriptname: "SCRIPT", filename: "SCRIPT",
  remediationname: "REMEDIATION", subjectname: "CERT", issuer: "CERT",
  issuername: "CERT", certificatesubject: "CERT", certificateissuer: "CERT",
  thumbprint: "CERT", certificatethumbprint: "CERT", certificateserialnumber: "CERT", serialnumber: "DEVICE_SERIAL", serial_number: "DEVICE_SERIAL",
  imei: "IMEI", wifimacaddress: "MAC", ethernetmacaddress: "MAC", mac_address: "MAC",
  ipaddress: "IP", ipaddressv4: "IP", ipaddressv6: "IP", ip_address: "IP",
  tenantname: "ORG", tenantnames: "ORG", tenantdisplayname: "ORG", organizationname: "ORG",
  domainname: "DOMAIN", verifieddomains: "DOMAIN", onpremisesdomainname: "DOMAIN",
  sitename: "SITE", locationname: "SITE", officelocation: "SITE", id: "ID",
};

const SECRET_FIELD = /^(?:api[_-]?key|client[_-]?secret|secret|password|passwd|pwd|(?:access|refresh|id|auth|sas)[_-]?token|token|private[_-]?key|connection[_-]?string|webhook[_-]?url|shared[_-]?access[_-]?signature)$/i;
const SCRIPT_BODY = /^(?:base64)?(?:scriptcontent|scriptbody|detectionscript(?:content|body)?|remediationscript(?:content|body)?|shellscript|powershellscript)(?:base64)?$/i;
const PUBLIC_NAME = /^(?:microsoft(?:\s+(?:entra|intune|defender|edge|office|teams|365|azure|authenticator|windows)\b.*)?|windows(?:\s+(?:10|11|server)\b.*)?|macos|linux|android|ios|sophos|splashtop|all users|all devices|global administrator|security administrator|intune administrator)$/i;
const POSTURE = new Set<string>(REDACTION_POSTURE_FIELDS.map(key => key.toLowerCase()));
const REGISTRATION = new Set<string>(REGISTRATION_FIELDS.map(key => key.toLowerCase()));
const POSTURE_CONTEXT = /authenticationmethod|fido2|passkey|conditionalaccess|compliancepolic|configurationpolic|deviceconfiguration|securitydefault/i;

function postureField(key: string, record: Record<string, unknown>, path: string, registrationReport: boolean): boolean {
  if (!POSTURE.has(key)) return false;
  if (key === "state" || key === "settings" || key === "isenabled") {
    if (POSTURE_CONTEXT.test(path) || POSTURE_CONTEXT.test(String(record["@odata.type"] ?? ""))) return true;
    if (key !== "isenabled") return false;
  }
  // Older registration reports also use generic keys which occur on unrelated objects.
  if (["isregistered", "iscapable", "isenabled", "isadmin", "authmethods"].includes(key)) {
    return registrationReport || Object.keys(record).some(field => REGISTRATION.has(field.toLowerCase()));
  }
  return true;
}

function registrationCounts(key: string, value: unknown): boolean {
  if (!REGISTRATION.has(key) || !key.startsWith("is") || !value || typeof value !== "object" || Array.isArray(value)) return false;
  const buckets = Object.entries(value);
  return buckets.length > 0 && buckets.every(([label, count]) =>
    /^(true|false|null)$/i.test(label) && Number.isSafeInteger(count) && count >= 0);
}

function contextKind(path: string): Kind | undefined {
  if (/devicehealthscript|remediation/i.test(path)) return "REMEDIATION";
  if (/devicemanagementscript|shellscript|powershellscript|platformscript/i.test(path)) return "SCRIPT";
  if (/certificate|trustedroot/i.test(path)) return "CERT";
  if (/compliancepolic|configurationpolic|conditionalaccess|deviceconfiguration|policy|profile/i.test(path)) return "POLICY";
  if (/serviceprincipal|applications?|mobileapps|enterpriseapps/i.test(path)) return "APP";
  if (/group/i.test(path)) return "GROUP";
  if (/manageddevice|entradevice|autopilotdevice|devicedetail|\bdevices?\b/i.test(path)) return "DEVICE";
  if (/\busers?\b/i.test(path)) return "USER";
  if (/verifieddomains|\bdomains?\b/i.test(path)) return "DOMAIN";
  if (/sitelocation|namedlocation|\bsites?\b/i.test(path)) return "SITE";
  if (/organization|tenant/i.test(path)) return "ORG";
}

function fieldKind(key: string, context: Kind | undefined): Kind | undefined {
  if (key === "displayname" || key === "name") return context;
  if ((key === "serialnumber" || key === "subject" || key === "serial") && context === "CERT") return "CERT";
  if (key === "id" && context === "DOMAIN") return "DOMAIN";
  return Object.hasOwn(FIELD_KINDS, key) ? FIELD_KINDS[key] : /_ids?$/.test(key) ? "ID" : undefined;
}

function structured(
  data: unknown, path: string, observe: (value: string, kind: Kind) => string,
  categories?: RedactionCategories, withheld = () => {}, inherited?: Kind, registrationReport = false,
): unknown {
  if (Array.isArray(data)) return data.map(item => structured(item, path, observe, categories, withheld, inherited, registrationReport));
  if (!data || typeof data !== "object") return data;
  const record = data as Record<string, unknown>;
  // Graph can put the resource type only on the envelope around a page of rows.
  const registration = registrationReport || (categories?.posture === true &&
    [path, record.resource, record["@odata.type"], record["@odata.context"]]
      .some(source => typeof source === "string" && /userRegistrationDetails/i.test(source)));
  const context = (typeof record["@odata.type"] === "string" ? contextKind(record["@odata.type"]) : undefined)
    ?? (typeof record["@odata.context"] === "string" ? contextKind(record["@odata.context"]) : undefined)
    ?? (typeof record.resource === "string" ? contextKind(record.resource) : undefined)
    ?? (record.userPrincipalName ? "USER" : record.managedDeviceName || record.deviceName ? "DEVICE" : undefined)
    ?? contextKind(path) ?? inherited;
  return Object.fromEntries(Object.entries(record).map(([key, value]) => {
    const lower = key.toLowerCase();
    if (typeof value === "string" && SCRIPT_BODY.test(lower)) {
      const decoded = decodeBase64Text(value);
      if (!categories || categories.scripts) {
        observe(value, "SCRIPT_BODY");
        if (decoded) observe(decoded, "SCRIPT_BODY");
      }
      if (categories?.scripts) {
        withheld();
        return [key, scriptSummary(decoded ?? value)];
      }
    }
    if (categories && typeof value === "string" && SECRET_FIELD.test(lower)) {
      if (value !== "[redacted-secret]") withheld();
      return [key, "[redacted-secret]"];
    }
    if (categories?.posture && value !== "[withheld: posture]" && postureField(lower, record, path, registration)
      && !registrationCounts(lower, value)) {
      withheld();
      return [key, "[withheld: posture]"];
    }
    const kind = fieldKind(lower, context) ?? (/[a-z](?:Id|ID)s?$/.test(key) ? "ID" : undefined);
    const apply = (item: unknown) => {
      const fieldPath = `${path}/${key}`;
      if (typeof item !== "string") return structured(item, fieldPath, observe, categories, withheld, kind ?? context, registration);
      const isName = ["displayname", "name", "appname", "applicationname"].includes(lower);
      if (kind && item.trim() && !(isName && (PUBLIC_NAME.test(item) || isGenericTokens(normalizeTokens(item))))) {
        return observe(item, kind);
      }
      // A note or a conversation turn can include a report after introductory prose.
      if (/^\s*[{[]/.test(item) || (categories?.posture && item.includes("{"))) {
        return mapJson(item, (data, _offset, original) => {
          const edited = JSON.stringify(structured(data, fieldPath, observe, categories, withheld, context, registration));
          return edited === JSON.stringify(data) ? original : edited;
        });
      }
      return item;
    };
    return [key, Array.isArray(value) ? value.map(apply) : apply(value)];
  }));
}

export function collectRedactionValues(data: unknown, context: string, add: (value: RedactionValue) => void): void {
  structured(data, context, (value, kind) => { add({ value, kind }); return value; });
}

const PATTERNS: ReadonlyArray<[Kind, RegExp, ((value: string) => boolean)?]> = [
  ["USER", /[\p{L}\p{N}._%+'-]+@[a-z\d.-]+\.[a-z]{2,}/giu],
  ["DOMAIN", /\b[a-z\d-]+\.onmicrosoft\.com\b/gi],
  ["ID", /\b[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\b/gi],
  ["MAC", /(?<![\da-f])(?:[\da-f]{2}[:-]){5}[\da-f]{2}(?![\da-f])/gi],
  ["IP", /(?<![\w.])(?:\d{1,3}\.){3}\d{1,3}(?![\w.])/g, value => isIP(value) === 4],
  ["IP", /(?<![\w:])(?:[a-f\d]{0,4}:){2,}[a-f\d:.]*(?![\w:])/gi, value => isIP(value) === 6],
];

function decodeBase64Text(value: string): string | undefined {
  const clean = value.trim();
  if (clean.length < 8 || !/^[A-Za-z0-9+/_-]+={0,2}$/.test(clean)) return undefined;
  const bytes = Buffer.from(clean, "base64");
  if (bytes.toString("base64").replace(/=+$/, "") !== clean.replace(/=+$/, "").replace(/-/g, "+").replace(/_/g, "/")) return undefined;
  const text = bytes.toString("utf8");
  if (!text || text.includes("\ufffd") || /[\x00-\x08\x0e-\x1f]/.test(text)) return undefined;
  return text;
}

function variants(value: string): string[] {
  return [...new Set([value, value.toLowerCase(), value.toUpperCase()].flatMap(form => {
    const base64 = Buffer.from(form).toString("base64");
    const escaped = JSON.stringify(form).slice(1, -1);
    return [form, escaped, JSON.stringify(escaped).slice(1, -1), encodeURIComponent(form), base64,
      base64.replace(/=+$/, ""), Buffer.from(form).toString("base64url")];
  }))];
}

const BASE64_CANDIDATE = /(?<![A-Za-z0-9+/_-])[A-Za-z0-9+/_-]{12,}={0,2}(?![A-Za-z0-9+/_-])/g;

function decodedPayloads(text: string): string[] {
  return [...text.matchAll(BASE64_CANDIDATE)].flatMap(match => {
    const decoded = decodeBase64Text(match[0]);
    return decoded ? [canonical(decoded)] : [];
  });
}

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/**
 * Factor common prefixes within a matcher so dense inventories (for example,
 * device names that differ only by a sequence number) share regex instructions.
 */
function matcherSource(forms: readonly string[], offset = 0): string {
  const groups = new Map<number, string[]>();
  let endsHere = false;
  for (const form of forms) {
    const next = form.codePointAt(offset);
    if (next === undefined) {
      endsHere = true;
      continue;
    }
    const group = groups.get(next);
    if (group) group.push(form);
    else groups.set(next, [form]);
  }
  const alternatives = [...groups].map(([next, group]) => {
    const first = group[0]!;
    if (group.length === 1) return escapeRegex(first.slice(offset));
    let end = offset + (next > 0xffff ? 2 : 1);
    // Skip the shared prefix in one step, without recurring for each character.
    while (end < first.length && group.every(form => form.codePointAt(end) === first.codePointAt(end))) {
      end += first.codePointAt(end)! > 0xffff ? 2 : 1;
    }
    return escapeRegex(first.slice(offset, end)) + matcherSource(group, end);
  });
  const joined = alternatives.join("|");
  if (endsHere) return joined ? `(?:${joined})?` : "";
  return alternatives.length > 1 ? `(?:${joined})` : joined;
}

function scriptSummary(value: string) {
  return { withheld: "script body", sha256: createHash("sha256").update(value).digest("hex"),
    bytes: Buffer.byteLength(value), lines: value ? value.split(/\r\n|\n|\r/).length : 0 };
}

const bounds = (pattern: string) => `(?<![\\p{L}\\p{N}_])(?:${pattern})(?![\\p{L}\\p{N}_])`;
const TOKEN = /(?:\b|(?<=%[\da-fA-F]{2}))(?:USER|DEVICE_SERIAL|DEVICE|GROUP|APP|POLICY|SCRIPT|REMEDIATION|CERT|ORG|DOMAIN|SITE|IP|MAC|IMEI|ID)_\d+\b/g;

export function hasRedactionToken(text: string): boolean {
  return new RegExp(TOKEN.source, "i").test(canonical(text));
}


/** Process complete JSON values embedded in prose without changing surrounding text. */
function mapJson(text: string, transform: (data: unknown, offset: number, original: string) => string,
  prose = (part: string) => part, mode: "preserve" | "learn" = "preserve"): string {
  let output = "";
  let copied = 0;
  for (let start = 0; start < text.length; start++) {
    // A report copied from a log can itself be a JSON string containing
    // serialized JSON, sometimes quoted again by a logging layer.
    if (text[start] === '"') {
      QUOTED_JSON.lastIndex = start;
      const encoded = QUOTED_JSON.exec(text)?.[0];
      if (!encoded) continue;
      let inner: string;
      let data: unknown;
      let nested = false;
      try {
        inner = JSON.parse(encoded);
        data = JSON.parse(inner);
        if (typeof data === "string") {
          nested = true;
          inner = data;
          data = JSON.parse(inner);
        }
      } catch { continue; }
      if (!data || typeof data !== "object") continue;
      const updated = transform(data, start, inner);
      const quoted = mode === "learn" ? updated
        : updated === inner ? encoded : JSON.stringify(nested ? JSON.stringify(updated) : updated);
      output += prose(text.slice(copied, start)) + quoted;
      copied = start + encoded.length;
      start = copied - 1;
      continue;
    }
    if (text[start] !== "{" && text[start] !== "[") continue;
    const stack: string[] = [];
    let quoted = false;
    for (let end = start; end < text.length; end++) {
      const char = text[end];
      if (quoted) {
        if (char === "\\") end++;
        else if (char === '"') quoted = false;
        continue;
      }
      if (char === '"') quoted = true;
      else if (char === "{" || char === "[") stack.push(char === "{" ? "}" : "]");
      else if (char === "}" || char === "]") {
        if (stack.pop() !== char) break;
        if (stack.length) continue;
        const original = text.slice(start, end + 1);
        let parsed: unknown;
        try { parsed = JSON.parse(original); } catch { break; }
        output += prose(text.slice(copied, start)) + transform(parsed, start, original);
        copied = end + 1;
        start = end;
        break;
      }
    }
  }
  return output + prose(text.slice(copied));
}

const JSON_STRING = /"(?:[^"\\]|\\[\s\S])*"/.source;
// Permit whitespace and one extra layer of quoting before the report.
const QUOTED_JSON = /"(?=(?:\s|\\[rnt])*(?:\\"(?:\s|\\\\[rnt])*)?[\[{])(?:[^"\\]|\\[\s\S])*"/y;
const JSON_STRING_FIELD = new RegExp(`(?:(${JSON_STRING})(\\s*:\\s*))?(${JSON_STRING})`, "g");

// Learn from the same field boundaries that replacement sees after JSON.parse.
// In particular the t in a JSON tab must not become part of the next email.
// Keep escaped backslashes intact, including those in Windows paths.
function jsonLearningText(text: string): string {
  if (!/\\[rnt"]/.test(text)) return text;
  return mapJson(text, (_data, _offset, original) => mapJsonStrings(original, value => value, "learn"), undefined, "learn");
}

function mapJsonStrings(json: string, transform: (value: string, key?: string) => string,
  mode: "preserve" | "learn" = "preserve", levelsLeft = 2): string {
  const update = (encoded: string, key?: string) => {
    if (mode === "learn" && !/\\[rnt"]/.test(encoded)) return encoded;
    const value = JSON.parse(encoded) as string;
    // Nova can wrap a pasted JSON report in another JSON field. Read and
    // replace its cells at the same depth, keeping the outer string intact.
    const embedded = levelsLeft > 0 && /[{[]/.test(value) && (mode === "learn" || /\\[rnt]/.test(value));
    const updated = embedded
      ? mapJson(value, (_data, _offset, nested) => mapJsonStrings(nested, transform, mode, levelsLeft - 1),
        part => transform(part, key), mode)
      : transform(value, key);
    if (mode === "learn") {
      if (embedded) return '"' + updated + '"';
      return encoded.replace(/\\[\\rnt]/g, escape => escape === "\\t" ? "\t" : escape === "\\\\" ? escape : "\n");
    }
    return value === updated ? encoded : JSON.stringify(updated).replace(/[<>]/g, character => character === "<" ? "\\u003c" : "\\u003e");
  };
  return json.replace(JSON_STRING_FIELD, (_match, field: string | undefined, separator: string | undefined, value: string) =>
    field ? update(field) + separator + update(value, JSON.parse(field) as string) : update(value));
}

export class HostedRedactionResidueError extends Error {
  constructor(providerName?: string) {
    super("OpenAdminOS stopped this request: a value from an enabled redaction category was still in the text after replacement. " +
      `Nothing from this request was sent to ${providerName ?? "the model provider"}. ` +
      "Rephrase without that value, switch to a local model, or review the category in Settings > Privacy > Redaction.");
    this.name = "HostedRedactionResidueError";
  }
}

export interface RedactionSessionOptions {
  categories: RedactionCategories;
  providerName?: string;
  values?: readonly RedactionValue[] | (() => readonly RedactionValue[]);
  load?: () => RedactionEntry[];
  save?: (entries: RedactionEntry[]) => void;
  redactSecrets: (text: string) => string;
  disclosure?: RedactionDisclosure;
  tokenNamespace?: string;
  onReplacements?: (count: number) => void;
}

const EMPTY_VALUES: readonly RedactionValue[] = [];
type MatcherIndex = { known: Map<string, RedactionValue>; matchers: RegExp[] };

export class HostedRedactionSession {
  private entries = new Map<string, RedactionEntry>();
  private counts = new Map<Kind, number>();
  private changed = false;
  private loaded = false;
  private scripts = new Set<string>();
  private withheld = 0;
  private tenantIndex?: MatcherIndex & { values: readonly RedactionValue[]; labels: Set<string> };
  private threadIndex?: MatcherIndex & { entryCount: number; scriptCount: number };

  constructor(private readonly config: RedactionSessionOptions) {}

  private key(kind: Kind, value: string): string {
    return `${kind}:${canonical(value).toLowerCase()}`;
  }

  private add(value: string, kind: Kind): string {
    if (!this.config.categories[CATEGORY[kind]] || !value.trim()) return value;
    if (kind === "SCRIPT_BODY") {
      this.scripts.add(value);
      return value;
    }
    const decoded = canonical(value);
    if (this.config.redactSecrets(value) !== value || this.config.redactSecrets(decoded) !== decoded) {
      this.withheld++;
      return "[redacted-secret]";
    }
    const key = this.key(kind, value);
    const existing = this.entries.get(key);
    if (existing) return existing.token;
    const number = (this.counts.get(kind) ?? 0) + 1;
    this.counts.set(kind, number);
    const token = `${kind}_${this.config.tokenNamespace ?? ""}${number}`;
    this.entries.set(key, { kind, value, token });
    this.changed = true;
    return token;
  }

  private compiledMatchers(values: readonly RedactionValue[]): MatcherIndex {
    const known = new Map<string, RedactionValue>();
    for (const entry of values) {
      if (!this.config.categories[CATEGORY[entry.kind]] || entry.value.trim().length < 3) continue;
      for (const form of [...variants(entry.value), canonical(entry.value)]) {
        const key = form.toLowerCase();
        if (key) known.set(key, entry);
        // Unicode regex case folding can't match a multi-character expansion (İ → i + dot).
        if (key.length !== form.length) known.set(form, entry);
      }
    }
    const forms = [...known.keys()].sort((a, b) => b.length - a.length);
    const matchers: RegExp[] = [];
    for (let offset = 0; offset < forms.length; offset += 750) {
      matchers.push(new RegExp(bounds(matcherSource(forms.slice(offset, offset + 750))), "giu"));
    }
    return { known, matchers };
  }

  // A new name learned in a turn changes the thread's map, not the tenant
  // inventory. Only a new inventory snapshot needs its full set recompiled.
  private tenantMatchers(values: readonly RedactionValue[]) {
    if (this.tenantIndex?.values === values) return this.tenantIndex;
    const labels = new Set(values.map(entry => entry.value.toLowerCase()));
    return this.tenantIndex = { values, labels, ...this.compiledMatchers(values) };
  }

  private threadMatchers() {
    const entryCount = this.entries.size;
    const scriptCount = this.scripts.size;
    if (this.threadIndex?.entryCount === entryCount && this.threadIndex.scriptCount === scriptCount) return this.threadIndex;
    const scripts = [...this.scripts].map(value => ({ kind: "SCRIPT_BODY" as const, value }));
    return this.threadIndex = { entryCount, scriptCount, ...this.compiledMatchers([...scripts, ...this.entries.values()]) };
  }

  private loadEntries(): void {
    this.loaded = true;
    for (const entry of this.config.load?.() ?? []) {
      const key = this.key(entry.kind, entry.value);
      const existing = this.entries.get(key);
      if (existing && existing.value !== entry.value) this.threadIndex = undefined;
      this.entries.set(key, entry);
      const number = Number(entry.token.split("_").at(-1)?.slice(this.config.tokenNamespace?.length ?? 0));
      this.counts.set(entry.kind, Math.max(this.counts.get(entry.kind) ?? 0, number));
    }
  }

  prepare(options: LlmOptions, defaultSource = ""): LlmOptions {
    const withheldBefore = this.withheld;
    let replaced = 0;
    const secrets = (text: string) => {
      const redacted = this.config.redactSecrets(text);
      if (redacted !== text) {
        this.withheld++;
        if (this.config.onReplacements) {
          const markers = redacted.split("[redacted-secret]").length - text.split("[redacted-secret]").length;
          replaced += Math.max(0, markers - 1);
        }
      }
      return redacted;
    };
    this.loadEntries();
    const unmaskedFields = new Set<string>();
    // Learn structured and patterned values from both inputs before replacing either.
    const normalized = [options.prompt, options.system].map(text => text === undefined ? undefined : mapJson(text, (data, offset, original) => {
      const preceding = text.slice(Math.max(0, offset - 512), offset);
      const source = /<tenant_data source="([^"]*)"[^>]*>\s*$/.exec(preceding)?.[1] ?? "";
      const context = source || defaultSource || /(?:\b(?:users|groups|managedDevices|applications|servicePrincipals|deviceConfigurations|deviceCompliancePolicies|deviceHealthScripts|deviceManagementScripts|organization|namedLocations|conditionalAccess)\b)[^\n]*$/i.exec(preceding)?.[0] || "";
      const edited = JSON.stringify(structured(data, context, (value, kind) => {
        const replacement = this.add(value, kind);
        if (this.config.categories.users && replacement === value) unmaskedFields.add(canonical(value).toLowerCase());
        if (replacement !== value && replacement !== "[redacted-secret]") replaced++;
        return replacement;
      }, this.config.categories, () => { this.withheld++; }));
      return edited === JSON.stringify(data) ? original : edited.replace(/[<>]/g, character => character === "<" ? "\\u003c" : "\\u003e");
    }));
    if (this.config.categories.scripts) {
      for (let index = 0; index < normalized.length; index += 1) {
        normalized[index] = normalized[index]?.replace(/^```(?:powershell|pwsh|ps1|bash|sh|shell|zsh|cmd|bat)[^\S\n]*\r?\n([\s\S]*?)(?:^```[^\S\n]*$|(?![\s\S]))/gim,
          (_match, body: string) => {
            this.scripts.add(body);
            this.withheld++;
            return JSON.stringify(scriptSummary(body));
          });
      }
    }
    const names = new Map<string, string>();
    for (const text of normalized) {
      if (text === undefined) continue;
      const clean = jsonLearningText(this.config.redactSecrets(text));
      const decoded = canonical(clean);
      const payloads = decodedPayloads(decoded);
      for (const candidate of [decoded, ...payloads]) {
        for (const [kind, pattern, valid] of PATTERNS) {
          if (!this.config.categories[CATEGORY[kind]]) continue;
          for (const match of candidate.matchAll(pattern)) if (!valid || valid(match[0])) this.add(match[0], kind);
        }
      }
      if (this.config.categories.users) {
        // Learn names within a line or table row. Once learned, the same
        // name can also be masked when it wraps across a line break.
        const lines = nameRows(clean);
        const prose = nameQueryText(lines === clean ? decoded : canonical(lines)).replace(/ +/g, " ");
        for (const candidate of [prose, ...payloads]) {
          for (const name of personNames(candidate)) names.set(name.toLowerCase(), name);
        }
        // Keep the original spelling (e.g. decomposed accents) for matching and restoration.
        if (lines !== prose) for (const name of personNames(lines)) {
          const key = canonical(name).toLowerCase().replace(/ +/g, " ");
          if (!name.includes("  ")) names.set(key, name);
        }
      }
    }
    const cache = Object.values(this.config.categories).some(Boolean)
      ? typeof this.config.values === "function" ? this.config.values() : this.config.values ?? EMPTY_VALUES
      : EMPTY_VALUES;
    const tenant = this.tenantMatchers(cache);
    if (names.size) {
      // Structured and indexed identities have a stronger classification than a guess,
      // even when the admin switched their category off.
      for (const key of unmaskedFields) names.delete(key);
      for (const key of names.keys()) if (tenant.labels.has(key)) names.delete(key);
      for (const { value } of this.entries.values()) names.delete(value.toLowerCase());
      for (const value of names.values()) this.add(value, "USER");
    }
    const thread = this.threadMatchers();
    const matchers = [...tenant.matchers, ...thread.matchers];
    const lookup = (key: string) => thread.known.get(key) ?? tenant.known.get(key);
    const replace = (input: string) => {
      const text = secrets(input);
      const matches = matchers.flatMap(matcher => [...text.matchAll(matcher)].map(match => ({
        start: match.index, end: match.index + match[0].length, entry: lookup(match[0].toLowerCase()),
      })));
      const view = (this.config.categories.users || this.config.categories.groups) && decodedNameText(text);
      if (view) {
        for (const matcher of matchers) {
          for (const match of view.decoded.matchAll(matcher)) {
            const entry = lookup(match[0].toLowerCase());
            if ((entry?.kind !== "USER" && entry?.kind !== "GROUP") || !match[0].includes(" ")) continue;
            const span = view.span(match.index, match[0]);
            if (span) matches.push({ ...span, entry });
          }
        }
      }
      matches.sort((a, b) => a.start - b.start || b.end - a.end);
      let cursor = 0;
      let redacted = "";
      for (const { start, end, entry } of matches) {
        if (start < cursor) continue;
        if (!entry) throw new HostedRedactionResidueError(this.config.providerName);
        let replacement: string;
        if (entry.kind === "SCRIPT_BODY") {
          this.withheld++;
          replacement = "[withheld: script body]";
        } else {
          replacement = this.add(entry.value, entry.kind);
          if (replacement !== "[redacted-secret]") replaced++;
        }
        redacted += text.slice(cursor, start) + replacement;
        cursor = end;
      }
      return redacted + text.slice(cursor);
    };
    const check = (text: string) => {
      const decoded = canonical(text);
      const candidates = text === decoded ? [text] : [text, decoded];
      candidates.push(...decodedPayloads(decoded));
      for (const candidate of candidates) {
        if (matchers.some(matcher => {
          matcher.lastIndex = 0;
          return matcher.test(candidate);
        })) throw new HostedRedactionResidueError(this.config.providerName);
        for (const [kind, pattern, valid] of PATTERNS) {
          if (this.config.categories[CATEGORY[kind]] && [...candidate.matchAll(pattern)].some(match => !valid || valid(match[0]))) {
            throw new HostedRedactionResidueError(this.config.providerName);
          }
        }
        if (this.config.redactSecrets(candidate) !== candidate) throw new HostedRedactionResidueError(this.config.providerName);
        mapJson(candidate, (data, offset, original) => {
          const preceding = candidate.slice(Math.max(0, offset - 512), offset);
          const source = /<tenant_data source="([^"]*)"[^>]*>\s*$/.exec(preceding)?.[1] || defaultSource;
          structured(data, source, value => value, this.config.categories, () => {
            throw new HostedRedactionResidueError(this.config.providerName);
          });
          return original;
        });
      }
    };
    const redact = (text: string) => mapJson(text, (_data, _offset, original) => mapJsonStrings(original, replace), replace);
    const prompt = redact(normalized[0]!);
    const system = normalized[1] === undefined ? undefined : redact(normalized[1]);
    this.config.onReplacements?.(replaced + this.withheld - withheldBefore);
    check(prompt);
    if (system !== undefined) check(system);
    if (this.changed) {
      this.config.save?.([...this.entries.values()]);
      this.changed = false;
    }
    const disclosure = this.config.disclosure;
    if (disclosure) {
      const length = disclosure.calls.reduce((sum, call) => sum + call.prompt.length + (call.system?.length ?? 0), 0);
      if (length + prompt.length + (system?.length ?? 0) <= 256_000 && disclosure.calls.length < 50) {
        disclosure.calls.push({ prompt, ...(system !== undefined ? { system } : {}) });
        const sentTokens = new Set(jsonLearningText(prompt + "\n" + (system ?? "")).match(TOKEN));
        const retainedTokens = new Set(disclosure.replacements.map(entry => entry.token));
        for (const entry of this.entries.values()) {
          if (sentTokens.has(entry.token) && !retainedTokens.has(entry.token)) disclosure.replacements.push({ token: entry.token, value: entry.value });
        }
      } else disclosure.truncated = true;
      if (this.withheld) disclosure.withheld = this.withheld;
    }
    return { ...options, prompt, ...(system !== undefined ? { system } : {}) };
  }

  restore(text: string, streaming = false): string {
    if (!this.loaded) this.loadEntries();
    if (streaming) {
      const trailing = /\b[A-Z][A-Z_]*\d*$/.exec(text);
      if (trailing && [...this.entries.values()].some(entry => entry.token.startsWith(trailing[0]))) text = text.slice(0, trailing.index);
    }
    const values = new Map([...this.entries.values()].filter(entry => this.config.categories[CATEGORY[entry.kind]])
      .map(entry => [entry.token, entry.value]));
    const restore = (value: string) => value.replace(TOKEN, token => values.get(token) ?? token);
    if (!values.size) return text;
    // Escape restored values for tool JSON and structured agent outputs.
    return mapJson(text, (data, _offset, original) => {
      const tool = data !== null && typeof data === "object" ? (data as { tool?: unknown }).tool : undefined;
      const graphCall = tool === "graph_get" || tool === "microsoft_graph_get";
      return mapJsonStrings(original, (value, key) => {
        if (tool === "graph_get" ? key === "$filter" || key === "path" : graphCall && key === "relativeUrl") {
          return value.replace(TOKEN, token => {
            const real = values.get(token);
            if (real === undefined) return token;
            if (key === "relativeUrl") return encodeURIComponent(real.replace(/'/g, "''")).replace(/'/g, "%27");
            return key === "$filter" ? real.replace(/'/g, "''") : encodeURIComponent(real);
          });
        }
        return restore(value);
      }, "preserve", graphCall ? 0 : 2);
    }, restore);
  }
}

export function withHostedRedaction(base: RunLlmApi, session: HostedRedactionSession): RunLlmApi {
  return {
    get available() { return base.available; },
    get defaultModel() { return base.defaultModel; },
    get streamsIncrementally() { return base.streamsIncrementally; },
    get systemSuffix() { return base.systemSuffix; },
    ...(base.contextWindow ? { contextWindow: (model?: string) => base.contextWindow!(model) } : {}),
    ...(base.acceptsImages ? { acceptsImages: (model?: string) => base.acceptsImages!(model) } : {}),
    async complete(options) {
      const result = await base.complete(session.prepare(options));
      return options.preserveRedactionTokens ? result : { ...result, text: session.restore(result.text) };
    },
    async *stream(options) {
      let previous = "";
      for await (const chunk of base.stream(session.prepare(options))) {
        const accumulated = options.preserveRedactionTokens ? chunk.accumulated : session.restore(chunk.accumulated, !chunk.done);
        const delta = accumulated.startsWith(previous) ? accumulated.slice(previous.length) : accumulated;
        previous = accumulated;
        yield { ...chunk, accumulated, delta };
      }
    },
  };
}
