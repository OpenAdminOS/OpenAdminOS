import assert from "node:assert/strict";
import { it } from "node:test";
import { CompanionDraftHandoff } from "./companion-draft.js";

const question = "Which users are in Finance?";
function start() {
  let scope = "tenant A";
  let resolve!: (route: string) => void;
  const opened = new Promise<string>(done => { resolve = done; });
  const handoff = new CompanionDraftHandoff(async () => {
    if (!scope) throw Error("Connection unavailable");
    return scope;
  }, async route => resolve(route));
  const result = handoff.open(scope, question);
  return { handoff, result, opened, change: (next = "tenant B") => { scope = next; } };
}

it("sends only an opaque reference through navigation and releases a draft exactly once", async () => {
  const { handoff, result, opened } = start();
  const route = await opened;
  assert.match(route, /^\/chat\?companionDraft=[a-f0-9-]{36}$/);
  const id = route.split("=")[1];
  assert.equal(await handoff.open("tenant A", "Another question"), "busy");
  assert.equal(await handoff.take("other", "tenant A"), null);
  const deliveries = await Promise.all([handoff.take(id, "tenant A"), handoff.take(id, "tenant A")]);
  assert.deepEqual(deliveries, [question, null]);
  handoff.finish(id, true);
  assert.equal(await result, "placed");
  assert.equal(await handoff.take(id, "tenant A"), null);
});

it("rejects a stale source, changed host context or mismatched recipient", async () => {
  const fresh = new CompanionDraftHandoff(async () => "tenant B", async () => assert.fail("stale draft opened"));
  assert.equal(await fresh.open("tenant A", question), "unavailable");
  await assert.rejects(fresh.open("tenant B", "a".repeat(20_001)), /too long/);
  for (const changeHost of [true, false]) {
    const { handoff, result, opened, change } = start();
    const id = (await opened).split("=")[1];
    if (changeHost) change();
    assert.equal(await handoff.take(id, changeHost ? "tenant A" : "tenant B"), null);
    assert.equal(await result, "unavailable");
  }
});

it("preserves the source when the receiver is busy, closes or fails to open", async () => {
  const failed = new CompanionDraftHandoff(async () => "tenant A", async () => { throw Error("Window closed"); });
  assert.equal(await failed.open("tenant A", question), "unavailable");
  for (const busy of [true, false]) {
    const { handoff, result, opened } = start();
    const id = (await opened).split("=")[1];
    if (busy) {
      await handoff.take(id, "tenant A");
      handoff.finish(id, false);
    } else handoff.cancel();
    assert.equal(await result, busy ? "busy" : "unavailable");
    assert.equal(await handoff.take(id, "tenant A"), null);
  }
});

it("releases the handoff if the connection can no longer be checked", async () => {
  const { handoff, result, opened, change } = start();
  const id = (await opened).split("=")[1];
  change("");
  assert.equal(await handoff.take(id, "tenant A"), null);
  assert.equal(await result, "unavailable");
});
