import { fenceTenantData } from "@openadminos/runtime";
import type { CdpTransport } from "./cdp/transport.js";
import { DeviceControlRefusal } from "./refusal.js";

export interface AxValue {
  value?: string | number | boolean;
}

export interface AxNode {
  nodeId: string;
  backendDOMNodeId?: number;
  ignored?: boolean;
  role?: AxValue;
  name?: AxValue;
  description?: AxValue;
  value?: AxValue;
  properties?: { name: string; value: AxValue }[];
  childIds?: string[];
}

export interface PortalElement {
  id: number;
  role: string;
  name: string;
  value?: AxValue["value"];
  states: Record<string, AxValue["value"]>;
  secure?: boolean;
}

export interface PortalSnapshot {
  title: string;
  url: string;
  elements: PortalElement[];
  truncated: boolean;
}

export interface SnapshotState {
  page: PortalSnapshot;
  url: string;
  nodes: Map<string, AxNode>;
  elementNodes: Map<number, AxNode>;
  secureNodes: Set<string>;
  secureText: (value: unknown) => string;
  screenshotSafe: boolean;
  accountText: string[];
}

const ROLES = new Set([
  "button", "link", "textbox", "searchbox", "combobox", "listbox", "option", "checkbox",
  "radio", "switch", "tab", "menuitem", "menuitemcheckbox", "menuitemradio", "treeitem",
  "slider", "spinbutton", "table", "grid", "treegrid", "row", "cell", "gridcell",
]);
const STATES = new Set(["disabled", "checked", "expanded", "focused", "selected", "readonly", "required"]);
const MAX_ELEMENTS = 150;
const MAX_RESULT_LENGTH = 11_000;
const SECURE_HINT = /password|passcode|one[\s_-]*time[\s_-]*(?:code|password)|\botp\b|(?:security|verification|authentication)[\s_-]*code/i;

export function secretLike(value: string): boolean {
  const normalized = value.normalize("NFKC").replace(/\p{Cf}/gu, "");
  return /(?:^|[^\w-])eyJ[\w-]+\.[\w-]+\.[\w-]+|-----BEGIN [^-]+-----|[\w-]{3,}~[\w.~_-]{20,}|(?:^|[^\w+/=-])[a-z\d+/\-_]{40,}={0,2}(?=$|[^\w+/=-])/i.test(normalized);
}

export function safeText(value: unknown, limit = 220): string {
  const text = typeof value === "string" ? value : "";
  return secretLike(text) ? "[redacted]" : text.slice(0, limit);
}

export function publicUrl(raw: string): string {
  try {
    const url = new URL(raw);
    return url.protocol === "https:" ? `${url.origin}${safeText(url.pathname, 500)}` : "";
  } catch {
    return "";
  }
}

export function nodeRole(node: AxNode): string {
  return String(node.role?.value ?? "");
}

export interface PortalPage {
  transport: CdpTransport;
  sessionId?: string;
}

export async function inspectPage({ transport, sessionId }: PortalPage): Promise<string> {
  const result = await transport.send<{ frameTree: { frame: { url: string; urlFragment?: string } } }>(
    "Page.getFrameTree", {}, sessionId,
  );
  const { url, urlFragment } = result.frameTree.frame;
  return urlFragment && !url.includes("#") ? url + urlFragment : url;
}

export async function secureField(page: PortalPage, node: AxNode): Promise<boolean> {
  const role = nodeRole(node);
  const editable = ["textbox", "searchbox", "combobox", "spinbutton"].includes(role) ||
    node.properties?.some(({ name }) => name === "editable");
  if (!editable) return false;
  if (SECURE_HINT.test(String(node.name?.value ?? "")) || !node.backendDOMNodeId) return true;
  try {
    const { node: domNode } = await page.transport.send<{ node: { attributes?: string[] } }>(
      "DOM.describeNode", { backendNodeId: node.backendDOMNodeId }, page.sessionId,
    );
    const attributes = domNode.attributes ?? [];
    for (let i = 0; i + 1 < attributes.length; i += 2) {
      if (/^(?:type|autocomplete|id|name|placeholder|aria-label)$/i.test(attributes[i]!) &&
          SECURE_HINT.test(attributes[i + 1]!)) return true;
    }
    return false;
  } catch {
    return true;
  }
}

export function accountDirectoryText(nodes: readonly AxNode[]): string[] {
  return nodes.flatMap((node) => {
    const name = node.name?.value;
    if (node.ignored || nodeRole(node) !== "button" || typeof name !== "string" ||
        !/\b(account|profile|directory|tenant|organization)\b/i.test(name)) return [];
    return [name, node.description?.value].filter((value): value is string => typeof value === "string")
      .map((value) => safeText(value, 500));
  });
}

export async function readSnapshot(page: PortalPage, rawUrl: string, signIn = false): Promise<SnapshotState> {
  const result: SnapshotState = {
    page: { title: signIn ? "Microsoft sign-in" : "", url: publicUrl(rawUrl), elements: [], truncated: false },
    url: rawUrl, nodes: new Map(), elementNodes: new Map(), secureNodes: new Set(), accountText: [],
    secureText: safeText, screenshotSafe: false,
  };
  if (signIn) return result;
  const { nodes } = await page.transport.send<{ nodes: AxNode[] }>("Accessibility.getFullAXTree", {}, page.sessionId);
  const editable = nodes.filter((node) => !node.ignored && (["textbox", "searchbox", "combobox", "spinbutton"].includes(nodeRole(node)) ||
    node.properties?.some(({ name }) => name === "editable")));
  const secureValues = new Set<string>();
  for (const [index, node] of editable.entries()) {
    if (index >= MAX_ELEMENTS || await secureField(page, node)) {
      result.secureNodes.add(node.nodeId);
      if (node.value?.value !== undefined && String(node.value.value)) secureValues.add(String(node.value.value));
    }
  }
  const redact = (value: unknown, limit = 220): string => {
    const text = typeof value === "string" ? value : String(value ?? "");
    for (const value of secureValues) {
      if (text.includes(value)) return "[redacted]";
    }
    return safeText(text, limit);
  };
  result.secureText = redact;
  result.screenshotSafe = result.secureNodes.size === 0;
  result.accountText = accountDirectoryText(nodes).map((text) => redact(text, 500));
  result.page.url = redact(result.page.url, 550);
  result.nodes = new Map(nodes.map((node) => [node.nodeId, node]));
  let size = 0;
  for (const node of nodes) {
    const role = nodeRole(node);
    if (role === "RootWebArea" && !result.page.title) result.page.title = redact(node.name?.value);
    if (node.ignored || !ROLES.has(role) || !node.backendDOMNodeId) continue;
    const secure = result.secureNodes.has(node.nodeId);
    if (result.page.elements.length >= MAX_ELEMENTS || size >= MAX_RESULT_LENGTH) {
      result.page.truncated = true;
      continue;
    }
    const element: PortalElement = {
      id: result.page.elements.length + 1,
      role: safeText(role),
      name: secure ? "Secure field" : redact(node.name?.value),
      states: Object.fromEntries((node.properties ?? []).filter(({ name }) => STATES.has(name)).map(({ name, value }) =>
        [name, typeof value.value === "string" ? safeText(value.value, 40) : value.value])),
      ...(secure ? { secure: true } : {
        value: typeof node.value?.value === "string" || secureValues.has(String(node.value?.value)) ? redact(node.value?.value) : node.value?.value,
      }),
    };
    const elementSize = JSON.stringify(element).length;
    if (size + elementSize > MAX_RESULT_LENGTH) {
      result.page.truncated = true;
      continue;
    }
    size += elementSize;
    result.page.elements.push(element);
    result.elementNodes.set(element.id, node);
  }
  return result;
}

export function fencePortalOutput(value: unknown): string {
  return fenceTenantData(value, "third-party:managed-portal");
}

export function missingElement(): DeviceControlRefusal {
  return new DeviceControlRefusal("element", "That element is unavailable. Take a new portal snapshot and use an element from it.");
}
