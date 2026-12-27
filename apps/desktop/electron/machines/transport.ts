import { addAbortListener, once } from "node:events";
import { isIP, type Server, type Socket } from "node:net";
import { connect, type TLSSocket } from "node:tls";

import { machineFailureCopy } from "@openadminos/runtime";

import { certificateFingerprint, type MachineIdentity } from "./identity.js";

export const MACHINE_ALPN = "oaos-machine/1";
export const PAIRING_ALPN = "oaos-machine-pair/1";
export const SOCKET_TIMEOUT_MS = 5_000;
const MAX_FRAME_BYTES = 16_384;
export const LINK_ERROR = "The machine did not answer. Check that sharing is on, the machine is awake and the network permits its port, then try again.";

export function peerFingerprint(socket: TLSSocket): string | undefined {
  const cert = socket.getPeerCertificate();
  return cert?.raw && certificateFingerprint(cert.raw);
}

export async function connectMachine(
  peer: { host: string; port: number; certificateFingerprint: string; name?: string },
  identity: MachineIdentity,
  mode: string,
  signal?: AbortSignal,
): Promise<TLSSocket> {
  if (signal?.aborted) throw new Error(LINK_ERROR);
  const socket = connect({
    host: peer.host, port: peer.port, cert: identity.cert, key: identity.key,
    servername: isIP(peer.host) ? undefined : peer.host,
    minVersion: "TLSv1.3", maxVersion: "TLSv1.3",
    // Node's hostname check is skipped for an untrusted/self-signed leaf.
    // Verify the exact fingerprint ourselves at secureConnect before writing.
    rejectUnauthorized: false, ALPNProtocols: [mode],
  });
  const abort = signal && addAbortListener(signal, () => socket.destroy());
  socket.once("close", () => abort?.[Symbol.dispose]());
  socket.allowHalfOpen = true;
  socket.on("error", () => socket.destroy());
  socket.setTimeout(SOCKET_TIMEOUT_MS, () => socket.destroy());
  const deadline = AbortSignal.timeout(SOCKET_TIMEOUT_MS);
  try {
    await once(socket, "secureConnect", { signal: AbortSignal.any(signal ? [signal, deadline] : [deadline]) });
    if (peerFingerprint(socket) !== peer.certificateFingerprint) {
      throw new MachineLinkError(machineFailureCopy({ kind: "certificate", name: peer.name ?? peer.host }));
    }
    if (socket.alpnProtocol !== mode) throw new Error(LINK_ERROR);
    return socket;
  } catch (error) {
    socket.destroy();
    if (error instanceof MachineLinkError) throw error;
    if (mode === PAIRING_ALPN && /NO_APPLICATION_PROTOCOL$/.test((error as NodeJS.ErrnoException)?.code ?? "")) {
      throw new Error(machineFailureCopy({ kind: "token-expired" }));
    }
    throw new Error(LINK_ERROR);
  }
}

export class MachineLinkError extends Error {}

export function writeFrame(socket: Socket, frame: object): void {
  socket.write(JSON.stringify(frame) + "\n");
}

/** Read one bounded JSON frame and leave all following bytes for the next protocol step. */
export function readFrame(socket: Socket, timeoutMs = SOCKET_TIMEOUT_MS): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    let pending = Buffer.alloc(0);
    const finish = (error?: Error, value?: Record<string, unknown>) => {
      clearTimeout(timer);
      socket.pause();
      socket.off("data", data);
      socket.off("close", closed);
      socket.off("end", closed);
      if (error) reject(error);
      else resolve(value!);
    };
    const closed = () => finish(new Error(LINK_ERROR));
    const timer = setTimeout(closed, timeoutMs);
    const data = (chunk: Buffer) => {
      const newline = chunk.indexOf(10);
      const line = newline === -1 ? chunk : chunk.subarray(0, newline);
      if (pending.length + line.length > MAX_FRAME_BYTES) return closed();
      pending = Buffer.concat([pending, line]);
      if (newline === -1) return;
      try {
        const value: unknown = JSON.parse(pending.toString("utf8"));
        if (!value || typeof value !== "object" || Array.isArray(value)) return closed();
        socket.pause();
        if (newline + 1 < chunk.length) socket.unshift(chunk.subarray(newline + 1));
        finish(undefined, value as Record<string, unknown>);
      } catch {
        closed();
      }
    };
    if (socket.destroyed || socket.readableEnded) return closed();
    socket.on("data", data).once("close", closed).once("end", closed);
    socket.resume();
  });
}

export async function listen(server: Server, host: string, port: number): Promise<number> {
  server.listen(port, host);
  await once(server, "listening");
  const bound = server.address();
  if (bound && typeof bound === "object") return bound.port;
  throw new Error("The listener has no network address. Choose a local interface and try again.");
}

export function pipeTunnel(local: Socket, remote: Socket): void {
  const abort = () => { local.destroy(); remote.destroy(); };
  local.on("error", abort);
  remote.on("error", abort);
  local.on("close", (hadError: boolean) => { if (hadError || !local.readableEnded) remote.destroy(); });
  remote.on("close", (hadError: boolean) => { if (hadError || !remote.readableEnded) local.destroy(); });
  local.pipe(remote);
  remote.pipe(local);
}
