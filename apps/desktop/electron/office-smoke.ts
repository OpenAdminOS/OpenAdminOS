/** Synthetic end-to-end Office checks, invoked only by the unpackaged screenshot harness. */
import type { BrowserWindow } from "electron";
import { once } from "node:events";
import { mkdir, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";

export async function withOfficeSmokeOllama(model: string, run: () => Promise<void>): Promise<void> {
  // The model factory supplies answers in memory. Agent Team still reads the
  // installed model list over HTTP before it sends to an on-device Ollama model.
  const server = createServer((request, response) => {
    if (request.method !== "GET" || request.url !== "/api/tags") {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ models: [{ name: model, model }] }));
  });
  const endpoint = process.env.OPENAGENTS_OLLAMA_URL;
  const listening = once(server, "listening");
  server.listen(0, "127.0.0.1");
  await listening;
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Office smoke Ollama fixture did not bind a TCP port.");
    process.env.OPENAGENTS_OLLAMA_URL = `http://127.0.0.1:${address.port}`;
    await run();
  } finally {
    if (endpoint === undefined) delete process.env.OPENAGENTS_OLLAMA_URL;
    else process.env.OPENAGENTS_OLLAMA_URL = endpoint;
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
}

export async function runOfficeSmoke(
  window: BrowserWindow,
  outputDir: string,
): Promise<void> {
  window.webContents.setBackgroundThrottling(false);
  const evaluate = <T>(code: string): Promise<T> =>
    window.webContents.executeJavaScript(code, true);
  const reload = async () => {
    // Waiting only for a selector can match the old document during reload.
    const loaded = new Promise<void>((resolve) =>
      window.webContents.once("did-finish-load", () => resolve()),
    );
    window.webContents.reload();
    await loaded;
  };
  const capture = async () => {
    await new Promise((resolve) => setTimeout(resolve, 350));
    for (let i = 0; i < 4; i++) {
      window.webContents.invalidate();
      await window.webContents.capturePage();
      await new Promise((resolve) => setTimeout(resolve, 80));
    }
    // Discard Xvfb's previous compositor frame, as in captureScreenshotPng.
    window.webContents.invalidate();
    await window.webContents.capturePage();
    await new Promise((resolve) => setTimeout(resolve, 100));
    window.webContents.invalidate();
    return (await window.webContents.capturePage()).toPNG();
  };
  const wait = async (code: string) => {
    for (let attempt = 0; attempt < 350; attempt++) {
      if (await evaluate<boolean>(code)) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(`Office smoke timed out: ${code}`);
  };
  await mkdir(outputDir, { recursive: true });
  await evaluate(
    `window.openAdminOS.setActiveModel("ollama", "test-smoke-local-model")`,
  );
  await evaluate(`location.hash = '/office'`);
  await wait(`Boolean(document.querySelector('.office-empty'))`);
  await evaluate(
    `Array.from(document.querySelectorAll('button')).find(b => b.textContent === 'Add teammate').click()`,
  );
  await wait(`Boolean(document.querySelector('.office-editor'))`);
  await evaluate(`(() => {
    const form = document.querySelector('.office-editor');
    Array.from(form.querySelectorAll('button')).find(b => b.getAttribute('aria-label') === 'Chief of Staff').click();
  })()`);
  await writeFile(join(outputDir, "setup-role.png"), await capture());
  await evaluate(
    `document.querySelector('.office-editor button[type="submit"]').click()`,
  );
  await wait(`Boolean(document.querySelector('.office-agent-picker'))`);
  await evaluate(`(() => {
    const form = document.querySelector('.office-editor');
    for (const label of form.querySelectorAll('.office-agent-picker label')) {const input=label.querySelector('input');const wanted=/Compliance overview|Find inactive devices/.test(label.textContent);if (input.checked!==wanted) input.click();}
  })()`);
  await writeFile(join(outputDir, "setup-workspace.png"), await capture());
  await evaluate(
    `document.querySelector('.office-editor button[type="submit"]').click()`,
  );
  await wait(
    `document.querySelector('.team-step-heading')?.textContent === 'Choose schedule'`,
  );
  await writeFile(join(outputDir, "setup-schedule.png"), await capture());
  await evaluate(
    `document.querySelector('.office-editor button[type="submit"]').click()`,
  );
  await wait(
    `document.querySelector('.team-step-heading')?.textContent === 'Review and add'`,
  );
  await writeFile(join(outputDir, "setup-review.png"), await capture());
  await evaluate(
    `document.querySelector('.office-editor button[type="submit"]').click()`,
  );
  await wait(
    `Boolean(document.querySelector('.scene-persona')) && !document.querySelector('.office-editor')`,
  );
  await evaluate(
    `Array.from(document.querySelectorAll('button')).find(b => b.textContent === 'Run first assignment').click()`,
  );
  await wait(
    `(async () => { const s = await window.openAdminOS.getAppState(); const m = s.office.missions[0]; if (m?.status === 'failed') throw new Error(m.error); return m?.status === 'completed'; })()`,
  );
  const result = await evaluate<{
    status: string;
    tasks: number;
    tenantPinned: boolean;
  }>(`(async () => {
    const state = await window.openAdminOS.getAppState();
    const m = state.office.missions[0];
    const runs = state.runs.filter(r => m.runIds.includes(r.id));
    if (runs.length !== 2 || runs.some(r => r.status !== 'completed' || !r.summary)) throw new Error('Expected two completed runs with summaries.');
    if (runs.some(r => r.tenantId !== m.tenantId || r.providerId !== m.providerId)) throw new Error('Run scope was not pinned.');
    const original = state.office.personas[0];
    for (const [name, avatar, color, agentSlugs] of [
      ['Policy Watcher', 'fox', 'sage', ['compliance-overview']],
      ['Device Investigator', 'owl', 'blue', ['find-inactive-devices']],
    ]) await window.openAdminOS.saveOfficePersona({ ...original, id: undefined, name, avatar, color, agentSlugs, responsibility: name === "Policy Watcher" ? "Review compliance posture and flag changes." : "Investigate inactive devices and stale inventory.", intervalMinutes: 60, enabled: true });
    return { status: m.status, tasks: runs.length, tenantPinned: true };
  })()`);
  await reload();
  await wait(`document.querySelectorAll('.scene-persona').length === 3`);
  await evaluate(`(() => {
    const personas = Array.from(document.querySelectorAll('.scene-persona'));
    if (personas.length !== 3 || personas.some(persona => !persona.querySelector('svg'))) throw new Error('Missing office persona avatars.');
    personas.find(persona => persona.getAttribute('aria-label').startsWith('Policy Watcher')).click();
  })()`);
  await wait(
    `document.querySelector('.office-persona-heading h2')?.textContent === 'Policy Watcher'`,
  );
  await evaluate(
    `Array.from(document.querySelectorAll('.scene-persona')).find(persona => persona.getAttribute('aria-label').startsWith('Chief of Staff')).click()`,
  );
  await wait(
    `document.querySelector('.office-persona-heading h2')?.textContent === 'Chief of Staff'`,
  );
  await wait(
    `document.querySelector('.scene-ball')?.getAnimations().some(a => a.playState === 'running' && a.effect.getTiming().iterations === Infinity)`,
  );
  await evaluate(`(() => {
    if (!document.querySelector('.office-interior') || !document.querySelector('.scene-ball')) throw new Error('Office furnishings are missing.');
    Array.from(document.querySelectorAll('button')).find(b => b.getAttribute('aria-label') === 'Pause motion').click();
  })()`);
  await wait(
    `document.querySelector('.team-office')?.dataset.motion === 'off'`,
  );
  await evaluate(`(() => {
    if (document.querySelector('.scene-ball').getAnimations().some(a => a.playState === 'running')) throw new Error('Pause motion did not pause animation.');
    Array.from(document.querySelectorAll('button')).find(b => b.getAttribute('aria-label') === 'Resume motion').click();
  })()`);
  await wait(`document.querySelector('.team-office')?.dataset.motion === 'on'`);
  for (const width of [1440, 1100, 900]) {
    window.setContentSize(width, 1000);
    await new Promise((resolve) => setTimeout(resolve, 200));
    const overflow = await evaluate<boolean>(
      `document.querySelector('.office-page').scrollWidth > document.querySelector('.office-page').clientWidth`,
    );
    if (overflow) throw new Error(`Office overflow at ${width}px`);
    await writeFile(join(outputDir, `office-${width}.png`), await capture());
  }
  const idlePositions = await evaluate<string[]>(
    `Array.from(document.querySelectorAll('.scene-persona-position')).map(p => p.style.transform)`,
  );
  await wait(
    `Array.from(document.querySelectorAll('.scene-persona-position')).some((p, i) => p.style.transform !== ${JSON.stringify(idlePositions)}[i])`,
  );
  window.setContentSize(1440, 1000);
  await evaluate(
    `Array.from(document.querySelectorAll('button')).find(b => b.textContent === 'List').click()`,
  );
  await wait(`Boolean(document.querySelector('.office-list'))`);
  await writeFile(join(outputDir, "office-list.png"), await capture());
  await evaluate(
    `Array.from(document.querySelectorAll('button')).find(b => b.textContent === 'Edit').click()`,
  );
  await wait(`Boolean(document.querySelector('[role="dialog"][aria-label="Edit teammate"] .office-editor button[type="submit"]'))`);
  // Headless Electron can hold CSS animations at their first frame. Use the
  // same finite-animation completion as the existing screenshot harness.
  await evaluate(`(() => {
    for (const animation of document.getAnimations()) {
      if (animation.effect?.getTiming().iterations !== Infinity) animation.finish();
    }
    const d = document.querySelector('[role="dialog"][aria-label="Edit teammate"]');
    const form = d?.querySelector('.office-editor .team-editor-body');
    const submit = d?.querySelector('.office-editor button[type="submit"]');
    if (!d || !form || !submit) throw new Error('The teammate editor closed before the layout check.');
    const bounds = d.getBoundingClientRect();
    if (getComputedStyle(d).opacity !== '1' || bounds.top < 0 || bounds.bottom > innerHeight) throw new Error('Persona editor is not visible inside the viewport.');
    form.scrollTop = form.scrollHeight;
    const save = submit.getBoundingClientRect();
    if (save.bottom > bounds.bottom + 2) throw new Error('Persona save button is clipped: '+JSON.stringify({save:save.toJSON(),dialog:bounds.toJSON(),scroll:form.scrollTop,height:form.clientHeight,full:form.scrollHeight}));
    form.scrollTop = 0;
  })()`);
  await new Promise((resolve) => setTimeout(resolve, 100));
  await writeFile(join(outputDir, "office-editor.png"), await capture());
  await evaluate(
    `Array.from(document.querySelectorAll('.office-editor button')).find(b => b.textContent === 'Cancel').click()`,
  );
  await evaluate(
    `Array.from(document.querySelectorAll('button')).find(b => b.textContent === 'Stop & pause').click()`,
  );
  await wait(
    `(async () => !(await window.openAdminOS.getAppState()).office.personas[0].enabled)()`,
  );
  await writeFile(
    join(outputDir, "office-smoke.json"),
    JSON.stringify(result, null, 2),
  );
  console.log("[office-smoke] passed", JSON.stringify(result));
}
