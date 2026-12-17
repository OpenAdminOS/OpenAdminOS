import { constants, randomBytes, randomUUID, timingSafeEqual, X509Certificate } from "node:crypto";
import { lookup } from "node:dns/promises";
import { once } from "node:events";
import { createConnection, createServer, isIP, type Server, type Socket } from "node:net";
import { networkInterfaces } from "node:os";
import { createServer as createTlsServer, type TlsOptions, type TLSSocket } from "node:tls";

import type { MachineHello, MachinePairingToken, MachineRecord, MachinesStatus } from "@openadminos/agent-sdk";
import {
  encodeMachineToken, MACHINE_PING_INTERVAL_MS, MACHINE_PING_MISSES, MACHINE_TOKEN_LIFETIME_MS,
  machineFailureCopy, machineHealth, parseMachineToken, validMachineHost, validMachineSecret,
} from "@openadminos/runtime";

import { validPairId } from "./config.js";
import type { MachineIdentity } from "./identity.js";
import { LLAMA_INSTALL_TIMEOUT_MS, LlamaDownloadDisabledError } from "./llama-release.js";
import { isModelServer, localHardware, MODEL_TARGETS, parseHello, type TunnelTarget } from "./protocol.js";
import {
  connectMachine, LINK_ERROR, listen, MACHINE_ALPN, MachineLinkError, PAIRING_ALPN, peerFingerprint,
  pipeTunnel, readFrame, SOCKET_TIMEOUT_MS, writeFrame,
} from "./transport.js";

const WORKER_PORT = 8093;
const LOOPBACK = "127.0.0.1";
const HEARTBEAT_TIMEOUT_MS = MACHINE_PING_INTERVAL_MS * MACHINE_PING_MISSES;
const TOKEN_FAILURE = machineFailureCopy({ kind: "token-expired" });
const PAIR_FAILURE = "The pairing secret was refused. Copy a new token from Share this machine, then try again.";
const SHARING_BLOCKED = "Your organization's policy blocks sharing this machine. Ask IT to change the policy before turning on sharing.";
const MAX_CONNECTIONS = 64;
const MAX_RECORDS = 64;
const REVOCATION_RETENTION_MS = 30 * 24 * 60 * 60_000;

interface ShareConfig { host: string; port: number }
interface SavedPeer extends MachineRecord {
  /** Self-signed coordinator leaf used as the only trust anchor for its connection. */
  certificate?: string;
}
interface RevokedPeer extends SavedPeer {
  /** Older stores have no removal timestamp. Start their retention window on upgrade. */
  revokedAt?: number;
}
export interface MachinesConfig {
  share?: ShareConfig;
  peers: SavedPeer[];
  revoked: RevokedPeer[];
}

interface MachineHost {
  load(): Promise<MachinesConfig>;
  save(config: MachinesConfig): Promise<void>;
  identity(): Promise<MachineIdentity>;
  hello(localAddress?: string): Promise<MachineHello>;
  sharingAllowed(): boolean;
  now?(): number;
  port?: number;
  socketTimeoutMs?: number;
  resolveBindHost?(host: string): Promise<string>;
  startRpc?(): Promise<void>;
  rpcPort?(): number | undefined;
  stopRpc?(): void;
  workerOffline?(id: string, name: string): void;
  workersChanged?(): void;
}

interface PairingState {
  secret: Buffer;
  expires: number;
  inFlight: boolean;
}

interface ActiveTunnel {
  server: Server;
  sockets: Set<Socket>;
}

async function resolveLocalBindHost(host: string): Promise<string> {
  const local = Object.values(networkInterfaces()).flatMap(entries => entries ?? []).map(entry => canonicalIp(entry.address));
  const addresses = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  const bind = addresses.find(({ address }) => local.includes(canonicalIp(address)));
  if (!bind) throw new Error("Choose an address on this machine's network interface and try again.");
  return bind.address;
}

function canonicalIp(ip: string): string {
  return isIP(ip) === 6 && !ip.includes("%") ? new URL(`http://[${ip}]`).hostname : ip;
}

function endWithFrame(socket: TLSSocket, frame: string): void {
  socket.end(frame, () => socket.destroy());
}

export class MachinesService {
  private config: MachinesConfig = { peers: [], revoked: [] };
  private initialized?: Promise<void>;
  private identity?: Promise<MachineIdentity>;
  private tail: Promise<unknown> = Promise.resolve();
  private listener?: Server;
  private tlsOptions?: TlsOptions;
  private enrolled?: ReturnType<typeof createTlsServer>;
  private listeningPort: number | null = null;
  private token?: PairingState;
  private addingFingerprint?: string;
  private issuedAt = -Infinity;
  private attempts: number[] = [];
  private error?: string;
  private stopped = false;
  private readonly lifetime = new AbortController();
  private heartbeat?: NodeJS.Timeout;
  private readonly accepted = new Map<Socket, string | undefined>();
  private readonly outgoing = new Map<string, AbortController>();
  private readonly workerControls = new Map<string, TLSSocket>();
  private rpcOwner?: { control: TLSSocket; sockets: Set<TLSSocket> };
  private readonly live = new Map<string, Partial<MachineRecord>>();
  private readonly tunnels = new Map<string, Map<TunnelTarget, ActiveTunnel>>();

  constructor(private readonly host: MachineHost) {}

  private now(): number { return this.host.now?.() ?? Date.now(); }

  private exclusive<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.tail.then(operation);
    this.tail = next.catch(() => undefined);
    return next;
  }

  private nodeIdentity(): Promise<MachineIdentity> {
    return this.identity ??= this.host.identity().catch(() => {
      this.identity = undefined;
      throw new MachineLinkError("The machine identity could not be opened in secure storage. Unlock the operating system's key store and try again.");
    });
  }

  private async save(config: MachinesConfig): Promise<void> {
    const now = this.now();
    const snapshot = {
      ...config,
      peers: config.peers.map(peer => ({ ...peer, lastSeen: this.live.get(peer.id)?.lastSeen ?? peer.lastSeen })),
      revoked: config.revoked
        .filter(peer => !revocationExpired(peer, now))
        .map(peer => peer.revokedAt === undefined ? { ...peer, revokedAt: now } : peer),
    };
    await this.host.save(snapshot);
    const before = coordinatorCertificates(this.config);
    this.config = snapshot;
    if (before.join() !== coordinatorCertificates(snapshot).join()) this.updateEnrolledContext();
  }

  private async pruneRevocations(): Promise<void> {
    const now = this.now();
    if (this.config.revoked.some(peer => peer.revokedAt === undefined || revocationExpired(peer, now))) {
      await this.save(this.config);
    }
  }

  start(): Promise<void> {
    return this.initialized ??= this.exclusive(async () => {
      this.config = await this.host.load();
      if (this.stopped) return;
      await this.pruneRevocations();
      if (this.stopped) return;
      if (this.config.share && this.host.sharingAllowed()) {
        try {
          await this.openListener(this.config.share);
        } catch (error) {
          this.error = (error as Error).message;
        }
      }
      if (this.stopped) return;
      this.heartbeat = setInterval(() => {
        const now = this.now();
        if (this.config.revoked.some(peer => revocationExpired(peer, now))) {
          void this.exclusive(() => this.pruneRevocations()).catch(() => {
            console.warn("[machines] Could not prune expired revocations. Check that the app data folder is writable.");
          });
        }
        this.reconnect();
      }, MACHINE_PING_INTERVAL_MS).unref();
      this.reconnect();
    }).catch(error => {
      this.initialized = undefined;
      throw error;
    });
  }

  async list(): Promise<MachineRecord[]> {
    await this.start();
    return this.config.peers.map(({ certificate: _certificate, ...peer }) => ({ ...peer, status: "offline", ...this.live.get(peer.id) }));
  }

  async status(): Promise<MachinesStatus> {
    const machines = await this.list();
    return {
      sharing: this.listener !== undefined,
      sharingAllowed: this.host.sharingAllowed(),
      host: this.config.share?.host ?? null, port: this.listeningPort,
      hardware: localHardware(), machines,
      ...(this.error ? { error: this.error } : {}),
    };
  }

  async enable(host: string): Promise<MachinesStatus> {
    await this.start();
    await this.exclusive(async () => {
      if (!this.host.sharingAllowed()) throw new Error(SHARING_BLOCKED);
      if (!validMachineHost(host)) throw new Error("Enter a local network address or hostname, then try again.");
      if (this.listener && this.config.share?.host === host) return;
      if (this.listener) throw new Error("Turn off Share this machine before changing its network address.");
      const port = await this.openListener({ host, port: this.host.port ?? WORKER_PORT });
      try {
        await this.save({ ...this.config, share: { host, port } });
      } catch {
        this.closeListener();
        throw new Error("The sharing setting could not be saved. Check that the app data folder is writable and try again.");
      }
      this.error = undefined;
    });
    return this.status();
  }

  async disable(): Promise<MachinesStatus> {
    await this.start();
    await this.exclusive(async () => {
      this.closeListener();
      this.error = undefined;
      try {
        await this.save({ ...this.config, share: undefined });
      } catch {
        throw new Error("Sharing stopped for this session. The setting could not be saved. Check that the app data folder is writable before restarting.");
      }
    });
    return this.status();
  }

  async issueToken(): Promise<MachinePairingToken> {
    await this.start();
    return this.exclusive(async () => {
      const now = this.now();
      if (!this.host.sharingAllowed()) throw new Error(SHARING_BLOCKED);
      const share = this.config.share;
      if (!this.listener || !share) throw new Error("Turn on Share this machine before creating a pairing token.");
      if (this.config.peers.some(peer => peer.role === "coordinator")) {
        throw new Error("This machine already has a coordinator. Remove it before pairing another.");
      }
      if (now - this.issuedAt < SOCKET_TIMEOUT_MS || this.token?.inFlight) {
        throw new Error("A pairing token was just created or is in use. Wait a few seconds and try again.");
      }
      const identity = await this.nodeIdentity();
      const secret = randomBytes(16);
      this.token = { secret, expires: now + MACHINE_TOKEN_LIFETIME_MS, inFlight: false };
      this.issuedAt = now;
      return {
        token: encodeMachineToken({ ...share, certificateFingerprint: identity.fingerprint, secret: secret.toString("base64url") }),
        expiresAt: new Date(this.token.expires).toISOString(),
      };
    });
  }

  async add(token: string): Promise<MachineRecord> {
    const remote = parseMachineToken(token);
    await this.start();
    if (this.stopped) throw new Error(LINK_ERROR);
    if (this.addingFingerprint) throw new Error("A machine is being paired. Wait for it to finish, then try again.");
    this.addingFingerprint = remote.certificateFingerprint;
    try {
      const identity = await this.nodeIdentity();
      if (remote.certificateFingerprint === identity.fingerprint) {
        throw new Error("This token belongs to this machine. Paste it on the machine that will run the models.");
      }
      if (this.config.peers.some(peer => peer.certificateFingerprint === remote.certificateFingerprint)) {
        throw new Error("This machine is already paired. Remove it before pairing again.");
      }
      if (this.config.peers.length >= MAX_RECORDS) throw new Error("The machine list is full. Remove a machine and try again.");
      const socket = await connectMachine(remote, identity, PAIRING_ALPN, this.lifetime.signal);
      try {
        const hello = await this.host.hello();
        // The peer certificate was pinned above. TLS already proved possession of our own certificate.
        writeFrame(socket, { type: "pair", secret: remote.secret, hello });
        const response = await readFrame(socket).catch(() => {
          throw new Error("The machine did not confirm pairing. If it lists this coordinator, remove it there. Then create a new token and try again.");
        });
        if (response.type === "token-expired") throw new Error(TOKEN_FAILURE);
        if (response.type === "secret-refused") throw new Error(PAIR_FAILURE);
        if (response.type === "pairing-busy") throw new Error("Too many pairing attempts. Wait one minute and try again.");
        if (response.type !== "paired" || !validPairId(response.id)) {
          throw new Error("The machine did not confirm pairing. Update OpenAdminOS on both machines and try a new token.");
        }
        const info = parseHello(response.hello);
        const record = this.record(response.id, remote, "worker", info);
        try {
          await this.exclusive(async () => {
            if (this.stopped) throw new Error(LINK_ERROR);
            await this.save({
              ...this.config, peers: [...this.config.peers, record],
              revoked: this.config.revoked.filter(peer => peer.certificateFingerprint !== record.certificateFingerprint),
            });
          });
        } catch {
          throw new Error("The pairing could not be saved. Remove this coordinator on the other machine, check that the app data folder is writable, then pair again.");
        }
        this.reconnect();
        return record;
      } finally {
        socket.destroy();
      }
    } finally {
      this.addingFingerprint = undefined;
    }
  }

  private record(
    id: string, address: Pick<MachineRecord, "host" | "port" | "certificateFingerprint">,
    role: MachineRecord["role"], hello: MachineHello,
  ): MachineRecord {
    const pairedAt = new Date(this.now()).toISOString();
    return {
      id, host: address.host, port: address.port, certificateFingerprint: address.certificateFingerprint,
      name: hello.name, role, pairedAt, lastSeen: pairedAt, status: "offline",
    };
  }

  async remove(id: string): Promise<MachinesStatus> {
    if (!validPairId(id)) throw new Error("Select a paired machine from the list, then try removing it again.");
    await this.start();
    await this.exclusive(async () => {
      const peer = this.config.peers.find(entry => entry.id === id);
      if (!peer) return;
      await this.forget(peer, true);
    });
    this.reconnect();
    return this.status();
  }

  private async forget(peer: SavedPeer, notify: boolean, except?: Socket): Promise<void> {
    if (!this.config.peers.some(entry => entry.id === peer.id)) return;
    try {
      await this.save({
        ...this.config, peers: this.config.peers.filter(entry => entry.id !== peer.id),
        revoked: notify
          ? [...this.config.revoked.filter(entry => entry.certificateFingerprint !== peer.certificateFingerprint),
            { ...peer, revokedAt: this.now() }]
          : this.config.revoked,
      });
    } catch {
      throw new Error("The pairing removal could not be saved. Check that the app data folder is writable, then try again.");
    }
    this.outgoing.get(peer.id)?.abort();
    if (peer.role === "worker") this.host.workerOffline?.(peer.id, this.live.get(peer.id)?.name ?? peer.name);
    this.live.delete(peer.id);
    for (const [socket, id] of this.accepted) {
      if (id === peer.id && socket !== except) socket.destroy();
    }
    this.closeTunnels(peer.id);
    if (peer.role === "worker") this.host.workersChanged?.();
  }

  private async openListener({ host, port }: ShareConfig): Promise<number> {
    if (this.stopped) throw new Error(LINK_ERROR);
    const identity = await this.nodeIdentity();
    let bind: string;
    try {
      bind = await (this.host.resolveBindHost ?? resolveLocalBindHost)(host);
    } catch {
      throw new Error("The sharing address is unavailable. Choose an address on this machine's network interface and try again.");
    }
    if (this.stopped) throw new Error(LINK_ERROR);
    this.tlsOptions = {
      cert: identity.cert, key: identity.key, minVersion: "TLSv1.3", maxVersion: "TLSv1.3",
      requestCert: true, handshakeTimeout: SOCKET_TIMEOUT_MS,
      secureOptions: constants.SSL_OP_NO_TICKET, allowHalfOpen: true,
    };
    this.updateEnrolledContext();
    const enrollment = createTlsServer({
      ...this.tlsOptions, rejectUnauthorized: false,
      ALPNCallback: ({ protocols }) => protocols.includes(PAIRING_ALPN) ? PAIRING_ALPN : undefined,
    }, socket => this.accept(socket));
    // Both TLS handlers use one TCP listener. With a live token and no coordinator,
    // offer only enrollment. Otherwise require a pinned leaf during TLS negotiation.
    const server = createServer({ allowHalfOpen: true }, socket => {
      if (!this.listener || !this.config.share || !this.host.sharingAllowed()) {
        socket.destroy();
        return;
      }
      this.accepted.set(socket, undefined);
      socket.once("close", () => this.accepted.delete(socket));
      const handler = this.token && this.token.expires > this.now() ? enrollment : this.enrolled;
      if (handler) handler.emit("connection", socket);
      else socket.destroy();
    });
    server.maxConnections = MAX_CONNECTIONS;
    try {
      this.listeningPort = await listen(server, bind, port);
      if (this.stopped) throw new Error(LINK_ERROR);
    } catch {
      server.close();
      for (const socket of this.accepted.keys()) socket.destroy();
      this.listeningPort = null;
      throw new Error(`The machine could not listen on port ${port}. Check the network address, firewall and whether another app uses the port, then try again.`);
    }
    server.on("error", () => {
      if (this.listener !== server) return;
      this.error = `The sharing listener on port ${port} stopped. Check the network address and turn Share this machine on again.`;
      this.closeListener();
    });
    this.listener = server;
    return this.listeningPort;
  }

  private updateEnrolledContext(): void {
    if (!this.tlsOptions) return;
    this.enrolled = createTlsServer({
      ...this.tlsOptions, rejectUnauthorized: true, ca: coordinatorCertificates(this.config),
      ALPNCallback: ({ protocols }) => protocols.includes(MACHINE_ALPN) ? MACHINE_ALPN : undefined,
    }, socket => this.accept(socket));
  }

  private closeListener(): void {
    this.token = undefined;
    this.listener?.close();
    this.listener = undefined;
    this.enrolled = undefined;
    this.tlsOptions = undefined;
    this.listeningPort = null;
    this.releaseRpc();
    for (const socket of this.accepted.keys()) socket.destroy();
  }

  private accept(socket: TLSSocket): void {
    socket.setTimeout(this.host.socketTimeoutMs ?? SOCKET_TIMEOUT_MS, () => socket.destroy());
    socket.on("error", () => socket.destroy());
    if (!this.listener || !this.config.share || !this.host.sharingAllowed()) {
      socket.destroy();
      return;
    }
    const fingerprint = peerFingerprint(socket);
    if (!fingerprint) {
      socket.destroy();
      return;
    }
    const peer = this.config.peers.find(entry => entry.role === "coordinator" && entry.certificateFingerprint === fingerprint);
    const now = this.now();
    const revoked = this.config.revoked.find(entry =>
      entry.role === "coordinator" && entry.certificateFingerprint === fingerprint && !revocationExpired(entry, now));
    socket.setNoDelay(true);
    // Recheck the exact leaf against current state before accepting application frames.
    if (socket.alpnProtocol === MACHINE_ALPN && peer) {
      this.trackAccepted(socket, peer.id);
      void this.servePeer(socket, peer).catch(() => socket.destroy());
    } else if (socket.alpnProtocol === MACHINE_ALPN && revoked) {
      endWithFrame(socket, JSON.stringify({ type: "revoked", id: revoked.id }) + "\n");
    } else if (socket.alpnProtocol === PAIRING_ALPN) {
      this.trackAccepted(socket);
      void this.pairWorker(socket, fingerprint).catch(() => socket.destroy());
    } else {
      socket.destroy();
    }
  }

  private trackAccepted(socket: TLSSocket, id?: string): void {
    this.accepted.set(socket, id);
    socket.once("close", () => this.accepted.delete(socket));
  }

  private async pairWorker(socket: TLSSocket, fingerprint: string): Promise<void> {
    const leaf = new X509Certificate(socket.getPeerCertificate().raw);
    if (!leaf.checkIssued(leaf) || !leaf.verify(leaf.publicKey) ||
        leaf.ca || leaf.publicKey.asymmetricKeyDetails?.namedCurve !== "prime256v1") {
      socket.destroy();
      return;
    }
    const now = this.now();
    const token = this.token;
    if (!token || token.expires <= now) {
      endWithFrame(socket, '{"type":"token-expired"}\n');
      return;
    }
    this.attempts = this.attempts.filter(at => now - at < 60_000);
    if (this.attempts.length >= 5) {
      endWithFrame(socket, '{"type":"pairing-busy"}\n');
      return;
    }
    this.attempts.push(now);
    const frame = await readFrame(socket);
    if (frame.type !== "pair" || typeof frame.secret !== "string" || !validMachineSecret(frame.secret) ||
        !timingSafeEqual(token.secret, Buffer.from(frame.secret, "base64url"))) {
      endWithFrame(socket, '{"type":"secret-refused"}\n');
      return;
    }
    const hello = parseHello(frame.hello);
    if (token.inFlight) {
      endWithFrame(socket, '{"type":"token-expired"}\n');
      return;
    }
    token.inFlight = true;
    try {
      const local = await this.host.hello(socket.localAddress);
      await this.exclusive(async () => {
        if (this.token !== token || token.expires <= this.now() || socket.destroyed ||
            !this.host.sharingAllowed() || this.config.peers.length >= MAX_RECORDS || this.addingFingerprint === fingerprint ||
            this.config.peers.some(peer => peer.role === "coordinator" || peer.certificateFingerprint === fingerprint)) {
          endWithFrame(socket, '{"type":"token-expired"}\n');
          return;
        }
        // Coordinators do not listen. Port zero records that there is no dial-back endpoint.
        const record = {
          ...this.record(randomUUID(), {
            host: socket.remoteAddress ?? "unknown", port: 0, certificateFingerprint: fingerprint,
          }, "coordinator", hello),
          certificate: leaf.toString(),
        };
        await this.save({
          ...this.config, peers: [...this.config.peers, record],
          revoked: this.config.revoked.filter(entry => entry.certificateFingerprint !== fingerprint),
        });
        this.token = undefined;
        endWithFrame(socket, JSON.stringify({ type: "paired", id: record.id, hello: local }) + "\n");
      });
    } finally {
      token.inFlight = false;
    }
  }

  private markOnline(peer: MachineRecord, hello: MachineHello, rttMs?: number): void {
    const previous = this.live.get(peer.id);
    this.live.set(peer.id, { status: "online", name: hello.name, hello, rttMs, lastSeen: new Date(this.now()).toISOString() });
    if (peer.role === "worker" && (previous?.status !== "online" || previous.name !== hello.name ||
        previous.hello?.readyServers.join(",") !== hello.readyServers.join(","))) this.host.workersChanged?.();
  }

  private markOffline(id: string, error?: string): void {
    const peer = this.config.peers.find(peer => peer.id === id);
    if (!peer) return;
    const previous = this.live.get(id);
    this.live.set(id, { ...previous, status: "offline", rttMs: undefined, error });
    if (peer.role === "worker" && previous?.status === "online") {
      this.host.workerOffline?.(id, previous.name ?? peer.name);
      this.host.workersChanged?.();
    }
  }

  private async servePeer(socket: TLSSocket, peer: SavedPeer): Promise<void> {
    const frame = await readFrame(socket);
    if (frame.id !== peer.id || !this.config.peers.some(entry => entry.id === peer.id)) {
      socket.destroy();
      return;
    }
    if (frame.type === "revoke") {
      // Keep a revocation marker so a lost acknowledgement is recoverable.
      await this.exclusive(() => this.forget(peer, true, socket));
      endWithFrame(socket, JSON.stringify({ type: "revoked", id: peer.id }) + "\n");
      return;
    }
    if (frame.type === "tunnel") {
      await this.serveTunnel(socket, frame.target, peer.id);
      return;
    }
    if (frame.type !== "hello") {
      socket.destroy();
      return;
    }
    const remote = parseHello(frame.hello);
    let local = await this.host.hello(socket.localAddress);
    if (socket.destroyed) return;
    const previous = this.workerControls.get(peer.id);
    if (previous) {
      if (this.rpcOwner?.control === previous) this.releaseRpc();
      previous.destroy();
    }
    this.workerControls.set(peer.id, socket);
    socket.once("close", () => {
      if (this.workerControls.get(peer.id) !== socket) return;
      this.workerControls.delete(peer.id);
      if (this.rpcOwner?.control === socket) this.releaseRpc();
      this.markOffline(peer.id);
    });
    this.markOnline(peer, remote);
    socket.setTimeout(0);
    writeFrame(socket, { type: "hello", hello: local });
    let lastPing = 0;
    let nextProbe = performance.now() + MACHINE_PING_INTERVAL_MS;
    while (!socket.destroyed) {
      const ping = await readFrame(socket, HEARTBEAT_TIMEOUT_MS);
      if (ping.type !== "ping" || typeof ping.seq !== "number" || !Number.isSafeInteger(ping.seq) || ping.seq <= lastPing) {
        throw new Error(LINK_ERROR);
      }
      lastPing = ping.seq;
      const refreshed = parseHello(ping.hello);
      this.markOnline(peer, refreshed);
      writeFrame(socket, { type: "pong", seq: ping.seq, hello: local });
      // Keep the probe out of the round-trip measurement and bound its frequency.
      if (performance.now() >= nextProbe) {
        nextProbe = performance.now() + MACHINE_PING_INTERVAL_MS;
        void this.host.hello(socket.localAddress).then(hello => { local = hello; }).catch(() => socket.destroy());
      }
    }
  }

  private reconnect(): void {
    if (this.stopped) return;
    const now = this.now();
    const pending = this.config.revoked.filter(peer => !revocationExpired(peer, now));
    for (const peer of [...this.config.peers, ...pending]) {
      if (peer.role !== "worker" || this.outgoing.has(peer.id)) continue;
      const abort = new AbortController();
      this.outgoing.set(peer.id, abort);
      const revoked = this.config.revoked.includes(peer);
      void this.runOutgoing(peer, revoked, abort.signal).catch(error => {
        if (!revoked && !abort.signal.aborted) this.markOffline(peer.id,
          error instanceof MachineLinkError ? error.message :
            `The link to ${peer.name} on port ${peer.port} stopped responding. Check that sharing is on, the machine is awake and the firewall permits that port.`);
      }).finally(() => {
        this.outgoing.delete(peer.id);
        if (abort.signal.aborted) this.reconnect();
      });
    }
  }

  private async runOutgoing(peer: MachineRecord, revoked: boolean, signal: AbortSignal): Promise<void> {
    const socket = await connectMachine(peer, await this.nodeIdentity(), MACHINE_ALPN, signal);
    try {
      socket.setNoDelay(true);
      let local = revoked ? undefined : await this.host.hello();
      writeFrame(socket, revoked ? { type: "revoke", id: peer.id } : { type: "hello", id: peer.id, hello: local });
      const response = await readFrame(socket);
      if (response.type === "revoked" && response.id === peer.id) {
        await this.exclusive(async () => {
          if (!revoked) await this.forget(peer, false);
          else await this.save({ ...this.config, revoked: this.config.revoked.filter(entry => entry.id !== peer.id) });
        });
        return;
      }
      if (revoked || response.type !== "hello") throw new Error(LINK_ERROR);
      let remote = parseHello(response.hello);
      let lastPong = performance.now();
      let seq = 0;
      let acknowledged = 0;
      const pending = new Map<number, number>();
      const ping = () => {
        if (machineHealth(lastPong, performance.now()) === "offline") {
          socket.destroy();
          return;
        }
        pending.set(++seq, performance.now());
        writeFrame(socket, { type: "ping", seq, hello: local });
        void this.host.hello().then(hello => { local = hello; }).catch(() => socket.destroy());
      };
      this.markOnline(peer, remote);
      socket.setTimeout(0);
      ping();
      const timer = setInterval(ping, MACHINE_PING_INTERVAL_MS);
      try {
        while (!socket.destroyed) {
          const pong = await readFrame(socket, HEARTBEAT_TIMEOUT_MS);
          const pingSeq = typeof pong.seq === "number" ? pong.seq : -1;
          const sentAt = pending.get(pingSeq);
          if (pong.type !== "pong" || sentAt === undefined || pingSeq <= acknowledged) throw new Error(LINK_ERROR);
          remote = parseHello(pong.hello);
          lastPong = performance.now();
          acknowledged = pingSeq;
          for (const key of pending.keys()) if (key <= acknowledged) pending.delete(key);
          this.markOnline(peer, remote, lastPong - sentAt);
        }
      } finally {
        clearInterval(timer);
        this.markOffline(peer.id);
        this.disconnectTunnelStreams(peer.id);
      }
    } finally {
      socket.destroy();
    }
  }

  private releaseRpc(): void {
    const owner = this.rpcOwner;
    if (!owner) return;
    this.rpcOwner = undefined;
    for (const socket of owner.sockets) socket.destroy();
    this.host.stopRpc?.();
  }

  private async rpcTunnelPort(remote: TLSSocket, id: string): Promise<number | undefined> {
    const control = this.workerControls.get(id);
    if (!control || control.destroyed || !this.host.startRpc || !this.host.rpcPort) return undefined;
    if (this.rpcOwner && this.rpcOwner.control !== control) return undefined;
    const owner = this.rpcOwner ??= { control, sockets: new Set() };
    owner.sockets.add(remote);
    remote.setTimeout(LLAMA_INSTALL_TIMEOUT_MS + 35_000);
    const release = () => {
      owner.sockets.delete(remote);
      if (this.rpcOwner === owner && owner.sockets.size === 0) this.releaseRpc();
    };
    remote.once("close", release);
    try {
      await this.host.startRpc();
      if (remote.destroyed || this.rpcOwner !== owner || control.destroyed) return undefined;
      return this.host.rpcPort();
    } catch (error) {
      release();
      if (error instanceof LlamaDownloadDisabledError) throw error;
      return undefined;
    }
  }

  private async serveTunnel(remote: TLSSocket, target: unknown, id: string): Promise<void> {
    let port: number | undefined;
    try {
      port = isModelServer(target) ? MODEL_TARGETS[target].port
        : target === "rpc" ? await this.rpcTunnelPort(remote, id) : undefined;
    } catch (error) {
      if (!(error instanceof LlamaDownloadDisabledError)) throw error;
      endWithFrame(remote, '{"type":"llama-download-disabled"}\n');
      return;
    }
    if (!port) {
      endWithFrame(remote, '{"type":"target-refused"}\n');
      return;
    }
    remote.setTimeout(this.host.socketTimeoutMs ?? SOCKET_TIMEOUT_MS);
    const local = createConnection({ host: LOOPBACK, port, allowHalfOpen: true });
    local.on("error", () => local.destroy());
    remote.once("close", () => { if (!remote.readableEnded) local.destroy(); });
    try {
      await once(local, "connect", { signal: AbortSignal.timeout(SOCKET_TIMEOUT_MS) });
    } catch {
      local.destroy();
      endWithFrame(remote, '{"type":"target-unavailable"}\n');
      return;
    }
    if (remote.destroyed) {
      local.destroy();
      return;
    }
    remote.setTimeout(0);
    writeFrame(remote, { type: "tunnel-ready" });
    pipeTunnel(local, remote);
  }

  async openTunnel(id: string, target: TunnelTarget, onTunnelFailure?: (phase: "connect" | "disconnect", reason?: "llama-download-disabled") => void): Promise<{ port: number; close(): void }> {
    await this.start();
    return this.exclusive(async () => {
      const peer = this.config.peers.find(entry => entry.id === id && entry.role === "worker");
      if (this.stopped || !peer) throw new Error("The worker is not paired. Pair it before opening a model connection.");
      if (!isModelServer(target) && target !== "rpc") {
        throw new Error("That machine target is unavailable. Select one of its supported local model servers.");
      }
      const tunnels = this.tunnels.get(id) ?? new Map<TunnelTarget, ActiveTunnel>();
      const existing = tunnels.get(target);
      if (existing) {
        const address = existing.server.address();
        if (address && typeof address === "object") {
          return { port: address.port, close: () => this.closeTunnel(id, target, existing) };
        }
      }
      const sockets = new Set<Socket>();
      const connectedRpc = new Set<Socket>();
      const server = createServer({ allowHalfOpen: true }, local => {
        local.pause();
        sockets.add(local);
        local.once("close", () => sockets.delete(local));
        local.on("error", () => local.destroy());
        const connected = (remote: TLSSocket) => {
          if (target !== "rpc") return;
          connectedRpc.add(remote);
          remote.once("close", () => {
            connectedRpc.delete(remote);
            if (server.listening && connectedRpc.size === 0) onTunnelFailure?.("disconnect");
          });
        };
        void this.connectTunnel(peer, target, local, sockets, connected).catch(error => {
          if (!local.destroyed && server.listening) {
            onTunnelFailure?.("connect", error instanceof LlamaDownloadDisabledError ? "llama-download-disabled" : undefined);
          }
          local.destroy();
        });
      });
      server.maxConnections = MAX_CONNECTIONS;
      const tunnel = { server, sockets };
      let port: number;
      try {
        port = await listen(server, LOOPBACK, 0);
      } catch {
        server.close();
        throw new Error("The local model tunnel could not listen. Restart OpenAdminOS and try again.");
      }
      server.on("error", () => this.closeTunnel(id, target, tunnel));
      tunnels.set(target, tunnel);
      this.tunnels.set(id, tunnels);
      return { port, close: () => this.closeTunnel(id, target, tunnel) };
    });
  }

  private async connectTunnel(
    peer: MachineRecord, target: TunnelTarget, local: Socket, sockets: Set<Socket>, connected: (remote: TLSSocket) => void,
  ): Promise<void> {
    const abort = new AbortController();
    const cancel = () => abort.abort();
    local.once("close", cancel);
    const remote = await connectMachine(peer, await this.nodeIdentity(), MACHINE_ALPN, AbortSignal.any([abort.signal, this.lifetime.signal]));
    sockets.add(remote);
    remote.once("close", () => sockets.delete(remote));
    try {
      writeFrame(remote, { type: "tunnel", id: peer.id, target });
      if (target === "rpc") remote.setTimeout(0);
      const response = await readFrame(remote, target === "rpc" ? LLAMA_INSTALL_TIMEOUT_MS + 35_000 : SOCKET_TIMEOUT_MS);
      if (target === "rpc" && response.type === "llama-download-disabled") throw new LlamaDownloadDisabledError();
      if (response.type !== "tunnel-ready" || local.destroyed) throw new Error(LINK_ERROR);
      remote.setTimeout(0);
      connected(remote);
      pipeTunnel(local, remote);
      // The TLS connection is now owned by the two stream lifecycles.
      local.off("close", cancel);
    } catch (error) {
      remote.destroy();
      throw error;
    }
  }

  private closeTunnel(id: string, target: TunnelTarget, tunnel: ActiveTunnel): void {
    const tunnels = this.tunnels.get(id);
    if (tunnels?.get(target) !== tunnel) return;
    tunnel.server.close();
    for (const socket of tunnel.sockets) socket.destroy();
    tunnels.delete(target);
    if (!tunnels.size) this.tunnels.delete(id);
  }

  private disconnectTunnelStreams(id: string): void {
    for (const tunnel of this.tunnels.get(id)?.values() ?? []) {
      for (const socket of tunnel.sockets) socket.destroy();
    }
  }

  private closeTunnels(id: string): void {
    for (const [target, tunnel] of this.tunnels.get(id) ?? []) this.closeTunnel(id, target, tunnel);
  }

  stop(): void {
    this.stopped = true;
    this.lifetime.abort();
    clearInterval(this.heartbeat);
    for (const abort of this.outgoing.values()) abort.abort();
    this.closeListener();
    for (const id of this.tunnels.keys()) this.closeTunnels(id);
  }
}

function revocationExpired(peer: RevokedPeer, now: number): boolean {
  return peer.revokedAt !== undefined && now - peer.revokedAt >= REVOCATION_RETENTION_MS;
}

function coordinatorCertificates(config: MachinesConfig): string[] {
  return [...config.peers, ...config.revoked].flatMap(peer =>
    peer.role === "coordinator" && peer.certificate ? [peer.certificate] : []);
}
