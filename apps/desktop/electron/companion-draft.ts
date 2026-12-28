import { randomUUID } from "node:crypto";
import { requireBoundedString } from "./save-text-file-args.js";

type Outcome = "placed" | "busy" | "unavailable";

/** Only the menu bar can offer a draft. Only the main window can take and acknowledge it.
 * The source keeps its text until Chat confirms placement, including on cold window startup. */
export class CompanionDraftHandoff {
  private pending?: {
    id: string;
    scope: string;
    content: string | null;
    resolve: (outcome: Outcome) => void;
  };

  constructor(
    private readonly currentScope: () => Promise<string | null>,
    private readonly openMain: (route: string) => Promise<void>,
  ) {}

  async open(scope: unknown, text: unknown): Promise<Outcome> {
    const content = requireBoundedString(text, "question", 20_000);
    if (typeof scope !== "string" || scope !== await this.currentScope()) return "unavailable";
    if (this.pending) return "busy";
    const id = randomUUID();
    return new Promise<Outcome>((resolve) => {
      const timer = setTimeout(() => this.close(id, "unavailable"), 60_000);
      this.pending = { id, scope, content, resolve: (outcome) => { clearTimeout(timer); resolve(outcome); } };
      void this.openMain(`/chat?companionDraft=${id}`).catch(() => this.close(id, "unavailable"));
    });
  }

  async take(id: unknown, scope: unknown): Promise<string | null> {
    const draft = this.pending;
    if (!draft || id !== draft.id || !draft.content) return null;
    const content = draft.content;
    draft.content = null;
    if (scope !== draft.scope || scope !== await this.currentScope().catch(() => null)) {
      this.close(draft.id, "unavailable");
      return null;
    }
    return this.pending === draft ? content : null;
  }

  finish(id: unknown, placed: unknown): void {
    if (this.pending?.content === null) this.close(id, placed === true ? "placed" : "busy");
  }

  cancel(): void {
    if (this.pending) this.close(this.pending.id, "unavailable");
  }

  private close(id: unknown, outcome: Outcome): void {
    if (!this.pending || this.pending.id !== id) return;
    this.pending.resolve(outcome);
    this.pending = undefined;
  }
}
