import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { registerProviderFixtureDirectory } from "../../../tests/provider-test-guard.mjs";

import {
  APPLE_FOUNDATION_MODEL_ID,
  createAppleFoundationLlm,
  createAppleFoundationProcessEnv,
  listAppleFoundationHelperCandidates,
} from "./llm-apple-foundation.js";

describe("createAppleFoundationProcessEnv", () => {
  it("keeps only local helper environment fields", () => {
    const env = createAppleFoundationProcessEnv({
      source: {
        PATH: "/usr/local/bin:/usr/bin",
        HOME: "/Users/admin",
        TMPDIR: "/tmp/openadminos",
        LANG: "en_US.UTF-8",
        OPENAI_API_KEY: "sk-secret",
        AZURE_CLIENT_SECRET: "tenant-secret",
        CODEX_HOME: "/Users/admin/.codex",
        OPENADMINOS_OLLAMA_URL: "http://192.168.1.10:11434",
      },
    });

    assert.deepEqual(env, {
      HOME: "/Users/admin",
      LANG: "en_US.UTF-8",
      PATH: "/usr/local/bin:/usr/bin",
      TMPDIR: "/tmp/openadminos",
    });
  });
});

describe("listAppleFoundationHelperCandidates", () => {
  it("includes the packaged extraResources helper path", () => {
    const originalResourcesPath = (
      process as NodeJS.Process & { resourcesPath?: string }
    ).resourcesPath;
    (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath =
      "/Applications/OpenAdminOS.app/Contents/Resources";

    try {
      assert.ok(
        listAppleFoundationHelperCandidates().includes(
          join(
            "/Applications/OpenAdminOS.app/Contents/Resources",
            "native",
            "apple-foundation-helper",
            "openadminos-apple-foundation-helper",
          ),
        ),
      );
    } finally {
      if (originalResourcesPath === undefined) {
        delete (process as NodeJS.Process & { resourcesPath?: string })
          .resourcesPath;
      } else {
        (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath =
          originalResourcesPath;
      }
    }
  });
});

describe("createAppleFoundationLlm", () => {
  it("refuses images before starting the text-only helper", async () => {
    const llm = createAppleFoundationLlm({ helperPath: "/does/not/need/to/exist" });
    assert.equal(await llm.acceptsImages?.(APPLE_FOUNDATION_MODEL_ID), false);
    await assert.rejects(llm.complete({
      prompt: "Describe the image.",
      images: [{ mimeType: "image/png", base64: "c2FtcGxl" }],
    }), /image input is unavailable/i);
  });

  it("rejects model overrides because Apple exposes only the system model", async () => {
    const llm = createAppleFoundationLlm({
      helperPath: "/does/not/need/to/exist",
      defaultModel: APPLE_FOUNDATION_MODEL_ID,
    });

    await assert.rejects(async () => {
      for await (const _chunk of llm.stream({
        model: "other-model",
        prompt: "hello",
      })) {
        // unreachable
      }
    }, /only exposes the system language model/);
  });
});

it("keeps the Apple Foundation helper request text-only", { skip: process.platform === "win32" }, async () => {
  const dir = await mkdtemp(join(tmpdir(), "oaos-apple-text-"));
  try {
    registerProviderFixtureDirectory(dir);
    const helperPath = join(dir, "helper");
    await writeFile(helperPath, `#!/usr/bin/env node
const body = require("node:fs").readFileSync(0, "utf8");
console.log(JSON.stringify({ type: "chunk", delta: body, accumulated: body, done: true }));
`, { mode: 0o700 });
    const llm = createAppleFoundationLlm({ helperPath });
    const options = { prompt: "Describe the window", system: "Only supplied evidence" };
    const baseline = await llm.complete(options);
    const empty = await llm.complete({ ...options, images: [] });
    assert.equal(await llm.acceptsImages?.(), false);
    assert.deepEqual(empty, baseline);
    assert.deepEqual(JSON.parse(baseline.text), { command: "stream", system: options.system, prompt: options.prompt });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
