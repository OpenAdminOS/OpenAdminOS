import { getEventListeners, once } from "node:events";
import { createServer } from "node:http";
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  createAzureOpenAiLlm,
  probeAzureOpenAi,
} from "./llm-azure-openai.js";

const azure = {
  endpoint: "https://example.openai.azure.com",
  deployment: "o4-mini",
  apiVersion: "2024-10-21",
  apiKey: "test-key",
};

describe("createAzureOpenAiLlm", () => {
  it("posts chat completions to the Azure deployment URL with api-key auth", async () => {
    let capturedUrl = "";
    let capturedBody: Record<string, unknown> | undefined;
    const bodies: string[] = [];
    let capturedApiKey: string | null = null;

    await withFetch(async (input, init) => {
      capturedUrl = String(input);
      bodies.push(String(init?.body));
      capturedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      capturedApiKey = new Headers(init?.headers).get("api-key");
      return jsonResponse({
        choices: [{ message: { content: "OK" } }],
        usage: { prompt_tokens: 2, completion_tokens: 1, total_tokens: 3 },
      });
    }, async () => {
      const llm = createAzureOpenAiLlm({
        endpoint: "https://contoso.openai.azure.com/",
        deployment: "gpt-4o-mini-prod",
        apiVersion: "2024-10-21",
        apiKey: "secret-key",
      });

      const options = {
        system: "System text",
        prompt: "User text",
        temperature: 0.2,
        maxTokens: 12,
      };
      const completion = await llm.complete(options);
      await llm.complete({ ...options, images: [] });
      assert.equal(await llm.acceptsImages?.(), false);
      assert.equal(bodies[0], bodies[1]);

      assert.equal(
        capturedUrl,
        "https://contoso.openai.azure.com/openai/deployments/gpt-4o-mini-prod/chat/completions?api-version=2024-10-21",
      );
      assert.equal(capturedApiKey, "secret-key");
      assert.equal(capturedBody?.stream, false);
      assert.equal(capturedBody?.temperature, 0.2);
      assert.equal(capturedBody?.max_tokens, 12);
      assert.equal(capturedBody?.model, undefined);
      assert.deepEqual(capturedBody?.messages, [
        { role: "system", content: "System text" },
        { role: "user", content: "User text" },
      ]);
      assert.equal(completion.text, "OK");
      assert.equal(completion.model, "gpt-4o-mini-prod");
      assert.deepEqual(completion.tokenUsage, {
        promptTokens: 2,
        completionTokens: 1,
        totalTokens: 3,
      });
    });
  });

  it("parses Azure chat-completion SSE chunks", async () => {
    await withFetch(async () => {
      const encoder = new TextEncoder();
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(
            encoder.encode(
              'data: {"choices":[{"delta":{"content":"O"}}]}\n\n',
            ),
          );
          controller.enqueue(
            encoder.encode(
              'data: {"choices":[{"delta":{"content":"K"}}],"usage":{"prompt_tokens":2,"completion_tokens":1,"total_tokens":3}}\n\n',
            ),
          );
          controller.enqueue(encoder.encode("data: [DONE]\n\n"));
          controller.close();
        },
      });
      return new Response(body, {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      });
    }, async () => {
      const llm = createAzureOpenAiLlm({
        endpoint: "https://contoso.openai.azure.com",
        deployment: "gpt-4o-mini-prod",
        apiVersion: "2024-10-21",
        apiKey: "secret-key",
      });
      const chunks = [];
      for await (const chunk of llm.stream({ prompt: "Reply OK" })) {
        chunks.push(chunk);
      }

      assert.equal(chunks.at(0)?.delta, "O");
      assert.equal(chunks.at(1)?.accumulated, "OK");
      assert.equal(chunks.at(-1)?.done, true);
      assert.equal(chunks.at(-1)?.model, "gpt-4o-mini-prod");
      assert.deepEqual(chunks.at(-1)?.tokenUsage, {
        promptTokens: 2,
        completionTokens: 1,
        totalTokens: 3,
      });
    });
  });

  it("sends images as user content parts for a known deployment model", async () => {
    const config = {
      endpoint: "https://example.openai.azure.com",
      deployment: "gpt-4o-mini",
      apiVersion: "2024-10-21",
      apiKey: "test-key",
    };
    const bodies: Record<string, unknown>[] = [];
    await withFetch(async (_url, init) => {
      assert.equal(init?.redirect, "error");
      const body = JSON.parse(String(init?.body));
      bodies.push(body);
      return body.stream
        ? new Response('data: {"choices":[{"delta":{"content":"OK"}}]}\n\ndata: [DONE]\n\n')
        : jsonResponse({ choices: [{ message: { content: "OK" } }] });
    }, async () => {
      const input = {
        system: "Only supplied evidence.",
        prompt: "Describe the images.",
        images: [
          { mimeType: "image/png", base64: "c2FtcGxl" },
          { mimeType: "image/png", base64: "c2Vjb25k" },
        ] as const,
        maxTokens: 64,
        temperature: 0.2,
      };
      const llm = createAzureOpenAiLlm(config);
      assert.equal(await llm.acceptsImages?.(), true);
      assert.equal(await llm.acceptsImages?.("gpt-4.1"), false);
      assert.equal((await llm.complete(input)).text, "OK");
      const reasoning = createAzureOpenAiLlm({ ...config, deployment: "o4-mini-2025-04-16" });
      assert.equal(await reasoning.acceptsImages?.(), true);
      for await (const _chunk of reasoning.stream(input)) {}
      const messages = [
        { role: "system", content: input.system },
        { role: "user", content: [
          { type: "text", text: input.prompt },
          { type: "image_url", image_url: { url: "data:image/png;base64,c2FtcGxl" } },
          { type: "image_url", image_url: { url: "data:image/png;base64,c2Vjb25k" } },
        ] },
      ];
      assert.deepEqual(bodies, [
        { messages, stream: false, temperature: 0.2, max_tokens: 64 },
        { messages, stream: true, max_completion_tokens: 64 },
      ]);
    });
  });

  it("learns an alias's actual base model from the deployment response", async () => {
    await withFetch(async () => jsonResponse({
      model: "gpt-4.1-2025-04-14", choices: [{ message: { content: "OK" } }],
    }), async () => {
      const llm = createAzureOpenAiLlm({
        endpoint: "https://example.openai.azure.com", deployment: "custom-alias",
        apiVersion: "2024-10-21", apiKey: "test-key",
      });
      assert.equal(await llm.acceptsImages?.(), false);
      await assert.rejects(llm.complete({
        prompt: "Describe the image.", images: [{ mimeType: "image/png", base64: "c2FtcGxl" }],
      }), /image input is unavailable/i);
      await llm.complete({ prompt: "Hello" });
      assert.equal(await llm.acceptsImages?.(), true);
    });
  });

  it("uses reasoning parameters for text and streaming independently of image input", async () => {
    const bodies: Record<string, unknown>[] = [];
    await withFetch(async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      bodies.push(body);
      return body.stream
        ? new Response('data: {"choices":[{"delta":{"content":"OK"}}]}\n\ndata: [DONE]\n\n')
        : jsonResponse({ choices: [{ message: { content: "OK" } }] });
    }, async () => {
      for (const deployment of ["o4-mini", "o3-2025-04-16", "gpt-5", "gpt-5-mini", "gpt-5-nano-2025-08-07"]) {
        const llm = createAzureOpenAiLlm({ ...azure, deployment });
        const input = { prompt: "Hello", temperature: 0.1, maxTokens: 400 };
        await llm.complete(input);
        for await (const _chunk of llm.stream({ ...input, images: [] })) {}
        const expected = { messages: [{ role: "user", content: "Hello" }], max_completion_tokens: 400 };
        assert.deepEqual(bodies.splice(0), [
          { ...expected, stream: false }, { ...expected, stream: true },
        ]);
      }
    });
  });

  it("uses a reasoning model reported for a deployment alias on subsequent requests", async () => {
    const bodies: Record<string, unknown>[] = [];
    await withFetch(async (_url, init) => {
      bodies.push(JSON.parse(String(init?.body)));
      return jsonResponse({ model: "o4-mini-2025-04-16", choices: [{ message: { content: "OK" } }] });
    }, async () => {
      const llm = createAzureOpenAiLlm({ ...azure, deployment: "my-alias" });
      await llm.complete({ prompt: "Hello" });
      assert.equal(await llm.acceptsImages?.(), true);
      await llm.complete({ prompt: "Hello", temperature: 0.1, maxTokens: 500 });
      assert.deepEqual(bodies[1], {
        messages: [{ role: "user", content: "Hello" }], stream: false, max_completion_tokens: 500,
      });
    });
  });

  it("keeps the deadline active through JSON, HTTP error and SSE bodies", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const caller = new AbortController();
    const llm = createAzureOpenAiLlm({ ...azure, timeoutMs: 200 });
    for (const kind of ["success", "error", "stream"]) {
      await withFetch(async () => new Response(new ReadableStream<Uint8Array>({
        pull(controller) {
          t.mock.timers.tick(201);
          controller.close();
        },
      }, { highWaterMark: 0 }), { status: kind === "error" ? 502 : 200 }), async () => {
        const opts = { prompt: "Hello", signal: caller.signal };
        await assert.rejects(
          kind === "stream" ? llm.stream(opts)[Symbol.asyncIterator]().next() : llm.complete(opts),
          { code: "model-timeout", message: /timed out after 200ms/ },
        );
        assert.equal(getEventListeners(caller.signal, "abort").length, 0);
      });
    }
  });

  it("stops a live response after its first token and closes the socket on early return", { timeout: 10_000 }, async (t) => {
    const closed: Promise<unknown>[] = [];
    const server = createServer((_req, res) => {
      closed.push(once(res, "close"));
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write('data: {"choices":[{"delta":{"content":"O"}}]}\n\n');
    });
    t.after(() => { server.closeAllConnections(); server.close(); });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const llm = createAzureOpenAiLlm({ ...azure, endpoint: `http://127.0.0.1:${address.port}` });
    for (const stop of ["abort", "return"]) {
      const caller = new AbortController();
      const stream = llm.stream({ prompt: "Hello", signal: caller.signal })[Symbol.asyncIterator]();
      assert.equal((await stream.next()).value.delta, "O");
      if (stop === "abort") {
        caller.abort();
        await assert.rejects(stream.next(), { code: "model-cancelled", message: /stopped by user/ });
      } else {
        await stream.return?.();
      }
      await closed.at(-1);
      assert.equal(getEventListeners(caller.signal, "abort").length, 0);
    }
  });

  it("stops even when the remaining events are buffered with the first token", async () => {
    const body = 'data: {"choices":[{"delta":{"content":"O"}}]}\n\ndata: [DONE]\n\n';
    await withFetch(async () => new Response(body), async () => {
      const caller = new AbortController();
      const stream = createAzureOpenAiLlm(azure).stream({ prompt: "Hello", signal: caller.signal })[Symbol.asyncIterator]();
      assert.equal((await stream.next()).value.delta, "O");
      caller.abort();
      await assert.rejects(stream.next(), { code: "model-cancelled" });
    });
  });

  it("maps Azure auth and deployment errors to admin-facing messages", async () => {
    await withFetch(async () => new Response("unauthorized", { status: 401 }), async () => {
      const llm = createAzureOpenAiLlm({
        endpoint: "https://contoso.openai.azure.com",
        deployment: "gpt-4o-mini-prod",
        apiVersion: "2024-10-21",
        apiKey: "bad-key",
      });
      await assert.rejects(() => llm.complete({ prompt: "test" }), {
        message: "Azure OpenAI rejected the key.",
      });
    });

    await withFetch(async () => new Response("missing", { status: 404 }), async () => {
      const llm = createAzureOpenAiLlm({
        endpoint: "https://contoso.openai.azure.com",
        deployment: "missing-deployment",
        apiVersion: "2024-10-21",
        apiKey: "secret-key",
      });
      await assert.rejects(() => llm.complete({ prompt: "test" }), {
        message: "Deployment not found — check the deployment name and endpoint.",
      });
    });
  });

  it("maps network failures to the endpoint host", async () => {
    await withFetch(async () => {
      throw new TypeError("fetch failed");
    }, async () => {
      const llm = createAzureOpenAiLlm({
        endpoint: "https://contoso.openai.azure.com",
        deployment: "gpt-4o-mini-prod",
        apiVersion: "2024-10-21",
        apiKey: "secret-key",
      });

      await assert.rejects(() => llm.complete({ prompt: "test" }), {
        message: "Could not reach contoso.openai.azure.com.",
      });
    });
  });
});

describe("probeAzureOpenAi", () => {
  it("budgets for reasoning on a named model and fails if there is no visible reply", async () => {
    const config = { ...azure, deployment: "my-alias", defaultModel: "o3" };
    const bodies: Record<string, unknown>[] = [];
    await withFetch(async (_url, init) => {
      bodies.push(JSON.parse(String(init?.body)));
      return jsonResponse({ choices: [{ message: { content: bodies.length === 1 ? "OK" : "  " } }] });
    }, async () => {
      assert.equal((await probeAzureOpenAi(config)).ready, true);
      const empty = await probeAzureOpenAi(azure);
      assert.equal(empty.ready, false);
      assert.match(empty.detail, /no content/);
      for (const body of bodies) {
        assert.equal(body.max_completion_tokens, 256);
        assert.equal("max_tokens" in body, false);
        assert.equal("temperature" in body, false);
      }
    });
  });

  it("runs a one-token chat completion probe", async () => {
    let capturedBody: Record<string, unknown> | undefined;
    await withFetch(async (_input, init) => {
      capturedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return jsonResponse({
        choices: [{ message: { content: "OK" } }],
      });
    }, async () => {
      const probe = await probeAzureOpenAi({
        endpoint: "https://contoso.openai.azure.com",
        deployment: "gpt-4o-mini-prod",
        apiVersion: "2024-10-21",
        apiKey: "secret-key",
      });

      assert.equal(probe.ready, true);
      assert.equal(probe.status, "connected");
      assert.equal(probe.model, "gpt-4o-mini-prod");
      assert.equal(capturedBody?.max_tokens, 1);
    });
  });
});

async function withFetch(
  fetchImpl: typeof fetch,
  run: () => Promise<void>,
): Promise<void> {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = fetchImpl;
  try {
    await run();
  } finally {
    globalThis.fetch = originalFetch;
  }
}

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}
