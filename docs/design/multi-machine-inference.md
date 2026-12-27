# Multi-machine local inference

Status: decided 2026-12-10 (see [Decisions](#decisions)); implementation in progress as a stack of draft PRs. Date: 2026-12-10.

## Problem

Admins who want to stay local are capped by the memory of one machine. A
32 GB laptop runs an 8B model well, a 14B model tightly, and a 70B model not at
all. Many admins have a second or third machine nearby: a gaming PC with an
RTX card, a Mac mini, a spare workstation. This feature lets them pair those
machines with one OpenAdminOS instance and use their GPUs and memory from it,
while prompts and tenant data stay on machines they own.

There are two different things here, and they should not be confused:

1. **Route to another machine.** A whole model runs on a paired machine, and
   this instance sends requests to it. This is what NVIDIA's Personal AI
   Router does ("PAIR kombiniert sie nicht zu einer virtuellen GPU", the
   devices stay separate systems), and it is what LM Studio's LM Link does
   ("does not pool RAM or VRAM"). Each model is capped by the memory of one
   machine, and tokens/s is that machine's native speed.
2. **Split one model across machines.** The layers of one model are spread
   over several machines, so the pool runs a model none of them can hold
   alone. This is llama.cpp RPC, exo and vLLM pipeline parallel. Speed is lower
   than one machine with the same total memory would give, and it is bound by
   network latency.

The request was (2). The inspiration does (1). This design covers both,
because they share pairing, identity, the encrypted link and the machine list,
and both ship together (D1).

## Non-goals

- No model catalog and no router. The local model explorer owns the catalog
  and hardware fit (`modelCatalog`, `hardwareProfile`). The model advisor
  (PR #323, `model-fit`) owns choosing between local and hosted models.
  Paired machines and the pool appear as more local providers that both can
  see.
- No pooling with other people's machines and no pooling over the public
  internet without a private overlay such as Tailscale (D4).
- No tenant access on worker machines. Workers run models or layers. They never
  hold a Graph token, never run an agent, and never show a chat.

## What the repo does today

- `packages/runtime/src/llm-openai-compatible.ts` is a shared adapter for any
  server that speaks `GET /models` and `POST /chat/completions`. LM Studio and
  Lemonade are each a small `OpenAiCompatibleServer` definition on top of it
  (`llm-lm-studio.ts`, `llm-lemonade.ts`). Ollama has its own adapter.
- `classifyOpenAiCompatibleEndpoint` treats only `localhost` and loopback
  addresses as local. Any other host counts as not local. That check backs the
  "No data leaves this device" copy, and the design keeps it: every endpoint
  the app calls stays on loopback, and node traffic goes through a tunnel the
  app owns.
- Adding a local provider touches about 18 files: the `ProviderId` union,
  `providerCatalog` in `packages/agent-sdk/src/index.ts`, the
  `schemas/policy.schema.json` provider enum, `model-scan.ts`,
  `provider-detail.ts`, Settings, the model choice and provider detection.
  Lemonade (a80767e9, 32289899) is the template.
- No hardware probe exists on `main`: nothing reads RAM, VRAM or GPU.
  `hardwareProfile` and `modelCatalog` are expected from the local model
  explorer, which has no branch or PR as of this date. This design codes
  against the interface described below and does not build its own.
- The model advisor's `modelFitLocalCandidates`
  (`apps/desktop/src/shared/model-fit.ts`) offers the models of every ready
  provider with `isLocal: true`, ordered by `modelSizeBillions`. A paired
  machine or the pool becomes an advisor candidate with no advisor change.
- The MCP gateway (`apps/desktop/electron/gateway/`) pairs clients with
  per-client tokens, can revoke them, and binds only to `127.0.0.1`. It is the
  UX precedent for pairing. Node pairing needs more than that, because node
  traffic crosses the network. The sandbox pairing PRs (#197, #199: pinned TLS)
  are the closest precedent. They are open, not merged, and this design should
  share their certificate and pinning code if they land first.

## Backend options

Facts were checked against primary sources on 2026-12-10 (see [Sources](#sources)).

| Backend | Windows | macOS (Apple Silicon) | Linux | Install friction | OpenAI-compatible API | Built-in auth / encryption | Worker drops mid-run |
|---|---|---|---|---|---|---|---|
| **llama.cpp RPC** (`ggml-rpc-server` + `llama-server --rpc`) | Yes, prebuilt zips (CUDA, Vulkan, CPU) | Yes (Metal) | Yes (CUDA, Vulkan, HIP, CPU) | Low: one binary per node, no Python | Yes (`llama-server`, `--api-key`) | **None.** README: "fragile and insecure … Never run the RPC server on an open network" | Request fails, server must restart |
| **exo** | No (tracking issue #606; WIP community PR via llama-server RPC) | Best supported (MLX) | CPU only today | Medium: Python | Yes (OpenAI, Ollama, Claude APIs) | Not documented as authenticated | Re-partitions in some cases |
| **vLLM + Ray** pipeline parallel | No | Plugin only (vllm-metal), multi-Mac experimental | Yes, CUDA | High: Python, CUDA, Ray cluster | Yes | Ray: "expects to run in a safe network environment"; history of unauthenticated RCE (ShadowRay) | Ray restarts actors, request fails |
| **MLX distributed** | No | Yes | No | Medium | Via wrappers | None | Fails |
| **Ollama** | Splits only across GPUs inside one machine. RPC PRs (#6729, #10844) are unmerged, and forks exist | | | | | | |
| **LM Studio LM Link** | Routes to whole models on remote machines over Tailscale `tsnet`, tied to an LM Studio account. Does not pool memory | | | | | | |

**Recommendation for the split backend: llama.cpp RPC** (D2).

- It is the only option that runs on all three OSes with prebuilt binaries
  and mixed GPUs (CUDA, Metal, Vulkan) in one pool.
- It uses GGUF, the same format LM Studio downloads and Ollama stores, so
  admins reuse models they already have.
- `llama-server` is OpenAI-compatible and supports `--api-key`, so it plugs
  into the existing `OpenAiCompatibleServer` adapter like Lemonade.
- Its MIT license matches ours.
- Its security weakness is total, but it is easy to contain: the protocol has
  no auth, so we never expose it. Bind it to `127.0.0.1` and carry it through
  our own mutual-TLS tunnel (below).
- Protocol fragility is the real cost. Client and server must run the **same
  llama.cpp build**, because the RPC protocol is not backward compatible and
  at least one mismatch passed the handshake and then segfaulted (issue
  #20259). OpenAdminOS must therefore control the exact build on every node
  (D3).

exo is the better experience on a cluster of Macs, but without Windows it
fails the platform requirement. vLLM and Ray are Linux and CUDA only and
carry a cluster attack surface we would have to wall off. Revisit exo if it
ships Windows support.

**Routing backend** (whole models on a paired machine): no new engine. The
worker exposes its own Ollama, LM Studio or Lemonade server (already running on
its loopback) through the same tunnel, and this instance sees it as a provider.

## Network reality

- Splitting a model is latency-bound, not bandwidth-bound, for generation.
  Each token needs network round trips between pipeline stages, while the data
  per token is small (one hidden-state vector, about 16–32 KB for a 70B model).
  Measured numbers:
  - Two RTX 3090s: 50 tok/s with both cards in one machine, 37 tok/s over RPC
    on 10 GbE, 38 tok/s on 50 GbE, and 38 tok/s over RPC on localhost. The cost
    is RPC overhead, not bandwidth.
  - Mac Studio plus a DGX Blackwell on 10 GbE, Qwen2.5-72B Q4_K_M: generation
    fell from 11.1 tok/s (local) to 5.9 tok/s.
  - An ordinary home LAN, 72B with a 12 GB remote GPU: 4.9–5.5 tok/s, against
    3.2 tok/s with partial CPU offload on one machine.
- **Loading** is bandwidth-bound. Weights are sent from the coordinator to
  each worker at load unless the worker has a cache (`ggml-rpc-server -c`). At
  1 GbE that is about 6 minutes for a 40 GB model on first load. Turning the
  cache on makes later loads local.
- **Minimum** (D5): wired 1 GbE between nodes and a round-trip time under
  5 ms. 2.5 GbE or 10 GbE is recommended. Wi-Fi works, but jitter and
  latency spikes make generation stutter, so the app warns and does not block.
- **Tailscale**: a direct WireGuard path on the same LAN adds little. A DERP
  relay path adds tens of milliseconds for every round trip, which makes split
  inference unusable, although routing to a whole model on another machine
  stays fine. The app measures round-trip time and refuses to start a split
  when it is above a threshold, naming the machine and the measured time.
- The honest framing for admins: a pool lets you run a model you could not run
  at all, at reading speed (about 5–15 tok/s for 70B-class models). It does not
  make a model you can already run faster. The UI says that before the first
  start.

## User flow

1. **On the worker** (the machine with spare GPU or RAM): install OpenAdminOS,
   open Settings → Local models → Machines (D6), and turn on **Share this
   machine**. The app shows this machine's memory and GPU, then shows a pairing
   token that expires after 10 minutes, as copyable text and as a QR code.
   Sharing is off by default. Nothing listens on the network until it is on.
   The Windows Firewall prompt is explained before it appears.
2. **On the main machine**: Settings → Local models → Machines → **Add
   machine**, then paste the token. The token carries the worker's address and
   certificate fingerprint, so this step needs no discovery. The machine
   appears with name, OS, GPU, usable memory, status, round-trip time and
   link quality.
3. **Machines view**: one row per machine, each with **Remove**. Removing a
   machine revokes it on both sides. Above the rows is a pool total: "Pooled:
   88 GB usable across 3 machines".
4. **Use a whole model on a machine** (routing slice): every paired machine
   whose Ollama, LM Studio or Lemonade is ready shows up as a provider, for
   example "Ollama on studio-pc". Its models appear in the model choice and in
   Chat.
5. **Run a model across machines** (split slice): pick a GGUF model, either an
   LM Studio download or a picked file. The list marks which models fit the
   pool, using `modelCatalog` fit once it exists, and shows how the layers
   would be split before start. **Start** launches the pooled server, which
   then shows up as "Pooled (3 machines)". **Stop** shuts it down on every
   node.
6. **A machine drops**: see [Failure handling](#failure-handling).

## Architecture

```
 main machine (coordinator)                          worker machine
 ┌───────────────────────────────────┐               ┌─────────────────────────────────┐
 │ OpenAdminOS desktop                │               │ OpenAdminOS desktop             │
 │  Chat / agents                     │               │  "Share this machine" on        │
 │    │ OpenAI-compatible over        │               │                                 │
 │    ▼ loopback, per-start API key   │   mutual TLS  │  node listener (TLS 1.3, LAN    │
 │  llama-server 127.0.0.1:R          │   1.3, pinned │  or tailnet IP, accepts only    │
 │    --rpc 127.0.0.1:a,127.0.0.1:b   │   both ways   │  pinned coordinator certs)      │
 │    │                               │               │     ├─► ggml-rpc-server         │
 │  tunnel listeners 127.0.0.1:a/b ───┼──────────────►│     │     -H 127.0.0.1 (split)  │
 │  tunnel 127.0.0.1:o ───────────────┼──────────────►│     ├─► Ollama / LM Studio on   │
 │  control channel (heartbeat) ──────┼──────────────►│     │     its loopback (routing)│
 └───────────────────────────────────┘               │     └─► control: hello, ping,   │
                                                      │           start/stop rpc        │
                                                      └─────────────────────────────────┘
```

- **Coordinator**: the instance the admin works in. It holds the machine list
  and opens one loopback tunnel listener per worker service. For a split, it
  runs `llama-server` on `127.0.0.1` with a random API key for each start,
  and `--rpc` points at the loopback tunnel ports. Neither the app's provider
  adapter nor llama.cpp ever sees a LAN address.
- **Worker**: an OpenAdminOS install with **Share this machine** turned on. It
  opens one TLS listener and forwards only to a fixed allow-list of local
  targets: its `ggml-rpc-server` on loopback, and its own local model server
  on loopback for routing. It never forwards to an arbitrary host or port. A
  worker serves one coordinator at a time.
- **One surface**: a worker is the same desktop app with a setting, which
  keeps hard constraint 5. A headless worker for Linux boxes is a later slice
  that could reuse the sandbox-host pattern (#196, #199) (D7).
- **Identity**: each install generates a long-lived self-signed node
  certificate (ECDSA P-256) the first time pairing is used. The private key is
  encrypted at rest with Electron `safeStorage`, like the gateway and
  connector secrets.
- **Pairing**: the worker's token is
  `oaos-node:1:<host>:<port>:<worker-cert-sha256>:<secret>`. The secret is 128
  bits, single use and valid for 10 minutes. The coordinator pins the
  fingerprint from the token **before** it sends anything, so an attacker on
  the network cannot sit in the middle. It then sends the secret and its own
  certificate over that pinned channel. The worker checks the secret in
  constant time, pins the coordinator's fingerprint and burns the token. A
  long random token needs no PAKE library. A short code typed by hand would
  need SPAKE2 or similar, a new dependency (D8).
- **Discovery**: none in the first slices. The token carries `host:port`,
  which works the same on a LAN, on a tailnet IP or MagicDNS name, and across
  VLANs where mDNS does not cross. An optional mDNS "machines nearby" list is
  a later convenience that still ends in a token exchange (D8).
- **Control channel**: a small JSON protocol over the pinned TLS connection.
  It has `hello` (app version, llama.cpp build, hardware profile, which local
  servers are ready), `ping` every 5 s for liveness and round-trip time, and
  `start-rpc` and `stop-rpc`. The worker starts `ggml-rpc-server` only when its
  paired coordinator asks and stops it when the channel closes.
- **Version check**: `hello` compares app versions and llama.cpp build
  numbers. A split refuses to start on any mismatch, and the error names both
  versions and the machine to update.

## Security

- **No unauthenticated port, ever.** `ggml-rpc-server`, `llama-server` and
  the workers' local model servers bind only to loopback. The one network
  listener is TLS 1.3. The worker trusts only exact self-signed coordinator
  leaves during normal TLS negotiation and verifies the fingerprint again
  before accepting a control or tunnel frame. A separate ALPN protocol accepts
  a single enrollment frame only while a token is valid.
- The worker listener is open only while **Share this machine** is on. The
  pairing path is accepted only while a token is unexpired, and is rate-limited.
- **Least privilege on the worker.** A paired coordinator can do two things:
  run llama.cpp RPC compute on the worker and call the worker's local model
  server. It cannot run commands, read files or reach other ports. Binary
  paths and arguments are fixed on the worker side. The worker holds no tenant
  tokens or connector secrets and runs no agent.
- **What crosses the link.** Model weights at load (unless cached), and the
  activations for every token, which are derived from the prompt and so from
  tenant data. For routing, the prompt and the answer themselves. All of it
  travels only inside the TLS tunnel, and only to machines the admin paired.
- **Residual risk.** `ggml-rpc-server` parses messages from the coordinator
  and is described upstream as a proof of concept. A compromised paired
  coordinator could try to exploit it. Pinning limits that to coordinators the
  worker's owner approved, and the worker runs it as an unprivileged child
  process.
- **Supply chain.** llama.cpp binaries must be the same build on every node.
  The recommendation (D3) is to download one pinned official release per
  platform, verify its SHA-256 against a hash committed in this repo, and keep
  it under the app's data folder. It is never fetched from an unpinned URL.
- **Managed policy.** One new provider id in `schemas/policy.schema.json`
  (`machines`) lets an org block use of paired machines through the existing
  provider allow-list. A separate policy key blocks **Share this machine**, so
  managed devices cannot become workers (D9).

## Trust messaging

Today "Local · No data leaves this device" rests on the endpoint being
loopback. With paired machines, the endpoint is still loopback, but data
leaves this device for other machines the admin paired. The copy must say so
(hard constraint 1). Proposal (D10):

- Status strip: "Local · Runs on studio-pc · Encrypted link", or "Local ·
  Pooled across 3 of your machines · Encrypted link".
- Provider row: "Runs on machines you paired. Prompts leave this device only
  for those machines, over an encrypted link."
- `isLocal` stays true, so the advisor, policy and redaction treat these as
  local (D10, decided). A new `remoteMachines: string[]` field on the provider summary drives
  the copy above.

## Failure handling

Every state has designed copy and a recovery path (hard constraint 4), in the
style of `06-error-states.html`.

| Situation | Behavior | Copy (draft) |
|---|---|---|
| Worker stops answering pings (3 missed, about 15 s) | Mark it offline. Stop a running split. Fail the in-flight request. | "studio-pc stopped responding, so the pooled model was stopped. Start it again with the remaining machines, or check that studio-pc is awake and on the network." |
| Split start with a version mismatch | Refuse to start | "studio-pc runs llama.cpp b10276 and this machine runs b10301. Update OpenAdminOS on studio-pc, then try again." |
| Round-trip time too high for a split | Refuse to start, but allow routing | "The link to studio-pc takes 38 ms per round trip. A split model needs under 5 ms. Connect it by cable or on the same network, or use a model that fits on one machine." |
| Pool too small for the model | Block start; offer models that fit | "This model needs about 46 GB and the pool has 40 GB usable. Add a machine or pick a smaller quantization." |
| Pairing token expired or used | Refuse | "This pairing token expired or was already used. On the other machine, select Share this machine again to get a new token." |
| Certificate mismatch | Refuse and do not repin silently | "studio-pc presented a different identity than when it was paired. If you reinstalled OpenAdminOS there, remove it and pair it again." |
| Worker's local model server not running (routing) | Provider shows not ready | "Ollama isn't running on studio-pc. Start it there with `ollama serve`, then try again." |
| Laptop sleeps or the network changes | Same as stops answering. Reconnect on wake without re-pairing | — |

v1 does not re-split around a lost machine mid-run. llama.cpp RPC cannot, and
the request fails anyway. "Start again with the remaining machines" is one
button.

## How it plugs in

- **hardwareProfile** (explorer): each node's `hello` carries the explorer's
  `HardwareProfile` for that node, collected by the explorer's probe there.
  Until the explorer lands, the module uses a minimal structural type
  (`totalMemoryBytes`, `unifiedMemory`, `gpus: { name, vramBytes }[]`) with a
  `TODO` to import the real one. Pooled capacity is the sum of each node's
  usable memory, minus a reserve per node for the OS and other apps.
- **modelCatalog** (explorer): pass a capacity and get back what fits. The pool
  passes its pooled capacity plus a cap on the coordinator's share, and a
  routed machine passes its own profile. No catalog or fit logic lives in the
  pool module.
- **Advisor** (PR #323): routed machines and the pool are providers with
  `isLocal: true`, so `modelFitLocalCandidates` can already suggest "try the
  pooled 70B" when the local 8B falls short. The advisor only suggests a
  provider that is ready. It never starts or stops a pool.
- **Runtime**: one provider id, `machines` ("Your machines"), whose model ids
  are `<machine>/<model>` for a whole model on a paired machine and
  `pool/<model>` for the running split. The adapter dispatches by prefix: a
  routed Ollama model goes through the Ollama adapter, an LM Studio or
  Lemonade model through `OpenAiCompatibleServer`, and the pool through an
  `OpenAiCompatibleServer` for the coordinator's `llama-server`. All
  endpoints are loopback tunnel ports. One provider id keeps the app wiring
  to one Lemonade-sized change instead of a dynamic provider list.

## Slices
Routing and split ship together (D1), as three stacked draft PRs. Budgets
count added plus removed lines, tests included. A slice past about twice its
budget stops for review instead of being pushed.

1. **Link** (`feat(local-models): pair machines over a pinned mutual-TLS
   link`; base `main`; budget 1,800). Machine types in agent-sdk and the pairing
   token format, pooled capacity, health from pings, RTT gate, version check and
   layer split preview in runtime. Node identity (a
   self-signed ECDSA certificate built with `node:crypto`, the private key in
   `safeStorage`), the TLS 1.3 listener with mutual pinning, the pairing
   handshake, the control channel (`hello`, `ping`), and tunnels limited to
   an allow-list of loopback targets. IPC and the sharing policy key. No UI.
2. **Inference** (`feat(local-models): use models on paired machines and split
   one model with llama.cpp RPC`; base slice 1; budget 1,800). The
   `machines` provider and its policy schema entry: routed models from paired machines' Ollama, LM Studio
   and Lemonade through tunnels, and the split. The split pieces are the pinned
   llama.cpp release manifest with SHA-256, the download and check,
   `ggml-rpc-server -H 127.0.0.1 -c` on workers, and `llama-server --rpc` with
   a per-start API key on the coordinator. Also failure states, trust copy
   naming the machines, and the hard constraint 1 rewording in `CLAUDE.md`
   and `AGENTS.md`.
3. **Settings** (`feat(local-models): add the Machines settings page`; base
   slice 2; budget 1,200). Settings, Local models, Machines: Share this
   machine with token and QR, Add machine, machine rows with status and RTT,
   pooled capacity, model pick with fit and layer preview, Start and Stop,
   and the Preview label. Screenshots go on the PR.

Later: `hardwareProfile`/`modelCatalog` once the explorer lands (until then a
structural type with a `TODO`), mDNS "machines nearby", a headless Linux
worker, and Ollama blob reuse as GGUF for splits.

## Risks

- **llama.cpp RPC is a proof of concept upstream.** It can break between
  builds and has crashed on version mismatches. Mitigations: pin one build,
  check versions at `hello`, and treat the split as **Preview** in the UI.
- **Speed expectations.** A split 70B runs at roughly 5–15 tok/s. Admins
  expecting cloud speed will be disappointed. The UI says so up front, and the
  routing slice is useful without a split.
- **Corporate networks.** Endpoint firewalls, NAC or client isolation on
  managed Wi-Fi may block the listener. Tailscale direct paths are the
  workaround. The error names the blocked port.
- **Managed devices as workers.** A company laptop sharing compute could
  conflict with company policy. Sharing is off by default and can be blocked
  by policy (D9).
- **Binary distribution.** Downloading llama.cpp adds a supply-chain surface
  and a large download. That is a new external dependency, so it needs Ugur's
  approval (D3).
- **Sibling interfaces.** `hardwareProfile`/`modelCatalog` are not written yet.
  If their shape differs, slice 3 adapts. Slices 1–2 depend only on a minimal
  structural type.
- **Battery and thermals.** A laptop worker runs hot. The worker shows "In use
  by <coordinator>" while computing, and sharing can be limited to AC power.

## Decisions
Decided by Ugur on 2026-12-10. SPEC.md records the same list.

1. **D1 Scope**: routing and split ship **together** (option C).
2. **D2 Split backend**: llama.cpp RPC.
3. **D3 Binaries**: the app downloads a pinned official release and checks its SHA-256.
4. **D4 Network**: LAN plus Tailscale on a direct path. A split is gated by RTT.
5. **D5 Minimum link**: a split needs wired 1 GbE and an RTT under 5 ms. Wi-Fi gets a warning. Routing has no minimum.
6. **D6 Placement**: Settings, Local models, Machines.
7. **D7 Worker**: the desktop app only.
8. **D8 Pairing**: a long token or QR code now, mDNS later.
9. **D9 Sharing**: off by default and the owner's opt-in, plus a managed-policy key that can block it.
10. **D10 Trust**: `isLocal: true`, and the copy names the machines. Hard constraint 1 is reworded in SPEC.md.
11. **D11 Preview**: the split ships labelled Preview.

Implementation choices made while slicing (reversible):

- One provider id, `machines`, with `<machine>/<model>` and `pool/<model>`
  model ids, instead of one id for routing and one for the pool.
- Certificates are built with `node:crypto` and no new dependency, following
  the sandbox pairing PR's approach. QR codes use the existing `qrcode`
  dependency.

## Sources

- NVIDIA Personal AI Router (PAIR) 1.0.0: https://www.nvidia.com/de-de/ai-on-rtx/personal-ai-router/
- llama.cpp RPC README (security warning, `-c` cache, RDMA, device split): https://github.com/ggml-org/llama.cpp/blob/master/tools/rpc/README.md
- llama.cpp issue #20259 (protocol mismatch passes the handshake, then segfaults): https://github.com/ggml-org/llama.cpp/issues/20259
- llama.cpp issue #27094 (`ggml-rpc-server -H`): https://github.com/ggml-org/llama.cpp/issues/27094
- Benchmarks over 10 GbE (Metal + CUDA): https://github.com/kjaiswal/llama-cpp-distributed-benchmarks
- Bandwidth comparison (1/10/50 GbE, two RTX 3090s): https://www.popularai.org/p/10gbe-local-ai-llm
- Home LAN 72B result: https://note.com/takkunblue/n/n779d0ff53d30?hl=en
- exo Windows tracking issue: https://github.com/exo-explore/exo/issues/606
- exo releases: https://github.com/exo-explore/exo/releases
- vLLM parallelism and scaling: https://docs.vllm.ai/en/stable/serving/parallelism_scaling/
- vllm-metal distributed: https://docs.vllm.ai/projects/vllm-metal/en/latest/distributed/
- Ray ShadowRay (CVE-2023-48022): https://www.oligo.security/blog/shadowray-attack-ai-workloads-actively-exploited-in-the-wild
- Ollama distributed inference issue and PRs: https://github.com/ollama/ollama/issues/4643, https://github.com/ollama/ollama/pull/10844
- LM Studio LM Link: https://lmstudio.ai/link, https://lmstudio.ai/docs/developer/core/lmlink
