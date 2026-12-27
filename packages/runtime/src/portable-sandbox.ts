import childProcess from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import { join } from "node:path";

// Microsoft's .NET 10 SDK (Ubuntu Noble) ships PowerShell 7.6.11 for both
// linux/amd64 and linux/arm64. Pin the multi-platform index, never a floating tag.
const image = "mcr.microsoft.com/dotnet/sdk@sha256:20ea3ff66cb468380b277c332b64cf816a385e44179a11f43fbd9385de4b0f60";

function desktopEngine(windows: boolean, home: string) {
  return windows ? "npipe:////./pipe/dockerDesktopLinuxEngine" : `unix://${home}/.docker/run/docker.sock`;
}

const pwsh = "/opt/microsoft/powershell/7/pwsh";
const guestEnv = {
  HOME: "/tmp",
  LANG: "C.UTF-8",
  POWERSHELL_TELEMETRY_OPTOUT: "1",
  POWERSHELL_UPDATECHECK: "Off",
  DOTNET_CLI_TELEMETRY_OPTOUT: "1",
  DOTNET_EnableDiagnostics: "0",
};
const needsPowerShell = "Install PowerShell 7.5 or later in /opt/microsoft/powershell/7, then retry.";
const needsDocker = "Install and start Docker Desktop with Linux containers, then retry.";
const needsBubblewrap = "Install bubblewrap and enable unprivileged user namespaces for it, then retry.";
const timedOut = "The isolated PowerShell tool exceeded 30 seconds. Narrow the request and retry.";

class IsolationError extends Error {}
class MissingImageError extends IsolationError {}

interface Launcher {
  file: string;
  args: string[];
  env: NodeJS.ProcessEnv;
  docker?: { name: string; config: string; flags: string[] };
}

function linuxLauncher(): Launcher {
  if (!fs.existsSync("/usr/bin/bwrap")) throw new IsolationError(needsBubblewrap);
  if (!fs.existsSync(pwsh)) throw new IsolationError(needsPowerShell);
  if (process.arch !== "x64" && process.arch !== "arm64") {
    throw new IsolationError("Use a Linux x64 or arm64 system with PowerShell 7.5 and bubblewrap.");
  }
  const lib = process.arch === "x64" ? "x86_64-linux-gnu" : "aarch64-linux-gnu";
  const loader = process.arch === "x64" ? "ld-linux-x86-64.so.2" : "ld-linux-aarch64.so.1";
  if (!fs.existsSync(`/usr/lib/${lib}/${loader}`)) {
    throw new IsolationError("Use a Debian or Ubuntu installation with the multiarch system libraries.");
  }
  return {
    file: "/usr/bin/bwrap",
    env: {},
    args: [
      "--unshare-all", "--unshare-user", "--disable-userns", "--die-with-parent",
      "--cap-drop", "ALL", "--uid", "65534", "--gid", "65534", "--hostname", "sandbox",
      "--clearenv", "--setenv", "PATH", "/opt/microsoft/powershell/7",
      ...Object.entries(guestEnv).flatMap(([key, value]) => ["--setenv", key, value]),
      "--ro-bind", "/opt/microsoft/powershell/7", "/opt/microsoft/powershell/7",
      "--ro-bind", `/usr/lib/${lib}`, `/lib/${lib}`,
      "--symlink", `/lib/${lib}/${loader}`, `/${process.arch === "x64" ? "lib64" : "lib"}/${loader}`,
      // .NET consults passwd at startup. Expose an empty file, never host accounts.
      "--dev", "/dev", "--symlink", "/dev/null", "/etc/passwd", "--proc", "/proc",
      "--size", "33554432", "--tmpfs", "/tmp", "--chdir", "/tmp", "--remount-ro", "/",
      "--", pwsh,
    ],
  };
}

function dockerLauncher(): Launcher {
  const windows = os.platform() === "win32";
  const file = windows
    ? "C:\\Program Files\\Docker\\Docker\\resources\\bin\\docker.exe"
    : "/Applications/Docker.app/Contents/Resources/bin/docker";
  if (!fs.existsSync(file)) throw new IsolationError(needsDocker);
  // Never inherit a Docker context, credential helpers, host proxies or a
  // remote DOCKER_HOST. The Desktop engine must already have the pinned image.
  const host = desktopEngine(windows, os.userInfo().homedir);
  const name = `openadminos-pwsh-${randomUUID()}`;
  const config = fs.mkdtempSync(join(os.tmpdir(), "openadminos-docker-"));
  const flags = ["--host", host, "--config", config];
  return {
    file,
    env: windows ? { SystemRoot: "C:\\Windows", USERPROFILE: config, TEMP: config } : { HOME: config },
    docker: { name, config, flags },
    args: [
      ...flags, "run", "--name", name, "--rm", "--interactive", "--pull=never",
      "--network=none", "--read-only", "--cap-drop=ALL", "--security-opt=no-new-privileges",
      "--user=65534:65534", "--pids-limit=64", "--memory=512m", "--memory-swap=512m", "--cpus=1",
      "--log-driver=none", "--tmpfs=/tmp:rw,noexec,nosuid,nodev,size=32m,mode=1777", "--workdir=/tmp",
      ...Object.entries(guestEnv).map(([key, value]) => `--env=${key}=${value}`),
      // An independent deadline also stops the guest if the desktop exits.
      "--entrypoint=/usr/bin/timeout", image, "--signal=KILL", "30s", "/usr/bin/pwsh",
    ],
  };
}

/** Internal to the verified bundled tool loader. Only the pinned source goes
 * in the argument vector. All tenant data is passed on stdin as JSON. */
export async function runIsolatedPowerShell(script: string, input: string, signal?: AbortSignal): Promise<string> {
  if (signal?.aborted) throw new IsolationError("PowerShell run cancelled.");
  if (Buffer.byteLength(input) > 8 * 1024 * 1024) {
    throw new IsolationError("PowerShell input exceeds 8 MiB. Narrow the request and retry.");
  }
  const platform = os.platform();
  if (platform !== "linux" && platform !== "win32" && platform !== "darwin") {
    throw new IsolationError("Use Windows, macOS or Linux to run isolated PowerShell tools.");
  }
  let launch: Launcher;
  try {
    launch = platform === "linux" ? linuxLauncher() : dockerLauncher();
  } catch (error) {
    if (error instanceof IsolationError) throw error;
    throw new IsolationError("Cannot create the private Docker configuration. Check your temporary directory and retry.");
  }
  const { file, args, env, docker } = launch;
  const failure = new IsolationError("The isolated PowerShell tool failed. Check the skill input and retry.");
  let interrupted = false;
  try {
    return await new Promise<string>((resolve, reject) => {
      const child = childProcess.spawn(file, [...args, "-NoLogo", "-NoProfile", "-NonInteractive", "-Command", script], {
        env, detached: !docker, windowsHide: true,
      });
      const output: Buffer[] = [];
      const diagnostics: Buffer[] = [];
      let bytes = 0;
      let stopped: string | undefined;
      let inputFailed = false;
      const stop = (message: string) => {
        if (stopped) return;
        stopped = message;
        interrupted = true;
        // A cancellation can arrive before bubblewrap has installed its
        // parent-death signal. Kill its entire dedicated session's group.
        if (!docker && child.pid !== undefined) {
          try {
            process.kill(-child.pid, "SIGKILL");
            return;
          } catch {
            // The process may already be closing.
          }
        }
        child.kill("SIGKILL");
      };
      const cancel = () => stop("PowerShell run cancelled.");
      for (const [stream, target] of [[child.stdout, output], [child.stderr, diagnostics]] as const) {
        stream.on("data", (chunk: Buffer) => {
          bytes += chunk.length;
          if (bytes > 2 * 1024 * 1024) return stop("PowerShell output exceeds 2 MiB. Narrow the request and retry.");
          target.push(chunk);
        });
        stream.on("error", () => stop(failure.message));
      }
      child.once("error", () => { stopped ??= docker ? needsDocker : needsBubblewrap; });
      child.once("close", (code) => {
        clearTimeout(deadline);
        signal?.removeEventListener("abort", cancel);
        if (stopped) return reject(new IsolationError(stopped));
        if (code === 0) return inputFailed ? reject(failure) : resolve(Buffer.concat(output).toString("utf8"));
        // Never propagate child stderr, argv or raw process errors to logs or the UI.
        const stderr = Buffer.concat(diagnostics).toString("utf8");
        if (docker && (code === 125 || code === 1) && /no such image|unable to find image/i.test(stderr)) {
          return reject(new MissingImageError("The pinned PowerShell image is missing. Pull it into Docker Desktop, then retry."));
        }
        // Docker CLI 29 can exit with 1 before a container is created.
        // Other exit-1 errors may come from the tool itself.
        if (docker && (code === 125 || (code === 1 &&
            /failed to connect to the docker|cannot connect to the docker|error during connect|is the docker daemon running/i.test(stderr)))) {
          return reject(new IsolationError(needsDocker));
        }
        if (!docker && stderr.startsWith("bwrap:")) return reject(new IsolationError(needsBubblewrap));
        if (code === 70) return reject(new IsolationError(needsPowerShell));
        if (docker && code === 137) return reject(new IsolationError(timedOut));
        reject(failure);
      });
      const deadline = setTimeout(() => stop(timedOut), 30_000);
      signal?.addEventListener("abort", cancel, { once: true });
      // An early CLI exit can close the pipe before it consumes the request.
      child.stdin?.on("error", () => { inputFailed = true; }).end(input);
    });
  } catch (error) {
    throw error instanceof IsolationError ? error : failure;
  } finally {
    if (docker) {
      if (interrupted) {
        // Killing the CLI alone leaves its container running on the daemon.
        await new Promise<void>((done) => {
          childProcess.execFile(file, [...docker.flags, "rm", "--force", docker.name], {
            env, windowsHide: true, timeout: 5000, killSignal: "SIGKILL",
          }, () => done());
        });
      }
      try {
        fs.rmSync(docker.config, { recursive: true, force: true });
      } catch {
        throw new IsolationError("Cannot remove the temporary Docker configuration. Check your temporary directory and retry.");
      }
    }
  }
}

export async function checkPowerShellIsolation(signal?: AbortSignal): Promise<{ ready: boolean; detail: string; setupCommand?: string }> {
  const trial = `
    if ($PSVersionTable.PSVersion -lt [version]'7.5') { exit 70 }
    $probe = ConvertFrom-Json -InputObject ([Console]::In.ReadToEnd()) -DateKind String
    [Console]::Write($probe.message)
  `;
  try {
    if (await runIsolatedPowerShell(trial, '{"message":"ready"}', signal) === "ready") {
      return { ready: true, detail: `PowerShell is isolated by ${os.platform() === "linux" ? "bubblewrap" : "Docker Desktop"}.` };
    }
  } catch (error) {
    if (error instanceof MissingImageError) {
      // The copied command targets the same local engine as execution, even
      // when the user's terminal defaults to a remote Docker context.
      const host = desktopEngine(os.platform() === "win32", "$HOME");
      return { ready: false, detail: error.message, setupCommand: `docker --host "${host}" pull ${image}` };
    }
    if (error instanceof IsolationError) return { ready: false, detail: error.message };
  }
  return { ready: false, detail: "PowerShell isolation check failed. Verify the local sandbox installation and retry." };
}
