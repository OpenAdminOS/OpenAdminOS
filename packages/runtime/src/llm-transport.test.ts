import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createLmStudioLlm } from "./llm-lm-studio.js";
import { IncompleteModelReplyError, llmErrorCode } from "./llm-errors.js";
import { createOllamaLlm } from "./llm-ollama.js";

describe("model clients with a host transport", () => {
  it("send their chat requests through the given fetch", async () => {
    const urls: string[] = [];
    const fetchImpl = (async (input: Parameters<typeof fetch>[0]) => {
      urls.push(String(input));
      throw new Error("refused by transport");
    }) as typeof fetch;
    await assert.rejects(createOllamaLlm({ refreshModelFamily: false, endpoint: "http://127.0.0.1:11434", defaultModel: "m", fetchImpl }).complete({ prompt: "x" }), /refused by transport/);
    await assert.rejects(createLmStudioLlm({ endpoint: "http://127.0.0.1:1234/v1", defaultModel: "m", fetchImpl }).complete({ prompt: "x" }), /refused by transport/);
    assert.deepEqual(urls, ["http://127.0.0.1:11434/api/chat", "http://127.0.0.1:1234/v1/chat/completions"]);
  });
});

/** A chat stream that sends one chunk and then stalls, erroring only when the request aborts. */
function stallingChat(firstLine: string): typeof fetch {
  return (async (_input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(`${firstLine}\n`));
        init?.signal?.addEventListener("abort", () => controller.error(new DOMException("This operation was aborted", "AbortError")), { once: true });
      },
    });
    return new Response(body, { status: 200 });
  }) as typeof fetch;
}

const ollamaLine = JSON.stringify({ model: "m", message: { content: "partial" }, done: false });
const lmStudioLine = `data: ${JSON.stringify({ model: "m", choices: [{ delta: { content: "partial" } }] })}`;

describe("OpenAI-compatible reply boundaries", () => {
  const client = (body: ConstructorParameters<typeof Response>[0]) => createLmStudioLlm({
    defaultModel: "m", fetchImpl: (async () => new Response(body)) as typeof fetch,
  });
  const stop = 'data: {"choices":[{"finish_reason":"stop","delta":{}}]}';
  const usage = 'data: {"choices":[],"usage":{"prompt_tokens":12,"completion_tokens":3}}';

  it("recognizes either terminal marker, including an unterminated last line, and preserves usage", async () => {
    for (const ending of [`${stop}\n\n${usage}`, `${usage}\n\ndata: [DONE]`, `${stop}\n\n${usage}\n\ndata: [DONE]\n\n`]) {
      const chunks = [];
      const body = `: keepalive\r\nevent: message\r\n${lmStudioLine}\r\n\r\n${ending}`;
      for await (const chunk of client(body).stream({ prompt: "x" })) chunks.push(chunk);
      assert.deepEqual(chunks.map(({ done, accumulated }) => [done, accumulated]), [[false, "partial"], [true, "partial"]]);
      assert.deepEqual(chunks.at(-1)?.tokenUsage, { promptTokens: 12, completionTokens: 3, totalTokens: 15 });
    }
  });

  it("never signals completion on malformed frames, an invalid ending, or a usage-only tail", async () => {
    for (const tail of [
      usage, 'data: {"choices":[]}', 'data: {"choices":[null]}', 'data: {"choices":[{"delta":42}]}',
      'data: {"choices":[{"delta":{"content":42}}]}', 'data: {"choices":[{"delta":{},"finish_reason":"unexpected"}]}',
      'data: {private-synthetic-data\n\ndata: [DONE]', `${stop}\n\n${lmStudioLine}\n\ndata: [DONE]`,
      `${stop}\n\ndata: {"choices":`,
    ]) {
      const completed: boolean[] = [];
      await assert.rejects(async () => {
        for await (const chunk of client(`${lmStudioLine}\n\n${tail}`).stream({ prompt: "x" })) completed.push(chunk.done);
      }, (error: unknown) => error instanceof IncompleteModelReplyError && !error.message.includes("private-synthetic-data"));
      assert.deepEqual(completed, [false]);
    }
    await assert.rejects(drain(client("data: [DONE]")), IncompleteModelReplyError);
    await assert.rejects(drain(client(Uint8Array.of(0xff))), IncompleteModelReplyError);
  });

  it("rejects malformed or explicitly unfinished JSON completions without quoting private text", async () => {
    const damaged = new TextEncoder().encode('{"choices":[{"message":{"content":"@"},"finish_reason":"stop"}]}');
    damaged[damaged.indexOf(64)] = 0xff;
    for (const body of [
      damaged, '{"private-synthetic-data":', '{"choices":[{"message":{"content":" "}}]}',
      ...[null, "content_filter", "tool_calls", "length"].map((finish_reason) => JSON.stringify({
        choices: [{ message: { content: "private-synthetic-data" }, finish_reason }],
      })),
    ]) {
      await assert.rejects(client(body).complete({ prompt: "x" }),
        (error: unknown) => error instanceof IncompleteModelReplyError && !error.message.includes("private-synthetic-data"));
    }
  });

  it("stops reading an open server connection as soon as the reply is rejected", async () => {
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      start(controller) { controller.enqueue(new TextEncoder().encode('data: {"choices":[{"finish_reason":"length"}]}\n\n')); },
      cancel() { cancelled = true; },
    });
    await assert.rejects(drain(client(body)), /output limit/);
    assert.equal(cancelled, true);
  });

  it("cancels a stalled host transport even if its body ignores the request signal", async () => {
    for (const mode of ["stream", "complete"]) {
      const controller = new AbortController();
      let cancelled = false;
      const body = new ReadableStream<Uint8Array>({
        pull() { controller.abort(); },
        cancel() { cancelled = true; },
      });
      const llm = client(body);
      const reading = mode === "stream" ? drain(llm, controller.signal) : llm.complete({ prompt: "x", signal: controller.signal });
      await assert.rejects(reading, (error: unknown) => llmErrorCode(error) === "model-cancelled");
      assert.equal(cancelled, true);
    }
  });
});

/** Reads a stream to its end, as the runtime does for every model step. */
async function drain(llm: { stream(options: { prompt: string; signal?: AbortSignal }): AsyncIterable<unknown> }, signal?: AbortSignal): Promise<void> {
  for await (const _chunk of llm.stream({ prompt: "x", ...(signal ? { signal } : {}) })) {
    // keep reading
  }
}

describe("model clients name a stalled stream", () => {
  for (const [label, create] of [
    ["Ollama", (fetchImpl: typeof fetch) => createOllamaLlm({ refreshModelFamily: false, endpoint: "http://127.0.0.1:11434", defaultModel: "m", timeoutMs: 50, fetchImpl })],
    ["LM Studio", (fetchImpl: typeof fetch) => createLmStudioLlm({ endpoint: "http://127.0.0.1:1234/v1", defaultModel: "m", timeoutMs: 50, fetchImpl })],
  ] as const) {
    it(`${label}: a timeout mid-stream is model-timeout, a caller stop is model-cancelled`, async () => {
      const line = label === "Ollama" ? ollamaLine : lmStudioLine;
      await assert.rejects(drain(create(stallingChat(line))), (error: unknown) => llmErrorCode(error) === "model-timeout" && /timed out after 50ms/.test((error as Error).message));
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10);
      try {
        const slow = label === "Ollama"
          ? createOllamaLlm({ refreshModelFamily: false, endpoint: "http://127.0.0.1:11434", defaultModel: "m", timeoutMs: 60_000, fetchImpl: stallingChat(line) })
          : createLmStudioLlm({ endpoint: "http://127.0.0.1:1234/v1", defaultModel: "m", timeoutMs: 60_000, fetchImpl: stallingChat(line) });
        await assert.rejects(drain(slow, controller.signal), (error: unknown) => llmErrorCode(error) === "model-cancelled");
      } finally {
        clearTimeout(timer);
      }
    });
  }
});

/** Error headers, then a body that never ends; `honoursAbort` errors it on abort, as fetch does. */
function stallingError(status: number, honoursAbort: boolean): typeof fetch {
  return (async (_input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("internal"));
        if (honoursAbort) init?.signal?.addEventListener("abort", () => controller.error(new DOMException("aborted", "AbortError")), { once: true });
      },
    });
    return new Response(body, { status });
  }) as typeof fetch;
}

describe("model clients bound an error response whose body stays open", () => {
  const clients = {
    Ollama: (fetchImpl: typeof fetch, timeoutMs: number) => createOllamaLlm({ refreshModelFamily: false, endpoint: "http://127.0.0.1:11434", defaultModel: "m", timeoutMs, fetchImpl }),
    "LM Studio": (fetchImpl: typeof fetch, timeoutMs: number) => createLmStudioLlm({ endpoint: "http://127.0.0.1:1234/v1", defaultModel: "m", timeoutMs, fetchImpl }),
  };
  for (const [label, create] of Object.entries(clients)) {
    for (const honoursAbort of [true, false]) {
      it(`${label}: a stalled HTTP 500 body ends as model-timeout or model-cancelled${honoursAbort ? "" : " even when the body ignores the abort"}`, async () => {
        await assert.rejects(drain(create(stallingError(500, honoursAbort), 50)), (error: unknown) => llmErrorCode(error) === "model-timeout");
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 10);
        try {
          await assert.rejects(drain(create(stallingError(500, honoursAbort), 60_000), controller.signal), (error: unknown) => llmErrorCode(error) === "model-cancelled");
        } finally {
          clearTimeout(timer);
        }
      });
    }
    it(`${label}: an error body that ends still gives the HTTP status`, async () => {
      const fetchImpl = (async () => new Response("broken", { status: 500 })) as typeof fetch;
      await assert.rejects(drain(create(fetchImpl, 5_000)), /responded with HTTP 500: broken/);
    });
  }
});
