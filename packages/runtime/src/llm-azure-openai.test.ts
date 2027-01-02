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
        { messages, stream: true, max_completion_tokens: 1_024 + 64 },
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
        const expected = { messages: [{ role: "user", content: "Hello" }], max_completion_tokens: 1_024 + 400 };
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
        messages: [{ role: "user", content: "Hello" }], stream: false, max_completion_tokens: 1_024 + 500,
      });
    });
  });

  it("negotiates an unknown deployment once for short answers, streams and the capped probe", async (t) => {
    const bodies: Record<string, unknown>[] = [];
    const server = createServer(async (req, res) => {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const body = JSON.parse(raw);
      bodies.push(body);
      if ("max_tokens" in body) {
        res.writeHead(400, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: {
          code: "unsupported_parameter", param: "max_tokens",
          message: "Unsupported parameter: 'max_tokens' is not supported with this model. Use 'max_completion_tokens' instead.",
        } }));
        return;
      }
      // The hidden tokens alone exceed both Nova's classification budget
      // and the stale guest agent's single-sentence answer budget.
      const content = body.max_completion_tokens > 128 ? "OK" : "";
      const usage = { completion_tokens: 129, prompt_tokens: 3, total_tokens: 132 };
      const choice = body.stream ? { delta: { content } } : { message: { content } };
      const payload = JSON.stringify({ model: "prod-chat", choices: [choice], usage });
      res.writeHead(200, { "content-type": body.stream ? "text/event-stream" : "application/json" });
      res.end(body.stream ? `data: ${payload}\n\ndata: [DONE]\n\n` : payload);
    });
    t.after(() => { server.closeAllConnections(); server.close(); });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const config = { ...azure, endpoint: `http://127.0.0.1:${address.port}`, deployment: "prod-chat" };
    assert.equal((await probeAzureOpenAi(config)).ready, true);
    assert.deepEqual(bodies.map((body) => [body.max_tokens, body.max_completion_tokens]), [
      [1, undefined], [undefined, 256],
    ]);
    for (const streamFirst of [true, false]) {
      bodies.length = 0;
      const llm = createAzureOpenAiLlm(config);
      const opts = { prompt: "Reply OK", temperature: 0 };
      for (const stream of [streamFirst, !streamFirst]) {
        if (stream) {
          const chunks = [];
          for await (const chunk of llm.stream({ ...opts, maxTokens: 80 })) chunks.push(chunk);
          assert.equal(chunks.at(-1)?.accumulated, "OK");
          assert.equal(chunks.at(-1)?.tokenUsage?.completionTokens, 129);
        } else {
          const answer = await llm.complete({ ...opts, maxTokens: 12 });
          assert.equal(answer.text, "OK");
          assert.equal(answer.tokenUsage?.completionTokens, 129);
        }
      }
      assert.equal(bodies.length, 3);
      assert.equal(bodies[0].max_tokens, streamFirst ? 80 : 12);
      assert.equal(bodies[0].stream, streamFirst);
      assert.equal(bodies[1].stream, streamFirst);
      assert.equal(bodies[2].stream, !streamFirst);
      for (const body of bodies.slice(1)) {
        assert.deepEqual(body.messages, bodies[0].messages);
        assert.equal(body.max_completion_tokens, 1_024 + (body.stream ? 80 : 12));
        assert.equal("max_tokens" in body || "temperature" in body, false);
      }
      assert.equal(await llm.acceptsImages?.(), false);
    }
  });

  it("only retries an explicit max_tokens parameter rejection on an unknown model, once", async () => {
    const unsupported = { message: "Unsupported parameter: 'max_tokens' is not supported with this model." };
    for (const { status, error, calls, deployment = "alias", maxTokens = 80 } of [
      { status: 400, error: unsupported, calls: 2 },
      { status: 400, error: { message: "The parameter 'max_tokens' is not supported" }, calls: 2 },
      { status: 400, error: { param: "max_tokens", code: "unsupported_parameter" }, calls: 2 },
      { status: 400, error: { message: "Invalid max_tokens value." }, calls: 1 },
      { status: 400, error: { param: "temperature", code: "unsupported_parameter" }, calls: 1 },
      { status: 400, error: unsupported, calls: 1, deployment: "gpt-4o" },
      { status: 400, error: unsupported, calls: 1, maxTokens: null },
      { status: 429, error: unsupported, calls: 1 },
      { status: 500, error: unsupported, calls: 1 },
      { status: 200, error: unsupported, calls: 1 },
    ]) {
      let posts = 0;
      await withFetch(async () => {
        posts++;
        return Response.json({ error }, { status });
      }, async () => {
        const llm = createAzureOpenAiLlm({ ...azure, deployment });
        await assert.rejects(llm.complete({ prompt: "Hello", ...(maxTokens ? { maxTokens } : {}) }), /Azure OpenAI/);
        assert.equal(posts, calls);
      });
    }
  });

  it("never resends a stream that started before a parameter error", async () => {
    let calls = 0;
    await withFetch(async () => {
      calls++;
      return new Response([
        'data: {"choices":[{"delta":{"content":"O"}}]}',
        'data: {"error":{"message":"max_tokens unsupported"}}',
        'data: [DONE]',
      ].join("\n\n"));
    }, async () => {
      const llm = createAzureOpenAiLlm({ ...azure, deployment: "alias" });
      const stream = llm.stream({ prompt: "Hello", maxTokens: 12 })[Symbol.asyncIterator]();
      assert.equal((await stream.next()).value.delta, "O");
      await assert.rejects(stream.next(), /max_tokens unsupported/);
      assert.equal(calls, 1);
    });
  });

  it("shares cancellation and one deadline across the alias retry", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    for (const stop of ["before-retry", "during-retry", "timeout"]) {
      const caller = new AbortController();
      let posts = 0;
      await withFetch(async () => {
        posts++;
        t.mock.timers.tick(stop === "timeout" ? 125 : 75);
        if (posts === 1) {
          if (stop === "before-retry") caller.abort();
          return new Response("max_tokens unsupported", { status: 400 });
        }
        if (stop === "during-retry") caller.abort();
        return jsonResponse({ choices: [{ message: { content: "OK" } }] });
      }, async () => {
        const llm = createAzureOpenAiLlm({ ...azure, deployment: "alias", timeoutMs: 200 });
        await assert.rejects(llm.complete({ prompt: "Hello", signal: caller.signal, maxTokens: 12 }), {
          code: stop === "timeout" ? "model-timeout" : "model-cancelled",
        });
        assert.equal(posts, stop === "before-retry" ? 1 : 2);
        assert.equal(getEventListeners(caller.signal, "abort").length, 0);
      });
    }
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
