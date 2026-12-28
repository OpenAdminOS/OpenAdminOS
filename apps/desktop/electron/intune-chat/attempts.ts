import { createHash } from "node:crypto";
import { grantedScopeSet, qualifyScope } from "@openadminos/agent-sdk";
import type {
  ChatAttemptSnapshot, IntuneChatStreamEvent, LiveChatAttempt, ProviderId,
  SendIntuneChatMessageInput, SendIntuneChatMessageResult,
} from "@openadminos/agent-sdk";
import type { ChatPersistedState, IntuneChatStreamOptions } from "./service.js";

function identity(state: ChatPersistedState, provider: ProviderId, endpoint: string | undefined): string {
  const tenant = state.tenants.find((row) => row.id === state.activeTenantId);
  return JSON.stringify([
    state.activeTenantId, tenant?.homeAccountId, tenant?.connectionId, tenant?.appRegistration?.clientId,
    // License discovery only changes access-denial copy. Authority comes from the connection and grants.
    tenant?.appRegistration?.authority,
    state.activeProviderId, state.activeModelByProviderId?.[state.activeProviderId],
    provider, state.activeModelByProviderId?.[provider], endpoint,
  ]);
}

function grants(state: ChatPersistedState) {
  const tenant = state.tenants.find((row) => row.id === state.activeTenantId);
  return tenant ? grantedScopeSet(tenant) : new Set<string>();
}

/** Another answer can add consent. The original turn keeps exactly its initial grants. */
export function chatAuthority(state: ChatPersistedState, provider: ProviderId, endpoint: string | undefined) {
  const binding = identity(state, provider, endpoint);
  const scopes = [...grants(state)].sort();
  return {
    // Only the fingerprint is persisted, never the account or permission list.
    fingerprint: createHash("sha256").update(JSON.stringify([binding, scopes])).digest("hex"),
    grantedScopes: scopes.map(qualifyScope),
    current(latest: ChatPersistedState, destination: string | undefined) {
      if (identity(latest, provider, destination) !== binding) return false;
      const available = grants(latest);
      return scopes.every(scope => available.has(scope));
    },
  };
}

interface Entry {
  owner: number;
  provider: ProviderId;
  controller: AbortController;
  invalidated?: boolean;
  conversationId?: string;
  view?: LiveChatAttempt;
  current: () => boolean;
  changed: (revision: number) => void;
}

// Limit concurrent model work across desktop windows. Never queue a question
// silently, especially when setup or consent may change before a slot opens.
const answersPerProvider = 2;

/** One registry in Electron main. A reload keeps the WebContents ID. No renderer owns a controller. */
export class ChatAttempts {
  private readonly entries = new Map<string, Entry>();
  private revision = 0;

  snapshot(owner: number): ChatAttemptSnapshot {
    return {
      revision: this.revision,
      attempts: [...this.entries.values()].flatMap((entry) =>
        entry.owner === owner && entry.view && entry.current() ? [entry.view] : []),
    };
  }

  cancel(owner: number, streamId: string): void {
    const entry = this.entries.get(streamId);
    if (!entry || entry.owner !== owner || !entry.current()) {
      throw new Error("This answer is no longer active in this window. Reopen the conversation to check its status.");
    }
    entry.controller.abort();
  }

  /** Called synchronously on a profile change, conversation removal, or reset. */
  invalidate(conversationId?: string, all = false): void {
    for (const entry of this.entries.values()) {
      if (entry.invalidated) continue;
      if (all || (conversationId ? entry.conversationId === conversationId : !entry.current())) {
        entry.invalidated = true;
        entry.current = () => false;
        entry.controller.abort();
        entry.view = undefined;
        entry.changed(++this.revision);
      }
    }
  }

  async start(
    owner: number, streamId: string, input: SendIntuneChatMessageInput,
    callbacks: {
      authority: ReturnType<typeof chatAuthority>;
      provider: ProviderId;
      current: () => boolean;
      changed: (revision: number) => void;
      emit: (event: IntuneChatStreamEvent) => void;
      run: (emit: (event: IntuneChatStreamEvent) => void, options: IntuneChatStreamOptions) => Promise<SendIntuneChatMessageResult>;
    },
  ): Promise<SendIntuneChatMessageResult> {
    if (this.entries.has(streamId)) throw new Error("This answer is already running. Check its conversation.");
    if (input.conversationId && [...this.entries.values()].some(entry => entry.conversationId === input.conversationId)) {
      throw new Error("An answer is already running in this conversation. Stop it or wait for the answer.");
    }
    if ([...this.entries.values()].filter(entry => entry.provider === callbacks.provider).length >= answersPerProvider) {
      throw new Error("Two answers are already running on this provider. Stop one or wait for it to finish, then send again.");
    }
    const entry: Entry = {
      owner, provider: callbacks.provider, conversationId: input.conversationId, controller: new AbortController(),
      current: callbacks.current, changed: callbacks.changed,
    };
    this.entries.set(streamId, entry);
    const assertCurrent = () => {
      if (!entry.current()) throw new Error("The organization, connection or model changed. Review the current settings and send the question again.");
    };
    try {
      assertCurrent();
      const result = await callbacks.run((event) => {
        if (!entry.current()) return;
        const view = entry.view;
        if (event.type === "started") {
          entry.conversationId = event.conversation.id;
          entry.view = {
            streamId, conversationId: event.conversation.id, tenantId: event.conversation.tenantId,
            userMessage: event.userMessage, assistantMessage: event.assistantMessage,
          };
        } else if (view && event.type === "status") {
          entry.view = { ...view, progress: { message: event.message, progressPercent: event.progressPercent ?? 0, steps: event.progressSteps ?? [] } };
        } else if (view && event.type === "steps") {
          entry.view = { ...view, assistantMessage: { ...view.assistantMessage, steps: event.steps } };
        } else if (view && event.type === "delta") {
          entry.view = { ...view, assistantMessage: { ...view.assistantMessage, content: event.content } };
        } else if ("result" in event) {
          entry.view = undefined;
        }
        callbacks.emit(event);
        if (view !== entry.view) entry.changed(++this.revision);
      }, {
        signal: entry.controller.signal,
        attempt: {
          id: streamId, authority: callbacks.authority.fingerprint,
          grantedScopes: callbacks.authority.grantedScopes, assertCurrent,
        },
      });
      assertCurrent();
      return result;
    } catch (error) {
      assertCurrent();
      throw error;
    } finally {
      this.entries.delete(streamId);
      if (entry.view) entry.changed(++this.revision);
    }
  }
}
