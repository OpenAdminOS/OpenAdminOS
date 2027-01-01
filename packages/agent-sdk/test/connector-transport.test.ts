import assert from "node:assert/strict";
import test from "node:test";
import { connectorFailedToConnect } from "../src/connector-transport.js";

const failed = (cause: unknown) => new TypeError("fetch failed", { cause });

test("DNS, refused connections and explicit connection timeouts identify unsent requests", () => {
  for (const code of ["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "ENETUNREACH", "EHOSTUNREACH", "UND_ERR_CONNECT_TIMEOUT"]) {
    assert.equal(connectorFailedToConnect(failed({ code })), true, code);
  }
  const allFailed = new AggregateError([
    { code: "ETIMEDOUT", syscall: "connect" },
    failed({ code: "ECONNREFUSED", syscall: "connect" }),
  ]);
  assert.equal(connectorFailedToConnect(failed(allFailed)), true);
});

test("a copied aggregate timeout code is safe only when every address failed to connect", () => {
  const timeout = { code: "ETIMEDOUT", syscall: "connect" };
  const refused = { code: "ECONNREFUSED", syscall: "connect" };
  for (const [errors, retry] of [
    [[timeout, refused], true],
    [[timeout, timeout], true],
    [[], false],
    [[timeout, { code: "ECONNRESET" }], false],
    [[timeout, { code: "ETIMEDOUT" }], false],
    [[timeout, { code: "ETIMEDOUT", syscall: "read" }], false],
    [[timeout, new Error("unknown")], false],
  ] as const) {
    const aggregate = Object.assign(new AggregateError(errors), { code: "ETIMEDOUT" });
    assert.equal(connectorFailedToConnect(aggregate), retry);
    assert.equal(connectorFailedToConnect(failed({ code: "UND_ERR_CONNECT_TIMEOUT", cause: aggregate })), retry);
  }
});

test("resets, generic timeouts and mixed or unknown causes leave the send outcome uncertain", () => {
  const refused = { code: "ECONNREFUSED" };
  const reset = { code: "ECONNRESET" };
  const cyclic: Error = failed(null);
  cyclic.cause = cyclic;
  for (const cause of [
    reset, { code: "ETIMEDOUT" }, { code: "ETIMEDOUT", syscall: "read" },
    { code: "ETIMEDOUT", cause: refused }, { code: "ETIMEDOUT", errors: refused },
    { code: "UND_ERR_HEADERS_TIMEOUT" }, { code: "UND_ERR_BODY_TIMEOUT" },
    { ...refused, cause: reset }, { ...reset, cause: refused }, { name: "AbortError", cause: refused },
    new Error("connect ECONNREFUSED"), new AggregateError([]), cyclic,
    Object.assign(new AggregateError([refused, reset]), refused),
    new AggregateError([refused, new Error("unknown")]),
  ]) {
    assert.equal(connectorFailedToConnect(failed(cause)), false);
  }
});
