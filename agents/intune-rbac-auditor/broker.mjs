import { readFile, rename, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const brokerDir = process.env.OPENADMINOS_BROKER_DIR;
let nextId = 0;
export async function broker(method, params) {
  const id = `request-${++nextId}`;
  const request = join(brokerDir, `${id}.request.json`);
  const response = join(brokerDir, `${id}.response.json`);
  await writeFile(`${request}.tmp`, JSON.stringify({ id, method, params }));
  await rename(`${request}.tmp`, request);
  while (true) {
    let payload;
    try {
      payload = JSON.parse(await readFile(response, "utf8"));
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      await delay(10);
      continue;
    }
    await unlink(response);
    if (payload.id !== id) throw new Error("Unexpected broker response ID.");
    if (!payload.ok) throw Object.assign(new Error(payload.error.message), { brokerRequestId: id });
    return payload.result;
  }
}

