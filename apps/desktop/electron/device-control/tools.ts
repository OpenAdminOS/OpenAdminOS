import { z } from "zod";
import { CHAT_TABLE_ROW_CAP } from "../intune-chat/cache-table.js";
import { navigationAllowed, PORTAL_IDS } from "./portals.js";
import { DeviceControlRefusal } from "./refusal.js";
import { type DeviceControlSession } from "./session.js";
import {
  fencePortalOutput, missingElement, nodeRole, safeText, secretLike, secureField, type AxNode, type SnapshotState,
} from "./snapshot.js";

const elementId = z.number().int().positive().max(150);
const element = z.object({ elementId }).strict();
const query = z.object({ text: z.string().trim().min(1).max(200).optional(), role: z.string().trim().min(1).max(50).optional() }).strict();
export const openInput = z.object({ portal: z.enum(PORTAL_IDS), path: z.string().min(1).max(500).optional() }).strict();

type Tool = {
  description: string;
  inputSchema: z.ZodType;
  invoke(session: DeviceControlSession, input: unknown): Promise<string>;
};

export function invalidInput(): DeviceControlRefusal {
  return new DeviceControlRefusal("input", "The portal tool inputs are invalid. Use the fields and limits listed for this tool.");
}

function tool<S extends z.ZodType>(
  description: string,
  inputSchema: S,
  handler: (session: DeviceControlSession, input: z.output<S>) => Promise<string>,
): Tool {
  return {
    description, inputSchema,
    async invoke(session, input) {
      const parsed = inputSchema.safeParse(input);
      if (!parsed.success) throw invalidInput();
      return handler(session, parsed.data);
    },
  };
}

function send<T = unknown>(session: DeviceControlSession, method: string, params: Record<string, unknown> = {}) {
  const page = session.page;
  return page.transport.send<T>(method, params, page.sessionId);
}

async function currentElement(session: DeviceControlSession, id: number) {
  const snapshot = session.selectedSnapshot();
  const element = snapshot?.page.elements.find((entry) => entry.id === id);
  const node = snapshot?.elementNodes.get(id);
  if (!snapshot || !node || !element || !node.backendDOMNodeId) throw missingElement();
  session.setToolElement(element);
  await session.validateInput(snapshot);
  await unchangedElement(session, node);
  return { snapshot, element, node, backendNodeId: node.backendDOMNodeId };
}

function descendants(snapshot: SnapshotState, root: AxNode): AxNode[] {
  const nodes: AxNode[] = [];
  const visited = new Set([root.nodeId]);
  const pending = [...(root.childIds ?? [])].reverse();
  while (pending.length) {
    const id = pending.pop()!;
    if (visited.has(id)) continue;
    visited.add(id);
    const node = snapshot.nodes.get(id);
    if (!node) continue;
    nodes.push(node);
    for (const child of [...(node.childIds ?? [])].reverse()) pending.push(child);
  }
  return nodes;
}

async function unchangedElement(session: DeviceControlSession, expected: AxNode): Promise<void> {
  const { nodes } = await send<{ nodes: AxNode[] }>(session, "Accessibility.getFullAXTree");
  const live = nodes.find((node) => node.backendDOMNodeId === expected.backendDOMNodeId && !node.ignored);
  if (!live || nodeRole(live) !== nodeRole(expected) || live.name?.value !== expected.name?.value ||
      live.properties?.some(({ name, value }) => name === "disabled" && value.value === true)) {
    throw missingElement();
  }
}

async function click(session: DeviceControlSession, snapshot: SnapshotState, node: AxNode): Promise<void> {
  const backendNodeId = node.backendDOMNodeId;
  if (!backendNodeId) throw missingElement();
  await session.validateInput(snapshot);
  if (nodeRole(node) === "link") {
    const { node: domNode } = await send<{ node: { attributes?: string[] } }>(session, "DOM.describeNode", { backendNodeId });
    const attributes = domNode.attributes ?? [];
    const hrefIndex = attributes.findIndex((value, index) => index % 2 === 0 && value === "href");
    if (hrefIndex >= 0) {
      let url: URL | undefined;
      try { url = new URL(attributes[hrefIndex + 1]!, snapshot.url); } catch { /* Invalid link. */ }
      if (!url || !navigationAllowed(url.href, [session.portal])) {
        throw new DeviceControlRefusal("navigation", "This link leaves the approved portal. Choose a link within the managed portal.");
      }
    }
  }
  await send(session, "DOM.scrollIntoViewIfNeeded", { backendNodeId });
  const { model } = await send<{ model: { border: number[] } }>(session, "DOM.getBoxModel", { backendNodeId });
  const [x0, y0, x1, y1, x2, y2, x3, y3] = model.border as [number, number, number, number, number, number, number, number];
  const x = Math.round((x0 + x1 + x2 + x3) / 4);
  const y = Math.round((y0 + y1 + y2 + y3) / 4);
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw missingElement();
  const hit = await send<{ backendNodeId: number }>(session, "DOM.getNodeForLocation", {
    x, y, ignorePointerEventsNone: false,
  });
  if (hit.backendNodeId !== backendNodeId && !descendants(snapshot, node).some((child) => child.backendDOMNodeId === hit.backendNodeId)) {
    throw new DeviceControlRefusal("covered-element", "This portal element is covered or moved. Take a new snapshot or uncover it in the browser.");
  }
  await unchangedElement(session, node);
  await session.validateInput(snapshot);
  await send(session, "Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
  await send(session, "Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
}

function requireWrite(session: DeviceControlSession): void {
  if (session.mode === "read") {
    throw new DeviceControlRefusal("read-only", "Portal policy allows reads only. Ask IT to enable portal writes to use this tool.");
  }
}

function requireEditable(element: Awaited<ReturnType<typeof currentElement>>, roles: string[]): void {
  if (!roles.includes(element.element.role) || element.element.states.disabled === true || element.element.states.readonly === true) {
    throw new DeviceControlRefusal("element-type", "This element cannot be edited. Take a new snapshot and select an enabled field.");
  }
}

function secureFieldRefusal(): DeviceControlRefusal {
  return new DeviceControlRefusal("secure-field", "Enter passwords and verification codes yourself in the managed browser.");
}

async function requireNonSecure(session: DeviceControlSession, target: Awaited<ReturnType<typeof currentElement>>): Promise<void> {
  if (target.element.secure || await secureField(session.page, target.node)) throw secureFieldRefusal();
}

async function requireFocusedField(session: DeviceControlSession, backendNodeId: number): Promise<void> {
  const { nodes } = await send<{ nodes: AxNode[] }>(session, "Accessibility.getFullAXTree");
  const focused = nodes.filter((node) =>
    node.properties?.some(({ name, value }) => name === "focused" && value.value === true));
  const field = focused.find((node) => node.backendDOMNodeId === backendNodeId);
  if (!field || await secureField(session.page, field)) throw secureFieldRefusal();
}

async function writeAction(session: DeviceControlSession, snapshot: SnapshotState, work: () => Promise<void>): Promise<string> {
  await session.screenshot("before", snapshot);
  await work();
  try {
    await session.screenshot("after", snapshot);
  } catch {
    throw new DeviceControlRefusal("after-screenshot", "Input was sent, but the after screenshot could not be saved. Check the browser and the audit log before trying again.");
  }
  return fencePortalOutput({ outcome: "Input delivered. Any portal write requires review." });
}

function find(snapshot: SnapshotState, input: z.output<typeof query>) {
  const text = input.text?.toLowerCase();
  const role = input.role?.toLowerCase();
  return snapshot.page.elements.filter((entry) =>
    (!role || entry.role.toLowerCase() === role) &&
    (!text || entry.name.toLowerCase().includes(text) || String(entry.value ?? "").toLowerCase().includes(text)));
}

export const PORTAL_TOOLS = {
  portal_open: tool("Open an approved Microsoft admin portal. The optional path is relative to that portal.", openInput,
    async (session, input) => {
      await session.openPortal(input.portal, input.path);
      return fencePortalOutput({ portal: input.portal, outcome: "Take a portal snapshot after the page loads." });
    }),
  portal_snapshot: tool("Read the current portal accessibility snapshot.", z.object({}).strict(), async (session) =>
    fencePortalOutput((await session.snapshot()).page)),
  portal_find: tool("Find accessible elements by text or role.", query, async (session, input) =>
    fencePortalOutput(find(await session.snapshot(), input))),
  portal_navigate: tool("Activate an accessible link in the managed portal.", element, async (session, { elementId }) => {
    const target = await currentElement(session, elementId);
    if (target.element.role !== "link") {
      throw new DeviceControlRefusal("not-link", "Choose a link from the current snapshot to navigate.");
    }
    await session.confirmDestructive(target.element, target.snapshot, target.node, "portal_navigate");
    await click(session, target.snapshot, target.node);
    return fencePortalOutput({ outcome: "Link activated. Take a new snapshot." });
  }),
  portal_click: tool("Click an accessible element in the managed portal.", element, async (session, { elementId }) => {
    const target = await currentElement(session, elementId);
    await session.confirmDestructive(target.element, target.snapshot, target.node, "portal_click");
    return writeAction(session, target.snapshot, () => click(session, target.snapshot, target.node));
  }),
  portal_scroll: tool("Scroll the portal page or bring an accessible element into view.", z.object({
    direction: z.enum(["up", "down", "left", "right"]), elementId: elementId.optional(),
  }).strict(), async (session, input) => {
    const target = input.elementId === undefined ? undefined : await currentElement(session, input.elementId);
    await session.confirmGatewayInput("portal_scroll", target?.snapshot, target?.element, `Scroll ${input.direction}`);
    if (target) {
      await send(session, "DOM.scrollIntoViewIfNeeded", { backendNodeId: target.backendNodeId });
    }
    const model = target ? (await send<{ model: { border: number[] } }>(session, "DOM.getBoxModel", {
      backendNodeId: target.backendNodeId,
    })).model.border : undefined;
    const offsets = { up: [0, -450], down: [0, 450], left: [-450, 0], right: [450, 0] } as const;
    const [deltaX, deltaY] = offsets[input.direction];
    await session.requirePortalPage();
    if (target) await session.validateInput(target.snapshot);
    await send(session, "Input.dispatchMouseEvent", {
      type: "mouseWheel", x: model ? (model[0]! + model[4]!) / 2 : 40,
      y: model ? (model[1]! + model[5]!) / 2 : 80, deltaX, deltaY,
    });
    return fencePortalOutput({ outcome: "Portal scrolled. Take a new snapshot." });
  }),
  portal_wait_for: tool("Wait up to 20 seconds for a portal element.", query.extend({
    timeoutMs: z.number().int().min(1).max(20_000).default(5000),
  }), async (session, input) => {
    const deadline = session.clock.now() + input.timeoutMs;
    do {
      await session.requirePortalPage();
      const matches = find(await session.snapshot(), input);
      if (matches.length) return fencePortalOutput(matches);
      const remaining = deadline - session.clock.now();
      if (remaining <= 0) break;
      await new Promise<void>((resolve) => session.clock.schedule(resolve, Math.min(250, remaining)));
    } while (session.clock.now() < deadline);
    throw new DeviceControlRefusal("wait-timeout", "The portal element did not appear before the timeout. Check the current page or take a new snapshot.");
  }),
  portal_read_table: tool("Read rows from an accessible portal table.", element, async (session, { elementId }) => {
    const target = await currentElement(session, elementId);
    if (!["table", "grid", "treegrid"].includes(target.element.role)) {
      throw new DeviceControlRefusal("not-table", "Choose a table or grid from the current snapshot.");
    }
    const rows = descendants(target.snapshot, target.node).filter((node) => nodeRole(node) === "row");
    const result: string[][] = [];
    let size = 0;
    for (const row of rows.slice(0, CHAT_TABLE_ROW_CAP)) {
      const cells = (row.childIds ?? []).flatMap((id) => {
        const node = target.snapshot.nodes.get(id);
        if (!node || !["cell", "gridcell", "rowheader", "columnheader"].includes(nodeRole(node))) return [];
        const containsSecure = [node, ...descendants(target.snapshot, node)].some((child) => target.snapshot.secureNodes.has(child.nodeId));
        return [containsSecure ? "[redacted]" : target.snapshot.secureText(node.name?.value ?? node.value?.value)];
      });
      size += JSON.stringify(cells).length + 1;
      if (size > 11_000) break;
      result.push(cells);
    }
    return fencePortalOutput({ rows: result, truncated: result.length < rows.length });
  }),
  portal_highlight: tool("Highlight an element and return a note about it.", element.extend({
    note: z.string().trim().min(1).max(300),
  }), async (session, { elementId, note }) => {
    const target = await currentElement(session, elementId);
    if (target.element.secure) throw secureFieldRefusal();
    await session.confirmGatewayInput("portal_highlight", target.snapshot, target.element);
    await send(session, "DOM.enable");
    await send(session, "Overlay.enable");
    await send(session, "DOM.scrollIntoViewIfNeeded", { backendNodeId: target.backendNodeId });
    await session.validateInput(target.snapshot);
    await send(session, "Overlay.highlightNode", {
      backendNodeId: target.backendNodeId,
      highlightConfig: { borderColor: { r: 0, g: 100, b: 255, a: 1 }, showInfo: false },
    });
    session.clock.schedule(() => {
      void send(session, "Overlay.hideHighlight").catch(() => undefined);
    }, 4000);
    return fencePortalOutput({ element: target.element, note: safeText(note, 300) });
  }),
  portal_fill: tool("Replace text in an enabled, non-secure field.", element.extend({
    value: z.string().max(2000),
  }), async (session, { elementId, value }) => {
    requireWrite(session);
    const target = await currentElement(session, elementId);
    await requireNonSecure(session, target);
    requireEditable(target, ["textbox", "searchbox"]);
    if (secretLike(value)) {
      throw new DeviceControlRefusal("secret-value", "This text looks like a credential. Enter credentials yourself in the managed browser.");
    }
    await session.confirmGatewayInput("portal_fill", target.snapshot, target.element);
    return writeAction(session, target.snapshot, async () => {
      await session.validateInput(target.snapshot);
      await send(session, "DOM.focus", { backendNodeId: target.backendNodeId });
      await session.validateInput(target.snapshot);
      await requireFocusedField(session, target.backendNodeId);
      const modifiers = session.platform === "macos" ? 4 : 2;
      for (const type of ["rawKeyDown", "keyUp"]) {
        await send(session, "Input.dispatchKeyEvent", { type, key: "a", code: "KeyA", windowsVirtualKeyCode: 65, modifiers });
      }
      await requireFocusedField(session, target.backendNodeId);
      await session.validateInput(target.snapshot);
      if (value) await send(session, "Input.insertText", { text: value });
      else for (const type of ["rawKeyDown", "keyUp"]) {
        await send(session, "Input.dispatchKeyEvent", { type, key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 });
      }
    });
  }),
  portal_choose: tool("Select a visible option in an accessible list or combo box.", element.extend({
    option: z.string().trim().min(1).max(220),
  }), async (session, { elementId, option }) => {
    requireWrite(session);
    const target = await currentElement(session, elementId);
    await requireNonSecure(session, target);
    requireEditable(target, ["listbox", "combobox"]);
    const matches = descendants(target.snapshot, target.node).filter((node) => !node.ignored &&
      nodeRole(node) === "option" && node.name?.value === option &&
      !node.properties?.some(({ name, value }) => name === "disabled" && value.value === true));
    if (matches.length !== 1 || !matches[0]?.backendDOMNodeId) {
      throw new DeviceControlRefusal("option", "The option is missing or ambiguous. Open the list, take a snapshot and choose a unique option.");
    }
    await session.confirmGatewayInput("portal_choose", target.snapshot, target.element, safeText(option, 220));
    return writeAction(session, target.snapshot, () => click(session, target.snapshot, matches[0]!));
  }),
  portal_submit: tool("Activate the selected enabled submit button.", element, async (session, { elementId }) => {
    requireWrite(session);
    const target = await currentElement(session, elementId);
    requireEditable(target, ["button"]);
    await session.confirmDestructive(target.element, target.snapshot, target.node, "portal_submit");
    return writeAction(session, target.snapshot, () => click(session, target.snapshot, target.node));
  }),
} satisfies Record<string, Tool>;

const WRITE_PORTAL_TOOLS = new Set(["portal_navigate", "portal_click", "portal_fill", "portal_choose", "portal_submit"]);

export function portalToolAllowed(name: string, mode: "off" | "read" | "write"): boolean {
  return mode !== "off" && (mode === "write" || !WRITE_PORTAL_TOOLS.has(name));
}

export function portalToolDefinitions(mode: "off" | "read" | "write") {
  return Object.entries(PORTAL_TOOLS).flatMap(([name, { description, inputSchema }]) =>
    !portalToolAllowed(name, mode) ? [] : [{
      name,
      description: `${description} Use the portal only when the admin requests it or no Graph route exists.`,
      inputSchema,
    }],
  );
}
