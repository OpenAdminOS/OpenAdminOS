import { spawn } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Starts the packaged speech helper with its bundled models and recognizes one second of silence.
const executable = resolve(process.argv[2] ?? "");
const directory = dirname(executable);
const vad = fileURLToPath(new URL("../electron/native/nova-vad/silero_vad.onnx", import.meta.url));
const child = spawn(executable, [vad, join(directory, "tinylid.bin.gz"), "2"], { stdio: ["pipe", "pipe", "inherit"] });
const packs = [{ path: join(directory, "en-es-it-pt.tzf.gz"), languages: ["en", "es", "it", "pt"] }];
const header = Buffer.from(JSON.stringify({ id: 1, samples: 16_000, packs, language: "en" }));
const length = Buffer.alloc(4);
length.writeUInt32LE(header.length);
child.stdin.end(Buffer.concat([length, header, Buffer.alloc(32_000)]));
const timer = setTimeout(() => child.kill(), 30_000);
let output = "";
for await (const chunk of child.stdout) output += chunk;
clearTimeout(timer);
const [ready, reply] = output.trim().split("\n").map((line) => JSON.parse(line));
if (ready?.ready !== true || reply?.id !== 1 || reply.error || reply.text !== "") {
  throw new Error(`The speech helper gave an unexpected reply: ${output}`);
}
console.log("Speech helper is ready.");
