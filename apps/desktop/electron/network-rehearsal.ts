import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import type { RehearsalState } from "@openadminos/agent-sdk";

// A local relay fixture only. No transport, model, tenant, team or Office handles.
// The two authenticated sessions are selected by the relay, never by the sender.
const profiles = {
  alex: { organization: "Example", admin: "Alex", agent: "Inventory" },
  sam: { organization: "Example", admin: "Sam", agent: "Operations" },
};
type Session = keyof typeof profiles;
type Participant = typeof profiles[Session];
export const sampleRequest = {
  organization: "Example", sender: { ...profiles.alex }, recipient: { ...profiles.sam },
  conversation: "inventory-review", id: "question-1", kind: "read",
  content: "How many example devices are noncompliant?",
};
const matches = (claim: Participant, verified: Participant) =>
  claim.organization === verified.organization && claim.admin === verified.admin && claim.agent === verified.agent;
const hash = (values: unknown[]) => createHash("sha256").update(JSON.stringify(values)).digest("hex");
const binding = (message: typeof sampleRequest) => hash([
  message.organization, message.sender.admin, message.sender.agent, message.recipient.admin,
  message.recipient.agent, message.conversation, message.id,
]);
const contentDigest = (message: typeof sampleRequest) => hash([message.kind, message.content]);

/** Delivery and every local decision commit separately, including across two
 * desktop processes retrying the same envelope. A receipt is never a job. */
export class RehearsalRelay {
  private db: DatabaseSync;
  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA busy_timeout = 3000;
      CREATE TABLE IF NOT EXISTS revoked (peer TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS inbox (
        binding TEXT PRIMARY KEY, digest TEXT NOT NULL, content TEXT NOT NULL,
        acknowledged INTEGER NOT NULL DEFAULT 0, result TEXT, review TEXT
      );
      CREATE TABLE IF NOT EXISTS replies (binding TEXT PRIMARY KEY, content TEXT NOT NULL);
    `);
  }
  close() { this.db.close(); }

  private revoked() { return !!this.db.prepare("SELECT 1 FROM revoked WHERE peer = ?").get("alex"); }

  receive(from: Session, to: Session, message: typeof sampleRequest, loseAck = false) {
    const sender = profiles[from], recipient = profiles[to];
    if (this.revoked() || from !== "alex" || to !== "sam" || !matches(message.sender, sender) ||
        !matches(message.recipient, recipient) || sender.organization !== message.organization ||
        recipient.organization !== message.organization || !message.conversation || !message.id) {
      throw new Error("Unverified participants. Reset the example to reconnect both synthetic profiles.");
    }
    const key = binding(message), digest = contentDigest(message);
    const inserted = this.db.prepare("INSERT OR IGNORE INTO inbox (binding, digest, content) VALUES (?, ?, ?)")
      .run(key, digest, message.content).changes;
    if (this.db.prepare("SELECT digest FROM inbox WHERE binding = ?").get(key)?.digest !== digest) {
      throw new Error("The message ID already belongs to a different request. Use a new ID.");
    }
    if (!loseAck) this.db.prepare("UPDATE inbox SET acknowledged = 1 WHERE binding = ?").run(key);
    return { receipt: key, duplicate: !inserted };
  }

  action(action: unknown): RehearsalState {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const key = binding(sampleRequest);
      const read = () => this.db.prepare("SELECT * FROM inbox WHERE binding = ? AND digest = ?")
        .get(key, contentDigest(sampleRequest));
      const row = read();
      if (action === "reset") {
        this.db.exec("DELETE FROM inbox; DELETE FROM replies; DELETE FROM revoked;");
      } else if (action === "revoke") {
        this.db.prepare("INSERT OR IGNORE INTO revoked VALUES (?)").run("alex");
      } else if (action === "receive" || action === "lose-ack") {
        this.receive("alex", "sam", sampleRequest, action === "lose-ack");
      } else if (action !== "inspect") {
        if (this.revoked() || !row?.acknowledged) throw new Error("Acknowledge the request from a connected example peer first.");
        if (action === "run" && !row.result) {
          const inventory = ["compliant", "noncompliant", "noncompliant"];
          const count = inventory.filter(status => status === "noncompliant").length;
          this.db.prepare("UPDATE inbox SET result = ? WHERE binding = ?").run(`${count} of ${inventory.length} example devices are noncompliant.`, key);
        } else if (action === "review" && row.result && !row.review) {
          this.db.prepare("UPDATE inbox SET review = result WHERE binding = ?").run(key);
        } else if (action === "send" && row.review && row.review === row.result) {
          this.db.prepare("INSERT OR IGNORE INTO replies (binding, content) VALUES (?, ?)").run(key, row.review);
        } else throw new Error("This action is unavailable. Reopen the example and check its current step.");
      }
      const current = read();
      const state = {
        request: sampleRequest.content, received: !!current, revoked: this.revoked(), acknowledged: !!current?.acknowledged,
        ...(current?.result ? { result: String(current.result) } : {}),
        ...(current?.review ? { reviewedReply: String(current.review) } : {}),
        sent: !!this.db.prepare("SELECT 1 FROM replies WHERE binding = ?").get(key),
      };
      this.db.exec("COMMIT");
      return state;
    } catch (reason) {
      this.db.exec("ROLLBACK");
      throw reason;
    }
  }
}

export function rehearseLocally(path: string, action: unknown): RehearsalState {
  const relay = new RehearsalRelay(path);
  try { return relay.action(action); } finally { relay.close(); }
}
