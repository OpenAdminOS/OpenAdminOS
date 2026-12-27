import assert from "node:assert/strict";
import childProcess, { type SpawnOptions } from "node:child_process";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { beforeEach, describe, it } from "node:test";
import { allowPowerShellIsolation } from "../../../tests/provider-test-guard.mjs";
import { checkPowerShellIsolation, runIsolatedPowerShell } from "./portable-sandbox.js";

describe("isolated PowerShell", () => {
  it("rejects oversized or cancelled input before launching anything", async (t) => {
    const exec = t.mock.method(childProcess, "spawn", () => assert.fail("unexpected launch"));
    await assert.rejects(runIsolatedPowerShell("", "é".repeat(4 * 1024 * 1024 + 1)), /8 MiB/);
    await assert.rejects(runIsolatedPowerShell("", "{}", AbortSignal.abort()), /cancelled/);
    const status = await checkPowerShellIsolation(AbortSignal.abort());
    assert.equal(status.ready, false);
    assert.match(status.detail, /cancelled/);
    assert.equal(exec.mock.callCount(), 0);
  });

  for (const [platform, missing, remedy] of [
    ["linux", "/usr/bin/bwrap", /bubblewrap/],
    ["linux", "/opt/microsoft/powershell/7/pwsh", /PowerShell 7.5/],
    ["win32", "C:\\Program Files\\Docker\\Docker\\resources\\bin\\docker.exe", /Docker Desktop/],
    ["darwin", "/Applications/Docker.app/Contents/Resources/bin/docker", /Docker Desktop/],
  ] as const) {
    it(`refuses to fall back without ${missing}`, async (t) => {
      t.mock.method(os, "platform", () => platform);
      t.mock.method(fs, "existsSync", (path: string) => path !== missing);
      const exec = t.mock.method(childProcess, "spawn", () => assert.fail("unexpected launch"));
      const status = await checkPowerShellIsolation();
      assert.equal(status.ready, false);
      assert.match(status.detail, remedy);
      assert.equal(exec.mock.callCount(), 0);
    });
  }

  for (const platform of ["win32", "darwin"] as const) {
    it(`directs ${platform} users to Docker Desktop when the daemon connection exits with code 1`, async t => {
      t.mock.method(os, "platform", () => platform);
      t.mock.method(fs, "existsSync", () => true);
      t.mock.method(childProcess, "spawn", () => {
        const child = Object.assign(new EventEmitter(), {
          stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(),
        });
        queueMicrotask(() => {
          child.stderr.write(platform === "win32"
            ? "docker: error during connect: open //./pipe/dockerDesktopLinuxEngine: private"
            : "failed to connect to the docker API at unix:///private/docker.sock: no such file or directory");
          child.emit("close", 1);
        });
        return child;
      });
      const status = await checkPowerShellIsolation();
      assert.equal(status.ready, false);
      assert.match(status.detail, /start Docker Desktop/);
      assert.doesNotMatch(status.detail, /private/);
      assert.ok(!("setupCommand" in status));
    });

    it(`uses only the ${platform} Desktop engine and a fixed offline image, with no mounts`, async (t) => {
      t.mock.method(os, "platform", () => platform);
      const exists = fs.existsSync;
      t.mock.method(fs, "existsSync", (path: string) => /docker(\.exe)?$/.test(path) || exists(path));
      const calls: { file: string; args: string[]; options: SpawnOptions }[] = [];
      let stdin = "";
      t.mock.method(childProcess, "spawn", (file: string, args: string[], options: SpawnOptions) => {
        calls.push({ file, args, options });
        const child = Object.assign(new EventEmitter(), {
          stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(),
          kill: () => queueMicrotask(() => child.emit("close", null)),
        });
        child.stdin.on("data", (chunk: Buffer) => { stdin += chunk; });
        if (calls.length === 1) queueMicrotask(() => {
          child.stderr.write("No such image: secret");
          child.emit("close", 125);
        });
        return child;
      });
      t.mock.method(childProcess, "execFile", (file: string, args: string[], options: SpawnOptions, callback: () => void) => {
        calls.push({ file, args, options });
        queueMicrotask(callback);
      });

      const status = await checkPowerShellIsolation();
      assert.equal(status.ready, false);
      assert.match(status.detail, /image is missing/);
      assert.doesNotMatch(status.detail, /secret/);
      assert.equal(calls.length, 1);
      const { args, options, file } = calls[0]!;
      assert.match(file, platform === "win32" ? /^C:\\Program Files\\Docker\\/ : /^\/Applications\/Docker\.app\//);
      assert.equal(args[args.indexOf("--host") + 1], platform === "win32"
        ? "npipe:////./pipe/dockerDesktopLinuxEngine" : `unix://${os.userInfo().homedir}/.docker/run/docker.sock`);
      const host = platform === "win32" ? "npipe:////./pipe/dockerDesktopLinuxEngine" : "unix://$HOME/.docker/run/docker.sock";
      const pinned = args.find(arg => arg.startsWith("mcr.microsoft.com/"));
      assert.equal(status.setupCommand, `docker --host "${host}" pull ${pinned}`);
      assert.ok(args.some((arg) => /^mcr\.microsoft\.com\/dotnet\/sdk@sha256:[a-f0-9]{64}$/.test(arg)));
      for (const flag of ["--pull=never", "--network=none", "--read-only", "--cap-drop=ALL",
        "--security-opt=no-new-privileges", "--user=65534:65534", "--log-driver=none", "--rm"]) {
        assert.ok(args.includes(flag), flag);
      }
      assert.ok(!args.some((arg) => /^(--volume|--mount|-v|--privileged|--device)/.test(arg)));
      assert.equal(options.shell, undefined);
      assert.deepEqual(Object.keys(options.env!).sort(), platform === "win32"
        ? ["SystemRoot", "TEMP", "USERPROFILE"] : ["HOME"]);
      assert.equal(exists(args[args.indexOf("--config") + 1]!), false);

      const abort = new AbortController();
      const request = runIsolatedPowerShell("test", '{"value":"synthetic-private-input"}', abort.signal);
      abort.abort();
      await assert.rejects(request, /cancelled/);
      assert.match(stdin, /synthetic-private-input/);
      assert.doesNotMatch(JSON.stringify(calls), /synthetic-private-input/);
      assert.equal(calls.length, 3);
      const run = calls[1]!.args;
      const name = run[run.indexOf("--name") + 1]!;
      assert.match(name, /^openadminos-pwsh-/);
      assert.deepEqual(calls[2]!.args.slice(-3), ["rm", "--force", name]);
    });
  }
});

const local = process.platform === "linux" && fs.existsSync("/usr/bin/bwrap") &&
  fs.existsSync("/opt/microsoft/powershell/7/pwsh");
describe("real bubblewrap and PowerShell", { skip: !local }, () => {
  beforeEach(allowPowerShellIsolation);
  it("runs the smoke check and isolates the guest's files, environment and network", async () => {
    const status = await checkPowerShellIsolation();
    assert.ok(status.ready, status.detail);
    const fixture = join(process.cwd(), "package.json");
    assert.ok(fs.existsSync(fixture));
    const input = JSON.stringify({ fixture, text: "literal $(exit 91) ü" });
    const output = await runIsolatedPowerShell(`
      $request = [Console]::In.ReadToEnd() | ConvertFrom-Json
      @{
        text = $request.text
        filesystem = [IO.File]::Exists($request.fixture)
        passwd = [IO.File]::ReadAllText('/etc/passwd')
        home = $env:HOME
        cwd = [string](Get-Location)
        path = $env:PATH
        interfaces = [IO.File]::ReadAllText('/proc/net/dev')
      } | ConvertTo-Json -Compress
    `, input);
    const { interfaces, path, ...data } = JSON.parse(output);
    assert.deepEqual(data, {
      text: "literal $(exit 91) ü", filesystem: false, passwd: "", home: "/tmp", cwd: "/tmp",
    });
    assert.deepEqual([...new Set(path.split(":"))], ["/opt/microsoft/powershell/7"]);
    assert.deepEqual(interfaces.split("\n").slice(2).filter(Boolean).map((line: string) => line.split(":")[0]!.trim()), ["lo"]);
  });

  it("caps output and suppresses guest diagnostics and script content", async () => {
    await assert.rejects(runIsolatedPowerShell("[Console]::Write('x' * 2100000)", "{}"), /output exceeds 2 MiB/);
    await assert.rejects(runIsolatedPowerShell("[Console]::Error.WriteLine('secret'); exit 1", "{}"), (error) => {
      assert.ok(error instanceof Error);
      assert.match(error.message, /PowerShell tool failed/);
      assert.doesNotMatch(error.message, /secret/);
      return true;
    });
  });

  it("ends the guest on cancellation or deadline", { timeout: 5000 }, async (t) => {
    const abort = new AbortController();
    const pending = runIsolatedPowerShell("Start-Sleep -Seconds 90", "{}", abort.signal);
    abort.abort();
    await assert.rejects(pending, /cancelled/);
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const timed = runIsolatedPowerShell("Start-Sleep -Seconds 90", "{}");
    t.mock.timers.tick(30_001);
    await assert.rejects(timed, /exceeded 30 seconds/);
  });
});
