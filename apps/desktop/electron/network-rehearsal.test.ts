import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { RehearsalRelay, rehearseLocally, sampleRequest } from "./network-rehearsal.js";

test("losing an acknowledgement and reopening the relay keeps one receipt and makes no decision", t => {
  const dir = mkdtempSync(join(tmpdir(), "network-rehearsal-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "relay.db");
  const act = (action: string) => rehearseLocally(path, action);
  assert.throws(() => act("run"), /Acknowledge/);
  assert.equal(act("lose-ack").acknowledged, false);
  assert.throws(() => act("send"), /Acknowledge/);
  const retry = act("receive");
  assert.deepEqual(retry, { received: true, request: sampleRequest.content, acknowledged: true, sent: false, revoked: false });
  assert.deepEqual(act("receive"), retry);
  assert.throws(() => act("send"), /unavailable/);
  assert.equal(act("run").reviewedReply, undefined);
  assert.throws(() => act("send"), /unavailable/);
  const review = act("review");
  assert.equal(review.reviewedReply, review.result);
  assert.equal(review.sent, false);
  assert.equal(act("send").sent, true);
  assert.equal(act("send").sent, true);
  const db = new DatabaseSync(path);
  try {
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM inbox").get()?.n, 1);
    assert.deepEqual(db.prepare("SELECT content FROM replies").all().map(row => row.content), [review.reviewedReply]);
  } finally { db.close(); }
  act("reset");
  assert.equal(act("inspect").received, false);
});

test("both profiles, organization, message identity and content must agree before deduplication", t => {
  const relay = new RehearsalRelay(":memory:");
  t.after(() => relay.close());
  const first = relay.receive("alex", "sam", sampleRequest, true);
  const retry = relay.receive("alex", "sam", sampleRequest);
  assert.equal(first.receipt, retry.receipt);
  assert.equal(retry.duplicate, true);
  assert.throws(() => relay.receive("sam", "alex", sampleRequest), /Unverified/);
  for (const change of [{ organization: "Other" }, { sender: { ...sampleRequest.sender, admin: "Blake" } },
    { recipient: { ...sampleRequest.recipient, agent: "Another" } }]) {
    assert.throws(() => relay.receive("alex", "sam", { ...sampleRequest, ...change }), /Unverified/);
  }
  for (const change of [{ content: "Another request" }, { kind: "feedback" }]) {
    assert.throws(() => relay.receive("alex", "sam", { ...sampleRequest, ...change }), /different request/);
  }
  assert.notEqual(relay.receive("alex", "sam", { ...sampleRequest, conversation: "Other" }).receipt, retry.receipt);
  assert.notEqual(relay.receive("alex", "sam", { ...sampleRequest, id: "another" }).receipt, retry.receipt);
  relay.action("run");
  relay.action("review");
  relay.action("revoke");
  for (const action of ["receive", "run", "review", "send"]) assert.throws(() => relay.action(action));
  assert.equal(relay.action("inspect").sent, false);
});
