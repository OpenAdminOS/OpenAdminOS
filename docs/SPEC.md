# OpenAdminOS: Product Specification

> Source of truth for product decisions, architecture, design system, and roadmap. Read this before writing code. If reality diverges from this doc, update the doc as part of the same change.

---

## 1. What we're building

**OpenAdminOS** is an open-source desktop platform for IT administrators to run AI agents against the services they manage. The first is Microsoft 365, starting with Intune, Entra and Defender. Agents are TypeScript modules contributed by the community, run locally on the admin's machine by default (the alternative is a sandbox on the customer's own infrastructure, §8b), and operate against the tenant via Microsoft Graph.

The product is local-first. Local models process tenant data and prompts on the device, on other machines the admin paired with it (see Paired machines for local inference), or on a separately configured read-only scheduling host (§8b). The UI names the destination when a hosted model processes them and discloses configured public references and result destinations. The desktop app also makes limited requests for updates, the agent registry, the docs index, and install counts.

### Distribution surface

- **Desktop app** (Electron; Windows x64 signed NSIS installer, macOS signed/notarized, Linux x64 packages), the only end-user surface

The native Desktop MCP helpers can also run as local stdio servers for third-party AI clients. They expose only desktop tools, with no access to OpenAdminOS credentials, tenant APIs or agent execution. There is no separate CLI. Power users get the same GUI; contributor tooling (agent scaffold, dev/test commands) lives in repo scripts, not in a published `npx` binary.

### Audience

- Primary: Microsoft 365 administrators, starting with Intune, Entra and Defender, in mid-to-large organizations and MSPs
- Secondary: IT consultants, MVP community members, scripting-fluent admins
- Explicitly NOT: end users, developers building general-purpose AI apps, hybrid AD admins

### Why this exists

Most AI tools for IT admins today are wrappers around ChatGPT: single-purpose, cloud-only, no extensibility. OpenAdminOS is a **platform**: the runtime, the registry, the trust model. Community-contributed agents accumulate over time. The closest mental model is **Home Assistant for IT admins**: local-first runtime, GitHub-hosted integrations, opinionated UX. The product is service-agnostic: each service in the admin's IT stack is a connector behind a common interface. Microsoft 365 (Intune, Entra, Defender through Microsoft Graph) is the first supported service. Public copy leads with the agents and why admins need them (the backlog of recurring admin work), then privacy, security, and governance. It stays vendor-neutral, avoids abstract umbrella terms such as "systems" or "IT stack", and lists a service as available only when the app can use it today; planned services are labeled as planned.

---

### Glossary

- **Agent** is the runnable unit installed from the registry or created in OpenAdminOS. A **workflow** is a sequence of steps an agent runs.
- **Teammate** is a persistent persona that takes assignments in **Agent Team**.
- **Agent Team** is the product surface for managing teammates. **Office** names its visual workspace view.

## 2. Architecture

### Monorepo layout

```
openadminos/
├── apps/
│   └── desktop/              # Electron main + preload + renderer (Vite + React)
├── web/                      # Public marketing site (openadminos.com): Next.js
├── packages/
│   ├── runtime/              # Agent execution engine
│   ├── llm/                  # Provider abstraction + concrete providers
│   ├── graph/                # MSAL + Graph API client
│   ├── registry/             # Agent registry loader (GitHub-backed)
│   ├── storage/              # SQLite wrapper for run history, configs
│   ├── ui/                   # Shared React components (used by desktop renderer)
│   └── agent-sdk/            # The SDK community uses to write agents
├── agents/
│   └── (built-in agents live here as reference implementations)
├── docs/
│   ├── SPEC.md               # This file
│   ├── ARCHITECTURE.md       # Deeper dive (write as needed)
│   ├── gitbook/              # Public docs source (docs.openadminos.com)
│   └── mockups/              # HTML design reference
├── tasks/
│   ├── todo.md               # Active work plan with acceptance criteria
│   └── lessons.md            # Patterns learned from corrections
├── CLAUDE.md                 # Operating instructions for Claude Code
├── README.md
├── CONTRIBUTING.md
├── CODE_OF_CONDUCT.md
└── LICENSE                   # MIT
```

### Why Electron, not Tauri

We previously planned for Tauri (smaller binaries, native webview). After analyzing the real constraints, we flipped to Electron. Reasoning:

- **Developer velocity is the primary constraint.** Pure TS/Node end-to-end. No Rust toolchain, no two-language IPC bridge. MSAL Node, Electron's built-in `node:sqlite`, OS keychain storage, and `electron-updater` all work in the main process. `better-sqlite3` was avoided for the v0.2.2 chat/cache layer because it did not rebuild cleanly against Electron 42's Node/V8 ABI in local verification.
- **MSAL is a desktop dependency as well as a runtime dependency.** Electron main imports `@azure/msal-node` types directly for tenant state, so `apps/desktop` declares the package explicitly. This keeps npm and pnpm workspaces from resolving separate MSAL type identities between Electron main and `@openadminos/runtime`.
- **Open-source contributor pool.** Community contributions (agents and UI) come from JS/TS devs. Tauri's Rust shell raises the bar for any contributor who wants to fix more than an agent.
- **UI fidelity.** Chromium everywhere = identical rendering on Win/Mac/Linux. The design language (dense, dark, custom scrollbars, GPU-accelerated transitions) is more reliable on Chromium than on platform-native webviews.
- **Proven path for this category.** Claude Desktop, VS Code, Linear, Slack, Figma, 1Password: all Electron. The "Electron is bloated" critique mattered more on 8GB-RAM machines than on modern admin workstations.
- **Electron fits the runtime model.** The architecture supports `node-pty`, long-lived subprocess work, and Node-based provider adapters directly.

The cost we accept: ~80–150MB installer size (vs ~5–10MB Tauri), ~150–250MB idle memory per window. For an IT-admin tool on managed devices this can pinch corporate deployment limits, but it's not a blocker. Trust posture is *architectural* (no tenant-content telemetry, local-first, write confirmation), not framework-derived.

### Desktop architecture

OpenAdminOS is **one TypeScript monorepo that ships a polished Electron desktop app**, with a clean provider-adapter pattern and shared schema package. Preserve the directory boundaries, contracts package, and adapter abstraction when extending the runtime or renderer.

Windows CLI providers launch native executables directly. Official Claude Code and
Codex npm launchers resolve to their Node entry points, avoiding `cmd.exe` argument
interpretation. Unrecognized batch launchers are rejected with installation guidance;
persona instructions, model names, and prompt punctuation must remain literal arguments.
No additional runtime dependency is introduced for this resolution.

Electron and runtime unit tests preload a shared provider guard. Tests register
temporary CLI fixtures and use stubbed responses or HTTP servers they start.
For script agents launched with Node's `--import`, both the exit hook and the
entry point must resolve to registered fixture files. Guard regression tests
request TAP explicitly so Node 26 reports hook failures in a stable format.
The guard clears inherited provider binary and endpoint overrides around each
test. It blocks unregistered executable launches and requires every request
through Fetch and Node's HTTP and HTTPS clients to use a test-owned server,
an explicit stub, or an HTTPS origin declared by an opt-in live MCP test.
Fetch validation tests fail on any attempt to dispatch a request. Retrieval
and speech tests and the portable skill explicitly register HTTP fixtures
for direct connections. For those fixtures the guard checks the agent
options and supplies its own non-pooling agent so a caller cannot
redirect the connection.
PowerShell integration tests opt into the offline bubblewrap or Docker
Desktop launcher for the duration of a test. Direct PowerShell invocation
and general sandbox commands remain blocked. Pairing tests may reuse a
pinned TLS 1.3 socket only for their own loopback HTTPS listener. The guard
checks the listener before requesting the socket and verifies that the
connected peer matches the listener.
Tests handle redirects explicitly so each destination is checked. The preload
clears proxy settings and replaces inherited HTTP agents and the global Fetch
dispatcher with direct connections for the lifetime of the test process.
A caught violation still fails the test process, including after the last
test's teardown. Electron state tests use a shared fixture that supplies a
stub provider list unless they exercise discovery with guarded fixtures.

The CI smoke scripts preload the same guard in the development Electron
main process before importing the app. The guard allows Node HTTP and
Fetch requests only to loopback origins supplied by the harness for that
run. The harness checks a per-run file for startup confirmation and any
blocked attempts, including errors caught by the app. The preload lives
in the repository's smoke tooling, outside the packaged app.
On Linux, CI and release verification use Chromium's user namespace
sandbox. On Ubuntu runners that restrict namespace creation, both workflows
load an AppArmor profile for the exact Electron executable before checkout.
The permission lasts only for that runner. Both workflows leave system-wide
settings unchanged and require no setuid helper.

### Public roadmap

The public roadmap is the `/roadmap` page of the Next.js app in `web/`, served at the root of `roadmap.openadminos.com` by a host rewrite in `web/next.config.js` (the same pattern as the docs host). Other page paths on that host redirect to the main site, and `/roadmap` on the main site redirects to the roadmap host. The page lists ordered stages without dates, release numbers or pricing; every item has a public GitHub issue. Stage content lives in `web/src/app/roadmap/stages.ts`.

### Public documentation model

Public documentation omits OpenAdminOS version numbers. Feature guides describe the controls and prerequisites without tying availability to a release channel. Keep channel selection instructions in the installation guide. Agent pages identify the agent version. The registry manifest retains the minimum app version for compatibility checks.

Public documentation lives in `docs/gitbook` and is published at `docs.openadminos.com` by the Next.js app in `web/`, the same Vercel project as the marketing site. GitBook (a paid plan, synced through a repository root `.gitbook.yaml`) served the docs until the self-hosted site replaced it. The `docs` DNS record now points to Vercel, and `.gitbook.yaml` was removed after the cutover was verified; the folder keeps its `docs/gitbook` name so paths, scripts, and edit links stay stable. `docs/gitbook/SUMMARY.md` remains the source of the sidebar groups and page order. Internal product artifacts such as this spec and HTML mockups stay under `docs/` but outside the public docs root.

The Vercel project's Root Directory is `web/`, so the build cannot read `docs/`. `npm run docs:generate` therefore mirrors every page listed in `SUMMARY.md` into `web/content/docs` and writes `web/content/docs/manifest.json` (navigation, page URLs, and redirects). `docs/gitbook` is the single source of truth; the mirror is generated, checked in, and verified by `npm run docs:check` and the Documentation workflow. A build-time fetch from GitHub (the `stats/` approach) was rejected for docs because it needs a token and network at build time and can drift from the deployed commit's own files.

Docs URLs keep GitBook's published scheme: `<section slug>/<page slug>`, where the section slug comes from the `SUMMARY.md` group title and the page slug from the file name (a `README.md` takes its folder name), and the first page is the site root. Old file-path URLs (for example `/getting-started/installation`, which the desktop app and search engines know), section roots, and old folders permanently redirect to the published URL. `scripts/docs-site-routes.mjs` owns these rules and `scripts/docs-site-routes.test.mjs` covers them. Renaming a `SUMMARY.md` group or a docs file changes URLs, so add a redirect when doing either.

Routing: `web/next.config.js` rewrites requests whose host is `docs.openadminos.com` to `web/src/app/docs-host`, which renders the docs at the domain root. Every other host (Vercel previews, local dev) serves the same pages under `/docs`; `www.openadminos.com/docs/*` redirects to the docs host. The docs host also serves its own `sitemap.xml`, `robots.txt`, `llms.txt`, and a Markdown export of each page at `<page>.md`, matching what GitBook offered. Pages are statically generated; Markdown is rendered at build time with `marked` (MIT, no dependencies). Code blocks are not syntax-colored, in line with the rule that color carries meaning only.

The docs header carries the website's System, Light, and Dark theme toggle. The preference lives in `localStorage`, which is per host, so docs.openadminos.com and www.openadminos.com keep separate choices.

Public guides use screenshots of the desktop with synthetic data. Store WebP files in `web/public/screenshots` or reuse images in `web/public/app`. Put each Markdown image in its own paragraph with descriptive alt text and a title for the visible caption. The reader offers a hover magnifier and a keyboard- and touch-accessible viewer with Fit, 2× and 4× zoom. Without JavaScript the image link opens the original file.

Docs search is local: a static index (`/docs/search-index.json`) is built with the site and searched in the browser. No hosted search service, and queries never leave the browser. The docs pages make no third-party requests and do not load website analytics; adding analytics to the docs would need a privacy page update first.

Agent documentation is deterministic. `npm run docs:generate` refreshes `agents/index.json` and regenerates GitBook pages under `docs/gitbook/generated` from `agents/*/manifest.yaml` plus the registry index. Generated pages include the agent catalog, per-agent pages, the Microsoft Graph scope matrix, the write safety matrix, and the LLM provider matrix. Generated pages should not be edited manually; update the manifest or generator instead. CI jobs that verify generated docs must check out full Git history because the generated `Last changed` fields use path-specific commit metadata.

The docs GitHub Action checks generated docs on pull requests and, after commits to `main`, opens a documentation update PR if generated output changed. It does not silently publish LLM-authored documentation to `main`.

### Marketing website: booking calls

The marketing site offers a free 60-minute call to build an agent with the
maintainer. The homepage links to the build call after the registry and
explains the session at `/book`. The booking link opens
`cal.com/ugur-koc/openadminos-agent-build`. The site loads nothing from Cal.com.
The form requires a name, email address and an answer to "What should the
agent do?" and accepts optional notes and additional guests' email addresses.
Cal.com processes booking details in the United States on our behalf. We keep
them for 12 months after the call. Calls use Microsoft Teams in our EU-hosted
tenant. The customer shares their screen and runs the steps in their own app.
We never sign in to their tenant, ask for a password or record the call.
The homepage groups Blog and Roadmap under Resources. Inner pages omit them
from the header between `lg` and `xl`. The footer and
mobile menu keep them.

### Marketing website canonical host

The product domain remains `openadminos.com`. The deployed marketing site
currently canonicalizes to `https://www.openadminos.com` because the Vercel
domain configuration redirects the apex host to `www`. Website metadata,
canonical tags, Open Graph URLs, robots.txt, sitemaps, structured data, and
`llms.txt` must use the deployed canonical host. User-facing brand copy may still
refer to `openadminos.com` as the project domain.

Search appearance assets must be crawlable from the production host. The
marketing site should expose a stable PNG favicon of at least 48x48 pixels, a
180x180 Apple touch icon, and `WebSite` structured data with `name:
OpenAdminOS` plus `alternateName: Open Admin OS` so Google has consistent site
name inputs. `Organization.url` and `WebSite.url` should use the canonical
homepage URL with a trailing slash, and the apex host should permanently
redirect to `https://www.openadminos.com/`. The evergreen homepage should avoid
`dateModified` structured data unless a user-visible "last updated" date is
intentionally shown, so Google is less likely to frame the homepage as a recent
article-style result. The marketing robots.txt should explicitly allow major AI
search crawlers while keeping API routes blocked.
`SoftwareApplication` structured data must match the current downloadable
platforms. Signed Windows builds are now produced by release CI, so Windows may
be advertised; the accompanying copy must stay honest about SmartScreen (see
"Code signing" below). Marketing download surfaces present Windows as a signed
x64 NSIS `.exe` installer, macOS as a
signed/notarized DMG for normal installs plus a signed/notarized PKG for managed
deployment, and Linux as x64 packages with AppImage for broad desktop use,
`.deb` for Ubuntu and other Debian-family systems, `.rpm` for Fedora/RHEL-compatible
systems, and a visible inline SHA-256 hash for each package plus a
`SHA256SUMS.txt` verification link. Ubuntu and other Debian-family installs also
have a GitHub Pages-backed apt repository at
`https://repo.openadminos.com/debian`, published from release CI and signed with
the OpenAdminOS Linux archive key.
The marketing site exposes provider identification at `/legal-notice`, linked
from the footer alongside privacy and terms. `/impressum` remains a redirect
alias. The page title uses the international label "Legal notice" while the page
copy explicitly identifies it as the Impressum / provider identification under
§ 5 DDG. OpenAdminOS is the product; the company behind it and legal operator
is Ugurlabs UG (haftungsbeschränkt), Fährstraße 217, 40221 Düsseldorf, Germany,
registered at Amtsgericht Düsseldorf under HRB 113979, reachable at
`support@openadminos.com`. The managing director is Ugur Koc. The privacy policy
names the company as controller for its own processing and the administrator's
organization as controller for personal data in its Microsoft 365 tenant. The
policy describes the website theme choice stored in the browser. The terms name
Ugurlabs as the provider, and
the footer copyright uses the company name. The details live once in
`web/src/app/seo.tsx`, including the VAT ID (DE464886395, § 27a UStG), which is
also in the organization structured data. One shared Microsoft notice in the
footer, legal notice, and terms states that Ugurlabs is a member of the
Microsoft AI Cloud Partner Program and that OpenAdminOS is an independent
product, not made, endorsed, or sponsored by Microsoft.

The privacy notice uses Art. 6(1)(f) GDPR for hosting logs, rate limiting and
deduplication, install counts, Plausible analytics, GitHub release and registry
distribution, public agent submissions, support for people who are not
customers, and public support reports. It states the legitimate interest for
each activity. Customer support email and call bookings use Art. 6(1)(b) GDPR
for a contract or steps requested before a contract.

Ugurlabs has no data protection officer. Fewer than 20 people regularly carry
out automated processing of personal data at Ugurlabs (§ 38 BDSG). Privacy
requests go to the support address (`SUPPORT_EMAIL`). The competent authority
is the [Landesbeauftragte für Datenschutz und Informationsfreiheit Nordrhein-Westfalen](https://www.ldi.nrw.de)
(LDI NRW) in Düsseldorf. People can complain to any EU data protection
supervisory authority, in particular where they live or work.

Microsoft 365 Exchange Online hosts the support mailbox in our EU tenant. The
domain receives mail through Exchange Online Protection. Support email is
deleted 12 months after the request closes, with statutory retention for business correspondence
for six years and records in the ten-year category for ten years (§ 257 HGB
and § 147 AO).

The privacy notice was last updated on 2026-11-25. Vercel hosts the website and
APIs on its Pro plan, with server functions in Frankfurt, Germany (`fra1`).
Routing Middleware (the CSP proxy in `web/src/proxy.ts`) still runs in all
Vercel regions; it stores nothing and is covered by the edge network disclosure.
Runtime logs include request details such as the user agent. Vercel keeps them
for one day on Pro and up to 30 days with Observability Plus. The notice states
the 30-day maximum. No log drains are configured. Build logs contain no visitor
data.

Plausible stores aggregate statistics only, stores no personal data, and uses
no cookies. Plausible is hosted in the EU with no third-country transfer.
The privacy notice lists safeguards for international transfers by provider.
Vercel's global edge network and support can still involve processing in the
United States.
Vercel Inc., GitHub, and Microsoft Corporation participate in the EU-U.S. Data
Privacy Framework, its UK Extension, and the Swiss-U.S. Data Privacy Framework.
Cal.com, Inc. participates in the EU-U.S. framework and its UK Extension.
Vercel's data processing addendum includes EU standard contractual clauses
(SCCs) where applicable. GitHub's privacy statement describes its use of SCCs.
Microsoft uses SCCs under its data protection addendum for enterprise services.
Cal.com's data processing agreement uses SCCs for transfers outside its
framework coverage, including Switzerland. Supabase (Supabase Pte. Ltd.) is
our Singapore-based processor for install counts, pseudonymous rate-limit keys,
and support report deduplication hashes. It hosts the database in Frankfurt,
Germany (AWS `eu-central-1`). For international transfers to Supabase, we rely
on the SCCs in its data processing agreement. Copies of the safeguards are
available via the support address.

Provenance, checked 2026-11-25: Data Privacy Framework status from the official
list at dataprivacyframework.gov (searched by participant name; Supabase not
listed); Supabase entity from supabase.com/privacy and SCCs from
supabase.com/legal/dpa; Vercel runtime log retention from
vercel.com/docs/logs/runtime (1 day on Pro, 30 days with Observability Plus);
the Pro plan and absence of log drains from the Vercel API; the
EU tenant region from the openadminos.com Entra ID OpenID configuration
(`tenant_region_scope: EU`); booking fields from the two public Cal.com booking
forms. The fields on the agent build form were checked again on 2026-12-28.
The Vercel function region (`fra1`) is pinned in `web/vercel.json`.
Re-check these sources when the privacy notice changes.

Marketing headers use a compact mobile stack menu below the desktop breakpoint.
The trigger sits in the same row as the OpenAdminOS logo and the menu closes on
outside click, Escape, or link activation.
Definition-style GEO copy should live in normal visible page content such as
the "What is OpenAdminOS?" FAQ, not in standalone SEO cards or hidden text.
FAQ content may use native `<details>/<summary>` accordions when the answer
text is server-rendered in the initial HTML and remains directly accessible to
users. Keep the primary product definition expanded by default.
The homepage navigation groups the product tour, trust model, model providers
and Intune use cases under Product. Registry, Benchmarks and Enterprise have direct links.
Resources contains documentation, the blog and the roadmap.
GitHub, theme and download actions sit together on the right.
The marketing pages focus on the current release. Omit release-stage badges,
sample galleries and demo bookings from the homepage and shared navigation.
The separate agent build call stays available. This is a presentation choice
and does not change the release channel or support status of the app.
The mobile header keeps the theme and menu controls in view with enlarged
browser fonts. Below 20rem, providers, registry filters and project stats
stack vertically, and access labels sit below the agent names.
Existing bookmarks to `/examples` still work. Omit the gallery from the sitemap
and point readers looking for agents to `/registry`.
The marketing homepage (2026-12-28) leads with "Sovereign local AI and
agents for IT". Sovereign means local models run on the user's machine by
default, with hosted models optional and labeled. The split hero pairs
the latest release notes, OS-aware download and documentation link
with an original exploded illustration of agents, a local model and the
device. Its three locally served WebP layers separate once on load and
stay labelled. Reduced motion shows the finished illustration immediately.

The provider grid links to the model provider page and lists model providers
and families, separate from the services that agents connect to. Use Simple
Icons (CC0) for Ollama, LM Studio, Claude Code and GitHub Copilot and the
official monochrome Mistral mark. Microsoft, Apple, OpenAI, Google and Meta
stay text-only due to their logo restrictions. A cell fills from the bottom
with a light brand tint on hover.

The product section shows real captures of Chat, Connections and Agent Team.
Task names sit beside the capture on desktop and below it on narrow screens.
Phone crops focus on the device list, data destinations and teammate role.
Screens change only on request, with keyboard support for arrow keys, Home
and End. Captures and stage art crossfade at a stable height unless reduced
motion is requested. Without JavaScript the first capture and caption remain.

A service and report delivery summary and three illustrated steps follow.
The enterprise section gives IT leaders and procurement direct links to
permissions, managed deployment, installer checksums, license terms, supplier
information and support. A local and hosted data comparison with four
guarantees and two crops showing the risk warning and acknowledgement
follow. The confirmation phrase beside them matches the shipped Offboarding
manifest for two devices.
The registry combines read and write filters with browser-local search across
names, descriptions, services and all Graph permissions. All search terms
must match, in any order. Support full Microsoft service names, comma-separated
terms, word beginnings, common spellings of sign-in and partial permission
names. Clearing filters restores the list and returns focus to the search
field. Native disclosures keep every agent description and full Graph
permissions available without JavaScript.
The authoring link opens the guide to building a YAML agent. The build call,
benchmarks, open source stats, latest stable releases, attributed quote,
memberships, FAQ and closing download follow. The changelog excludes nightlies
and the documentation index, and is omitted when GitHub is unavailable.
For release summaries that promote other builds or sample workflows, show a
release notes link without the excerpt.
The Member of row (decided 2026-11-13) shows the NVIDIA
Inception Program badge and the KI Bundesverband logo, each linking to its
owner's home page (nvidia.com and ki-verband.de). It states memberships as
facts, not endorsements: the label is "Member of" and nothing more, it lists
only programs OpenAdminOS has joined, and each logo is its owner's artwork,
not redrawn or recolored (KI Bundesverband's black file in light and white
file in dark, the NVIDIA badge unchanged in both). Stage art is original:
seeded relief maps generated by
`web/scripts/stage-art` in sand, sage, slate, and clay with graphite dark
variants, served from `web/public/art/`. Inner page intros use the same split
header with an art strip in a page-specific tone. Product images are unedited
desktop captures from `npm run screenshots:landing`: the app lays out at
1280 x 800 and is captured at 2x (page zoom in a 2560 x 1600 window, run under
Xvfb with X11 forced so a Wayland session cannot clamp the window), in light
and dark, into `docs/screenshots/landing/`, then converted to WebP under
`web/public/app/` and swapped with the site theme. The landing capture uses the
single fictional Contoso tenant (with three Agent Team teammates) and demo display
values (`gpt-oss:20b`, `admin@contoso.invalid`, the simulated Ollama endpoint) in
place of the smoke-test display values. Chat lists two devices from the
fictional Intune cache, with their OS, sync age, and the snapshot used as
evidence. Both themes reuse one conversation and capture it at the latest
message. Both desktop and mobile show the write review as two details
from the same capture. Captures are taken with no focused control and the pointer parked,
so no focus rings or hover states appear. Crops scale a region of a capture
and never redraw the interface. The earlier clickable screenshot viewer, its
captures, and its interaction contract were removed with the calm redesign
(decided 2026-10-25); the homepage shows only the landing captures.
The open source section only renders real numbers, including GitHub stars from the unauthenticated repo API (revalidated
hourly), total release asset downloads across all releases (revalidated every
15 minutes with the shared releases request), and the registry agent count from
the synced `agents/index.json`. Downloads replace the
aggregate agent installation count and match the README's total-downloads badge.
When a source is unavailable its cell is omitted, never faked. Registry
agent display metadata (names, descriptions, mode and scopes) and the homepage "Registry
agents" count both come from repo-root `agents/index.json`, which
`web/scripts/sync-stats.mjs` copies (or, on Vercel, fetches at the deployed
commit) into the gitignored `web/src/generated/` before dev, build, and
typecheck, so the two numbers cannot disagree. The homepage changelog and the
download total share one paginated GitHub releases request per render. The
release notes link in the hero only appears when GitHub reported a version tag.
The primary download button server-renders a platform-neutral "Download"
link to `/download` (also the no-JavaScript state); after hydration a
recognized Windows, macOS, or Linux desktop gets its installer directly, and
phones, tablets, and ChromeOS are told plainly that OpenAdminOS is a desktop
app. Benchmark charts use three fixed, theme-aware series colors
(`--color-chart-1..3`: blue, orange, aqua) validated for colorblind and
normal-vision separation on paper and graphite; labels stay in text colors.
Scroll-reveal sections are shown in print, and reveal elements mounted after
the first pass are picked up by a MutationObserver. Historical demo video assets are rendered offline from the top-level `remotion/`
project (not part of the npm workspace, never installed on Vercel) and retained
under `web/public/videos/`.
Blog articles live as Markdown in `web/content/blog/`, are server-rendered by
the Next.js blog routes, are listed in the sitemap and `llms.txt`,
use `BlogPosting` structured data, and answer real Microsoft 365 admin
questions without generic AI-hype language. Markdown sections titled "Related
reading" and "LinkedIn draft" are editorial notes and are not rendered on the
public article page. Blog frontmatter may include `seo_title` when the on-page
H1 should stay descriptive but the browser title should be shorter for search
display. Posts may set a named author and article dates in frontmatter using
`author`, `published_at`, and `updated_at`. Missing fields default to the
"OpenAdminOS editorial" byline and the date `2026-06-05`. Each public blog
post has an article-specific 1200x630 preview image under `web/public/blog/og/`
that is used in Open Graph metadata, Twitter metadata, JSON-LD, article headers,
and blog index cards. Articles may embed WebP images from `web/public/blog/images/<slug>/`
using `![alt](/blog/images/... "caption")` with required alt text and an optional
caption, rendered as a figure linking to the full-size file.
The blog loader reads the WebP files to determine image dimensions.
Next.js includes these files in the traces for the blog index, article pages,
and sitemap so they are available when the loader runs on Vercel.
Because Vercel mirrors `web/.next` to the repository root
for finalization, the blog loader must tolerate both `web/` and repo-root
working directories, and the Vercel postbuild mirror must expose traced
`web/content` Markdown files, `web/public` images, and missing website
`node_modules` packages at repository-root paths.

The IndexNow key lives in `web/public/<key>.txt` and is served at the
canonical site's root. After a successful Vercel Production deployment, the
IndexNow workflow compares the deployed commit with its first parent and
submits the URLs of added, edited, or renamed published posts and the
`/blog` index once the public key is reachable. Maintainers can also dispatch
the workflow with a list of canonical URLs.

The Vercel project is configured with `web/` as its Root Directory. As of the
June 2026 Vercel Git Integration behavior, successful Next.js builds for
subdirectory projects can fail during finalization while looking for
repository-root `.next` files such as
`.next/routes-manifest-deterministic.json` and
`.next/server/prefetch-hints.json`, plus traced runtime dependencies under
repository-root `node_modules`. The marketing site `postbuild` script mirrors the
generated `web/.next` build output to the repository-root `.next` path and links
repository-root `node_modules` to `web/node_modules` only when `VERCEL` is set.

The public marketing website uses Plausible Analytics from `plausible.io` for
aggregate website usage measurement. This is limited to the `web/` marketing
pages; the docs routes served from `web/` (docs.openadminos.com and `/docs`)
do not load it. The desktop app must not load Plausible or send tenant data, prompts,
run results, analytics events, support diagnostics, tokens, provider credentials,
or Microsoft Graph payloads through website analytics. Privacy copy must keep
the website analytics boundary separate from the desktop app's no tenant telemetry
guarantee.

The website sends a Content Security Policy, a referrer policy, MIME sniffing
protection, a permissions policy, and HSTS on all routes. Next renders HTML
per request so its scripts, JSON-LD and theme initializer can use a fresh
nonce. Fingerprinted static assets keep their
immutable caching. The policy allows self-hosted assets and limits
Plausible to its configured script and event URLs on marketing pages. Docs
HTML allows same-origin connections for search. Inline style attributes are
needed for chart sizes and SVG graphics. The built-in Next error stylesheet
is allowed by hash. API responses and static files use a policy with no
resource loading. Release data keeps its fetch revalidation intervals.

### LLM provider abstraction

A `LLMProvider` interface in `packages/llm/` with these methods at minimum:

```ts
interface LLMProvider {
  id: string;                          // 'ollama', 'anthropic', etc.
  isLocal: boolean;                    // affects UI trust messaging
  listModels(): Promise<Model[]>;      // for the picker
  testConnection(): Promise<TestResult>;
  complete(opts: CompletionOpts): AsyncIterable<CompletionChunk>;
}
```

Concrete providers, required for v1 unless marked optional:
- `OllamaProvider` (local, default)
- `AppleFoundationProvider` (local, macOS-only optional provider)
- `WindowsAiProvider` (local, optional on compatible Windows 11 PCs)
- `LMStudioProvider` (local)
- `LemonadeProvider` (local)
- `AnthropicProvider` (hosted)
- `OpenAIProvider` (hosted)
- `AzureOpenAIProvider` (hosted)

Current implementation note: OpenAI support is delivered through the user's
locally installed Codex CLI (`codex`) rather than a stored OpenAI API key.
OpenAdminOS probes the CLI and its configured authentication, then invokes
`codex exec --ephemeral --skip-git-repo-check -s read-only` for agent LLM
steps from a temporary directory with a minimal allowlisted environment: path,
home, proxy, certificate, temp, locale, and `CODEX_HOME`. It does not pass the
desktop process environment wholesale. Codex does not force a model by default;
it uses the user's configured account-supported default unless a run later pins
an explicit model. This preserves the "no vendor API keys in OpenAdminOS" trust
boundary, but tenant prompts still leave the device because the selected model
is hosted.
The model picker is populated from Codex's local `models_cache.json`, with
`config.toml` supplying the default model when present.
Selecting a model under an inactive provider also makes that provider active
for future runs; model pinning must not leave the visible active provider on a
different provider. Overview surfaces such as Agents, the shell top bar, Settings,
and Intune Chat show the active provider plus the selected default model for
that provider. Queued run surfaces show the provider and model pinned on that
run, even if global defaults later change.
Provider settings include an explicit smoke test action for connected providers;
the test runs a tiny completion and reports the model and response time. This is
intentionally visible because hosted/local provider trust is a core product
decision, not hidden plumbing. Chat resolves the persisted active provider
fail-closed: when it is missing from the live provider list, sending fails with
an error naming the expected provider instead of silently substituting another
provider or a no-op model. Providers whose CLI exposes no model list (Gemini)
advertise a single default-model entry so they stay selectable in Chat; the
sentinel is never passed to the CLI as a model name.

Model scan tests clear inherited provider executable overrides and allow subprocess
launches only from registered fixture directories. Tests that exercise the Gemini
connectivity prompt pin Gemini to a fixture executable.

Anthropic support is delivered through the user's locally installed Claude Code
CLI (`claude`) rather than a stored Anthropic API key. OpenAdminOS probes the CLI
version and Claude Code auth status, requires Claude Code 2.1.200 or newer, then
invokes non-interactive print mode with session persistence off, Claude Code
customizations disabled, MCP config locked down, and all Claude Code tools
disabled. System prompts are passed with Claude Code's system-prompt flag rather
than stored in OpenAdminOS. This preserves the "no vendor API keys in
OpenAdminOS" boundary, but tenant prompts still leave the device because the
selected Claude model is hosted by Anthropic.

Azure OpenAI support is a direct API-key provider, not a local CLI bridge.
Settings -> LLM Providers collects the Azure OpenAI endpoint URL, deployment
name, API version, and a write-only API key. The renderer can read only
non-secret configuration plus a `hasKey` boolean; stored keys are never
displayed back to the renderer. The host stores the key encrypted with the
desktop OS secure-storage backend and sends it only to the configured Azure
OpenAI endpoint when Azure OpenAI is the active hosted provider. The provider
status becomes available after endpoint, deployment, API version, and key are
present; the Settings test action runs a minimal chat completion before admins
send tenant context. For recognized reasoning deployments the probe allows up to
256 completion tokens, including reasoning, and requires a visible answer. Text,
image and streaming calls use `max_completion_tokens` and omit temperature for
these deployments. A positive answer budget allows 1,024 additional tokens for
reasoning. Azure counts both reasoning and visible output against that combined
limit and may bill for both. When an unrecognized deployment alias explicitly
rejects `max_tokens` with HTTP 400, the provider tries the reasoning parameters
once and remembers them on success for that client. Stop and the original
request deadline remain active through the last response event.

Azure OpenAI, Lemonade and GitHub Copilot CLI accept PNG captures when the
selected model supports image input. Azure OpenAI recognizes GPT-4o, GPT-4o mini, GPT-4.1 (including mini and nano), GPT-5 (including mini and nano), o3 and o4-mini, including dated variants. It also checks the model name returned by the configured deployment. Lemonade requires a
downloaded local chat model with the `vision` label and rechecks the label
before sending each image. Copilot requires an explicit model that advertises
vision in its catalog. Gemini CLI's private working folder is untrusted in
headless mode, and the Apple Foundation helper builds with the macOS 26 SDK,
so both remain text-only.

Local-provider trust is endpoint-sensitive. Ollama is local only when the
configured endpoint is loopback (`localhost`, `127.0.0.0/8`, IPv6 loopback, or
IPv4-mapped loopback) or a Unix socket. The endpoint is `OPENAGENTS_OLLAMA_URL`
when set, otherwise Ollama's own `OLLAMA_HOST` read the way the Ollama client
reads it (a wildcard bind address is reached through `127.0.0.1`), otherwise
`http://127.0.0.1:11434`. Retrieval embeddings follow `OLLAMA_HOST` only while
it stays on loopback. Provider detection gives `/api/tags` 1.5 seconds and the
per-model `/api/show` capability checks a separate 5 seconds, and caches each
model's result by digest. If the resolved endpoint points at a
LAN, internet, wildcard, invalid, or otherwise non-loopback endpoint, the
provider summary flips to external/hosted-style trust messaging and Intune Chat
requires hosted-provider confirmation before tenant context is sent.

Reasoning models on Ollama (added 2026-11-21, PR #222). Every request sends
`think: false`, except to gpt-oss, which ignores `false` and always reasons, so
it gets `think: "low"`. The model family that provider detection reads from
`/api/tags` on every check (`gptoss` or `gpt-oss`) decides, so a copy under
another name, or a name replaced and restored, gets the right value before its
first request; the chat path adds no `/api/show` call for a model the list
names. Before each request, the
app reads the model's entry from `/api/tags` (which loads no model; a name
it does not list, such as a server alias, is read with `/api/show`, which
reports the family of the model it points to; on Ollama 0.17, where
`/api/show` does not know server aliases but Chat resolves them, a 404 there
is followed by `GET /api/experimental/aliases` (an exact alias, else the
longest prefix alias on the short name, then exact aliases from there, a
cycle resolving to nothing); only which model the alias points to is kept,
and the alias then resolves to that installed model like a lone `:local`
does, so its family, version and limits are the target's when each send and
lookup is made, while Chat still gets the alias; a list read without such a
name keeps what `/api/show` showed, which only a "not found" from it clears; a
list read overtaken by a newer one never skips that lookup,
and without a digest a new `modified_at` counts as another version), so a model
replaced under the name since the provider check, or between two requests of
one answer, gets its own family and version; names are compared as Ollama
resolves them (a `:local` after a tag is dropped; a lone `x:local` is
`x:latest` on Ollama 0.18 and later, which drop the suffix, and the model
tagged `local` before that, read from `/api/version` only for such a name
(a failed read is tried once more; when both fail, the name is read as
current Ollama does until a read succeeds),
before each send and retry, so an upgraded server is followed; a version
read that started before the newest one applied for the endpoint does not
decide, and a newer one applied while the list was read does;
what is known is kept under the installed model the name resolves to), a read that started before another is ignored, and the retry
after a context overflow reads the family again. Every successful model list read,
from the provider check or the adapter, is ignored when an older one than the
last applied for the endpoint, and forgets what was learned about a model
it no longer lists, also for a reply still in flight, and the fallback after a
rejected level reads the list again. A family Ollama reported decides. For a model without
one, Ollama's answers decide, per endpoint and model and only for the version
(digest) the request was sent to and learned against: a rejected level (`think value ... is not
supported`, `... does not support thinking`, or an older Ollama whose `think`
is a Boolean only) is sent again with
`false`, and reasoning streamed after `false` switches later requests to "low".
The model is resolved again before that resend; when it now resolves to
another model, that model's own value is sent instead and a rejection of it is
handled the same way, at most two resends per request.
Without either, the name decides. Reasoning a model writes inline in its
content, in `<think>` blocks before any answer text (also split across
chunks, nested, or never closed), is taken out of the answer as it streams;
once the answer has started, a tag is its text (code that names one); a tag start the token limit cut off
after reasoning is not an answer. The model list is read before context
sizing; when the sizing lookup saw another revision (`modified_at`) than the
list (compared to the nanosecond), the list is read and the request sized
again, once. A think level resend to another model than the one the request
was sized for sizes it again first, with its own timeout, and is refused when
that model cannot take it; its think value is chosen after that lookup, and
a context overflow on that resend is checked, and reported, against what the
new lookup saw and the size that resend sent; a resend during the context
retry keeps the retry's room, held to the new model's limits. The
retry after a context overflow reads its lookup again when the list then
names another revision or the name resolves to another installed model. A name that resolves to another
installed model by the first send (an upgrade seen meanwhile) is sized again
before the lookup refuses or sizes anything, so that model's own pin holds.
The think value, version and family a send uses are taken right before it,
and the chat request's timeout starts only then; the last
resend after a rejected level always sends `false`, without remembering it
when the model could not be confirmed. A reply with reasoning and no answer
is never returned as the answer: it fails with
`OllamaReasoningWithoutAnswerError`, naming the token limit when
`done_reason` is `length`, before any completed chunk. A run records it as
`failureCause: "reasoning-without-answer"`, also through a failed plan check
before apply or a sandboxed script's exit (when the error the script ended with
carries it; the script's Node process records that error through a hook the
app loads with `--import`, in the launched process's main thread only and
unless the script handles it itself (an error that escapes its
`uncaughtException` or monitor listener, or capture callback, is recorded
instead; the original only once the monitor listeners ran), with the broker
request id it or its cause carries, which the bundled scripts set, and the
message of the error carrying it; only a failure under that id with that
message counts, also when the script wrapped it or reused the id, so an
answer the broker never handled (a refused request file) is none; an error
without an id is the script's own, even with the same text as a failure it
handled, so the output is never parsed for it, and every matching failure must
be this cause; that recorded failure also decides before the output is read
for a context size refusal). The failure panel keeps the
"Model reasoned without answering" card alongside the reasoning-only
model fit offer for an on-device run. The card points to the model choices
when they are available and to provider settings otherwise. Chat's compact loop fails the
message with the cause instead of falling back to cached data. Chat shows a failed message with the
cause, also when the model writing an MCP query reasoned without answering
(other query writer failures stay tool results); a multi-tenant answer keeps its tenant results and fails only for this
cause, other summary failures keep the deterministic summary. The provider Test
allows 64 tokens so a model that reasons first can still reply.

LM Studio support uses its local OpenAI-compatible server at
`http://127.0.0.1:1234/v1` by default, with `OPENADMINOS_LM_STUDIO_URL` as the
development override. Like Ollama, LM Studio is local only when the configured
HTTP endpoint resolves to loopback. A LAN, internet, wildcard, or invalid
endpoint flips the provider to external trust messaging before tenant prompts
are sent.

Lemonade support (added 2026-11-12, maintainer decision: an external provider,
not an embedded runtime) uses Lemonade Server's OpenAI-compatible API at
`http://127.0.0.1:13305/v1` by default, with `OPENADMINOS_LEMONADE_URL` as the
override and the same loopback rule as LM Studio. LM Studio and Lemonade share
one adapter (`packages/runtime/src/llm-openai-compatible.ts`); each supplies its
name, endpoint, overrides and copy. Lemonade's model list holds only downloaded
models, so a chat request never starts a download. Only models labelled `chat`
are offered (embeddings, transcription, image and speech models carry other
labels), and models with `recipe: "cloud"` are left out, because Lemonade sends
their prompts to a cloud API even though its endpoint is on loopback. Lemonade
is ready with at least one such model. Because Lemonade downloads an unlisted
registry model on request and routes cloud models off the device, every chat
request first reads the model list again and sends only a listed local chat
model; a saved, policy-set or deleted model that is not listed is refused with
the reason (cloud, not a chat model, or not downloaded). A managed policy model
is never passed to a Lemonade that does not list it (PR #191 review round 1). Installed means its server or CLI is in
the installers' locations: `/usr/local/bin/lemond` or the
`ai.lemonadeserver.server` launch daemon on macOS,
`%LOCALAPPDATA%\lemonade_server\bin\LemonadeServer.exe` or the Program Files
equivalent on Windows, `/usr/bin/lemond`, `/opt/bin/lemond` or the snap on
Linux, or `lemond` or `lemonade` on PATH. OpenAdminOS does not start Lemonade:
on macOS and Linux it runs as a system service that needs admin rights to
start, so an installed Lemonade that is not running names the command in
the scan, Settings and the model choice (`sudo launchctl kickstart -k
system/ai.lemonadeserver.server`, `sudo systemctl start lemond`, or Lemonade
Server from the Start menu on Windows) and offers Scan again (Settings,
Providers shows a provider's check detail in its details whenever the runtime
is installed but stopped or its check failed, for every provider); a running server without a chat model says to
download one and offers Scan again. A server that runs with `LEMONADE_API_KEY`
answers 401, and the check says so: OpenAdminOS sends no Lemonade API key yet
(open question). Lemonade's embeddable build (`lemond` bundled into an app and
run as a private subprocess) was considered and not adopted: it would add
per-platform binaries to the installer and to signing, and there is no macOS
x64 or Windows arm64 build.

**LM Studio and Lemonade reply completion (2026-12-31).** Accept a nonempty
stream only after a normal stop or `[DONE]`. Permit a usage trailer after a
stop. A standalone JSON reply may omit the finish reason. An explicit
limit, filter or unknown reason, malformed data or a cut-off stream ends
the turn before its proposed tool can run. Discard provisional text, show
the reason and let the admin decide whether to retry. Keep the provider
and honor cancellation. The [original reproductions](research/hermes-agent.md#2-check-how-a-model-reply-ended-before-using-it)
are regression cases for both adapters.

A model server on this device never has a redirect followed (decided
2026-11-18, PR #204 review round 5): every request to an Ollama, LM Studio or
Lemonade endpoint on loopback is sent with redirects off: the checks and
Ollama's capability reads, the model-list read before a Lemonade request,
the chat request itself, Start's readiness probe, and local documentation
retrieval (the query embedding, and the embedding model's state read and
pull). A 3xx answer fails with the reason ("answered with a redirect to
another address"), so neither a model-list read, a prompt nor a question
goes to the address it points to; the check reads as could not check, and
Start does not start or accept a runtime whose address answers that way.
If another model still makes Ollama ready after a refused capability read,
the scan's What ran and Settings, Providers show the warning with the reason.
Settings, Privacy shows the reason when the embedding model check fails,
including a refused redirect, and reports Ollama as unreachable only for a
connection failure. A failed check skips automatic installation. Every reply
Settings gets about the index, an install or a cancelled folder pick included,
carries the embedding model's state, so a warning stays until it is resolved.
Chat searches at the same embedding endpoint Settings checks (an
`OPENADMINOS_EMBEDDING_ENDPOINT` override, else an Ollama moved with a loopback
`OLLAMA_HOST`, else the default port). The query embedding has a 30-second
timeout that covers reading the answer too. Its error names the server and the
kind of failure only, never response text, because a local server can echo the
question in it. Retrieval connects only to a loopback IP address over HTTP
(127.0.0.0/8 or `[::1]`; an IPv4-mapped loopback address such as
`[::ffff:127.0.0.1]` connects as its IPv4 literal). A `localhost` name is never resolved, because the
operating system's resolver could answer with another machine: it is tried as
127.0.0.1, then as `[::1]` when that refuses the connection, so an Ollama
listening on IPv6 only still answers. Over HTTP the request still names
`localhost` in its `Host` header, as fetch did. An HTTPS endpoint named
`localhost` is reached by address and sends the address as `Host`, because Node
checks the certificate against that header, so its certificate must cover the
address. Any other host
name is refused. Retrieval connects directly, with its own HTTP agent per request,
never through the global fetch or HTTP agents, which send to an environment proxy
when `NODE_USE_ENV_PROXY` is set: a loopback address missing from `NO_PROXY`
would otherwise reach the proxy, question included. Like fetch, it decodes a
gzip, deflate (zlib-wrapped or raw, an empty body read as empty) or br answer and fails a connection that
sends nothing for 5 minutes, before the answer or while it arrives. A budget
that runs out also stops a decoded body that is still being decoded after the
connection closed. A stalled model download says in Settings that the local
Ollama stopped answering, not the registry, and like an unreachable Ollama it
does not count as the day's attempt, so the next launch downloads it again. When
Chat finds the embedding model missing, its `ollama pull` advice names
`OLLAMA_HOST` set to the address that answered (path prefix included, `[::1]`
after a localhost fallback) for anything other than http://127.0.0.1:11434,
where the CLI would otherwise pull into another Ollama. A model server that
tries to switch protocols, or closes the connection before any answer, fails
the request instead of leaving it pending, and a pull counts as finished only
when Ollama says so. Settings never runs Check for index and an index install at
once, so neither reply replaces the other's. A query vector is scaled before
scoring, so a huge but finite one cannot overflow and rank every passage as 0. A connection reset reads as a failed request with its
code, not as a stopped Ollama. A vector with an entry that is not a finite
number, or a model list with an entry without a name, is refused as invalid
rather than scored or read as a missing model. If an embedding request fails, Chat records
a failed local docs index step with the reason and recovery and can still
answer without those passages. A successful search with zero matches says
"No passages matched". This covers typed Chat; a Nova voice turn has no step
list and answers without the passages, which is a known gap. Endpoints outside this device keep following redirects,
because their prompts already leave it.

Apple Foundation support uses Apple's on-device Foundation Models framework
through a small signed macOS helper binary bundled with the Electron app. The
provider is local-only when the helper talks directly to
`SystemLanguageModel.default`; it must not route prompts through Siri,
Shortcuts cloud actions, ChatGPT, Private Cloud Compute, or any hosted Apple
service. The provider is available only on compatible Macs with Apple
Intelligence enabled and the on-device model downloaded. The helper bridges the native
Foundation Models framework to Electron main. OpenAdminOS reports Apple
Foundation as unavailable on Windows and Linux. The helper is packaged under
`Contents/Resources/native/apple-foundation-helper/` and listed in
`electron-builder`'s `mac.binaries` so signed/notarized macOS builds sign the
extra executable along with the app bundle. Release packaging requires a
macOS 26/Xcode 26 runner so `FoundationModels.framework` is available at helper
build time.

Apple Foundation is a small-context provider. The runtime probes and displays
the model's context size and supported locales, rejects non-system model
overrides, clamps response token requests to fit the available session budget,
and surfaces token usage when macOS exposes exact token counting. Intune Chat
uses an Apple-specific compact answer-pack profile: fewer cached rows per
resource, fewer raw sample rows, and smaller response budgets while preserving
deterministic counts/findings. If the prompt still exceeds the on-device
context window, the provider fails with explicit recovery copy instead of a
generic model error.

#### Windows AI on compatible Copilot+ PCs

The optional `windows-ai` provider calls [Microsoft.Windows.AI.Text.LanguageModel](https://learn.microsoft.com/en-us/windows/ai/apis/phi-silica)
on compatible PCs. The helper package can install from Windows build 26100.
Microsoft requires Windows 11 25H2 build 26200.7309 or later for the model.
Windows chooses and updates the on-device model
(Phi Silica or its successor). Use the stable ID `windows-language-model` for
model selection, policy and run records. Windows AI is separate from GitHub
Copilot CLI. It accepts text only and has no hosted fallback.

The signed NSIS release carries self-contained x64 and Arm64 .NET helpers in
MSIX packages. This gives the helper [package identity and the systemAIModels
capability](https://learn.microsoft.com/en-us/windows/ai/apis/get-started) and
[keeps it outside the user profile](https://learn.microsoft.com/en-us/windows/ai/apis/troubleshooting).
The Windows App SDK AI package is pinned at 2.7.2, which requires no legacy
access token. Main checks the registered package for the signed publisher,
version, status and installation directory. The renderer cannot supply a path,
a command or approval. Prompts go to the installed helper over standard input.
When Windows starts the file without package identity, it activates the
registered app by ID. Only a random pipe identifier goes on its command line.
The helper checks the activated process's full package name and the client
process ID before sending a request over the current user's local pipe.
Stop closes the pipe and ends the activated worker.
Errors expose known recovery guidance and omit native exception text.

The helper matches the PC's native architecture even under x64 translation.
Concurrent package lookups share one PowerShell process. Stop cancels only
the caller's wait. End a pending lookup when the last caller stops. Cache
package results for 60 seconds and failures for 15 seconds. Refresh and Retry
in Chat, Agents, setup and the model scan check again.
The first-run scan retains its normal deadline. Windows AI Retry allows 45
seconds for package discovery and a separate readiness check.

Only Windows scans for this provider. The scan checks an existing helper with
`GetReadyState` and never installs software, prepares the model or generates
text. Settings → Providers offers **Install helper** with a native confirmation
for the current user. Only a separate **Prepare model** confirmation when
Windows reports `NotReady` permits `EnsureReadyAsync`. Windows Update may
download several GB. Declining either step leaves the provider unavailable.
Hardware, OS, policy, disabled-model and package failures have recovery
instructions. Only a ready model participates in local auto-selection.

Each request rechecks readiness and creates a fresh model and context.
Chat uses the compact evidence budget and disables Marketplace tools in Auto
mode. Agent runs keep their normal permissions and write confirmations.
The helper checks context fit and waits for final moderation before returning
one complete answer. A rejected prompt or answer yields no partial text.
Stop terminates the child. Windows controls output length and supplies no
exact token accounting through this API.

#### Local model recommendations (2026-12-10)

Settings > Providers shows **Recommended for this device** cards for Ollama and
LM Studio when their endpoints are on this device. The LM Studio card requires
the runtime to be installed or its server to be running. When both runtimes are
available, the cards offer a runtime selector. Each card starts on its provider.
**Settings > Local models > Browse local models** and **Browse all models**
on a provider card open the same browser. The first-run picker stays compact.
Local search covers name, family, runtime reference, license, format and
quantization across every build compatible with the runtime and CPU architecture.
Filters include fit, recommendations, installed models, native tool templates and
current activity. Builds that cannot fit remain visible with a reason. The
desktop blocks new downloads that exceed available disk or the estimated memory
budget at minimum context. The browser shows a per-build memory breakdown,
model limit, runtime source and size before a download. It offers measurement
with sample text and a separate **Use in Chat** action. There is no open registry search.

The bundled catalog contains 15 models. A build with a dedicated Ed25519
public key pinned by the maintainer can check for a signed replacement on
explicit request. No key is configured in this checkout. Without a pin, the
desktop makes no catalog request. There are no background model catalog checks.
As with other manual updates, a requested check can run when Automatic network
requests is off. Only a fixed public file is requested from raw.githubusercontent.com.
The main process limits size and duration, refuses redirects, verifies the
signature before parsing the payload, validates model metadata and destinations,
and rejects stale, conflicting or expired versions. It saves the complete verified
envelope by atomic rename and rechecks the signature on restart. A failed update
keeps the previous valid list. An unusable cache falls back to the bundle.
A download or measurement must still match the active catalog version and
runtime reference. See [publishing the model catalog](../models/README.md).

Rank recommendations by fit, admin task evaluation, native tools and usable
context up to 32K. Break ties in catalog order. Keep a runnable evaluated
model among the three suggestions when available, even if its fit is tight.
Suitability combines tool calling, context, and generation speed. The minimum
context is 16,384 tokens, and the recommendation target is 32,768. A runtime
context pin remains binding, including the 16,384-token pin for OpenAdmin 8B.
The fit estimate compares weight bytes, the f16 KV cache, and runtime overhead
with the estimated device budget. Hardware and storage readings show their
sources and disclose unknown values. GPU speed is estimated as memory bandwidth
divided by weight bytes read plus KV bytes at half the recommended context,
multiplied by 0.7 with a 0.6 to 0.8 range. MoE uses the active parameter ratio
to approximate weight reads, and CPU offload uses a separate RAM bandwidth
term with a 0.5 factor.

On Windows, the RAM speed probe gives PowerShell up to 10 seconds for a cold
start and reports when the command times out.

OpenAdminOS starts downloads through each runtime's own API. Ollama pulls
from registry.ollama.ai. During a pull, disk refreshes do not mark the active
download as too large. For an Ollama resume in the same session, check space
for the remaining bytes on the same endpoint and manifest. LM Studio downloads
through its local REST API and
reports progress through polled job status. Its REST API offers no cancel or
delete. Stop tracking ends polling while LM Studio continues the download.
LM Studio offers MLX builds on Apple Silicon and GGUF builds on other hardware.
When LM Studio is installed and stopped, its card offers to start the server.

After LM Studio downloads a model, OpenAdminOS loads it only if no instance
is loaded. It requests 32,768 tokens for a model rated Runs well and 16,384
otherwise, capped by the model's reported maximum context. If an instance is
already loaded, the card shows its current context and gives reload instructions
when it is below 16,384 tokens.

After a successful download the desktop rechecks the provider, then runs local
calibration with a fixed synthetic text prompt. Calibration can be skipped or
cancelled. A locally saved measured rate replaces the estimate for the installed
Ollama digest or LM Studio model key, file size, and format. Passive speed updates from real use and a managed-policy key,
`modelDownloads`, are planned for later slices. Existing model selection policy
applies to Use in Chat. Hardware profiling, model measurements and download
progress have no telemetry.

A missing Ollama installation leaves the device details and estimates visible.
Settings disables downloads and shows where to install Ollama and how to
refresh providers.

#### Prompt size preflight for agent runs (2026-11-19)

Every LLM call in an agent run is size-checked before anything is sent.
`RunLlmApi.contextWindow(model)` is an optional provider capability; a
provider that cannot report a window leaves it out, and its requests are
never blocked. Hosted providers (Claude Code, Codex, Copilot, Gemini, Azure
OpenAI) report none. Ollama reports it from `/api/show` in
`ollama-context.ts`. A `num_ctx` pinned in the Modelfile is the model
author's choice and what the first request gets, so it is the limit:
OpenAdmin 8B pins 16,384, the size its rope scaling was trained at. A model
without a pinned `num_ctx` is limited by its architecture `context_length`,
because the adapter raises `num_ctx` on an overflow up to that maximum
(PR #211). Such a model's first send already carries an explicit `num_ctx`
covering the estimated request (a power of two, never below the size it is
loaded with), because Ollama loads it at its own default, reloads it there
after an eviction, and an older Ollama shortens a longer prompt without an
error. A caller that does not raise `num_ctx` gets the size Ollama loaded the
model with (`/api/ps`) instead. Agent runs also set
`LlmOptions.enforceContextWindow`: if the run's own lookup missed a pin (Ollama
briefly unavailable) and the adapter's lookup finds it, the adapter refuses
with the same `ContextTooSmallError` instead of sending, and an overflow retry
on an agent run never asks for more than the pin (when Ollama counts more than
the estimate, the run fails with the typed reason, `sentToProvider: true`,
whose message says the model refused the request or stopped partway). An
agent run sends a `num_ctx` only when a lookup established whether the model
is pinned: the answer carried the parameters or the Modelfile (whose
`PARAMETER num_ctx` lines Ollama always includes). After a failed or partial
lookup it sends none, so a pin applies, and an overflow fails with the typed
reason at the size Ollama ran it with. Chat keeps a size that worked when a
lookup fails. Chat leaves it unset,
so #211's raise still serves a larger request there. A kept `num_ctx` belongs
to the model revision the lookup that chose it saw (`/api/show`
`modified_at`), even when the request finishes after the model was created
again; a model created again under the same name starts from its own settings.
When Ollama fails to load or answer with a kept context size, or refuses it
without reporting token counts, the adapter drops the kept size. An uncounted
refusal from a kept size carries `ollamaKeptContext: true` in its typed reason
and names the kept size in the saved error. The run failure panel and schedule
status advise re-running first. If the failure repeats, the advice is to free memory
or choose a smaller model. The run page shows this recovery in place of the
model-fit offer, including when an app error wraps the original failure or
the run has a saved offer.
LM Studio reports no context limit for now because its context fields could
not be verified.

The runtime's `estimateTokens` counts letters, digits, mixed ids,
punctuation and line breaks separately. Calibrated against OpenAdmin 8B
(Mistral tokenizer) and gpt-oss 20B, it overestimates by 3% to 43% and never
underestimates, so it refuses early rather than late. `checkPromptFit`
compares system text, prompt and answer budget (`maxTokens`, else 1,024
tokens) with the window. A request that does not fit fails with a
`ContextTooSmallError`; the run record carries `failureReason`
(`code: "context-too-small"`, prompt, answer, needed and limit tokens, model)
so the run failure playbook and the provider switch flow act on numbers, not
on message text. The message names the size needed, the limit, that nothing
was sent, and the ways out: a larger local model, a hosted provider, or a
narrower scope.

Agent prompts carry summaries, not inventories. The runtime's
`compact-conditional-access` transform turns each Conditional Access policy
into one short record (scope as counts or `All`, built-in role names,
conditions, grant and session controls), and `group-by-age` can keep names
only (`pick`). Conditional Access explainer 1.2.0 is planned for OpenAdminOS
0.8.0 and keeps `0.7.3-nightly.20261123094040` as its minimum app version.
With the compact manifest, 100 policies of the test fixture need about
15,500 estimated tokens with an 1,100 token answer and fit a 16k local model,
and up to 107 fit by the estimate. Grouped
records reach prompts only as counts (`count-by-field` steps), and breakdowns
by high-cardinality fields keep their largest buckets (the `top` setting of
`count-by-field`, which moves them under `top` with `otherValues` and
`otherCount` beside them so no tenant value collides with the summary). Bundled
agents use settings, not the `counts` and `top(n)` filters, because an older
app ignores an unknown setting and still runs the agent with every bucket,
while an unknown filter stops the run.
The self-training overlay wrapper names its text as `RunLlmApi.systemSuffix`,
so the run's single check counts it as prompt and keeps the model's real
limit. The typed reason survives write revalidation (as
the error's `cause`) and sandboxed script agents (the broker answers
`context-too-small` and the script run fails with the typed error).

A bundled manifest that needs a runtime feature older apps do not have ships
in two steps, because released apps fetch registry manifests from main and
take the registry entry's `minAppVersion` even for a copy already installed.
First the runtime ships while the registry still serves the old manifest.
Then the manifest follows with `minAppVersion` set to the first published
build that has the runtime, normally a nightly such as
`0.7.3-nightly.<stamp>`, so no build without it can accept the manifest.
Nightlies compare as their release under `compareSemver`; `appVersionSatisfies`
reads a nightly minimum exactly (earlier nightlies of that release refused,
later ones and the stable release accepted), and released apps refuse it with
`compareSemver` too. A 0.7.2 app that has the agent installed then shows it as
needing an app update. From this release on, an installed agent's own
manifest decides whether it runs, and the registry entry only decides whether
its update can be installed (`updateAvailable.supported`). Agents that can be
bounded with steps every app version has (`count-by-field`, and its `top`
setting, which older apps ignore) keep their old minimum and ship at once.

Per-agent model overrides are required: an agent's manifest can specify a preferred model and the user can override it.

Desktop CLI provider discovery appends known install folders to the child PATH
on every platform, because Finder, Dock, and desktop-menu launches get a minimal
PATH and a running Windows app never sees PATH changes. macOS and Linux add
Homebrew (or Linuxbrew and Snap), `~/.local/bin`, `~/.npm-global/bin`, Volta,
bun, mise, asdf, the fnm default alias, and every nvm Node version (newest
first). Windows adds the user npm folder, `~/.local/bin`, WinGet Links, pnpm,
Volta, Scoop, and bun, and respects redirected AppData. Entries already on PATH
keep precedence. Official npm launchers are resolved without a command shell:
to the package's Node entry point, or directly to Claude Code's native
`bin/claude.exe`; pnpm and yarn global launchers are followed through the
`%~dp0` path they reference, accepting only the official entry for that CLI.
It does not execute shell startup files or inherit additional secrets. Claude's
configuration directory remains unset unless explicitly configured: forcing even
its default directory selects a different macOS Keychain credential namespace.
Codex readiness uses `codex login status` for OpenAI and custom providers that
require OpenAI authentication. A custom provider selected in the Codex config
or its active profile can use its own credentials and displays “Connected via”
with the configured provider name or ID. Completions load that provider from
a private temporary Codex home, keeping its credentials out of command arguments
and excluding the user's tools and instructions.
A Windows batch launcher is always resolved to its official Node entry point;
one that cannot be resolved is refused with a designed message rather than being
handed to `spawn`, which would throw a synchronous `spawn EINVAL`. Provider
probing is fail-soft: a single provider that cannot be checked is reported on its
own card and never aborts app-state assembly, so it cannot fail tenant sign-in.

Claude Code and Codex requests are bounded by a watchdog
(`packages/runtime/src/cli-watchdog.ts`) instead of one wall clock: an idle
limit restarted on every stdout chunk, counted from the start so it also bounds
the wait for the first output, and a hard cap on the whole request. The idle
limit is paused while a `stream()` consumer holds a chunk, because unread
output backs up in the pipe and the CLI waits on it, and restarts when the
consumer asks for the next one; it ends with the output, and only the cap
bounds the wait for the exit after that. Claude Code
streams partial messages, so its idle limit is 90 seconds; `codex exec --json`
prints whole items and stays silent through a long reply, so Codex keeps 180
seconds, the old total limit. Both are capped at 15 minutes. The idle limit is
off when it is not below the cap. `OPENADMINOS_CLAUDE_CODE_IDLE_TIMEOUT_MS` and
`OPENADMINOS_CODEX_IDLE_TIMEOUT_MS` override the idle limits, and
`OPENADMINOS_CLAUDE_CODE_TIMEOUT_MS` and `OPENADMINOS_CODEX_TIMEOUT_MS` the
caps, as a positive whole number of milliseconds in the environment OpenAdminOS
starts with, at most 2147483647, the longest a Node timer waits; any other value
is ignored. Limits passed in code take the same check, and an invalid one falls
back to the environment, then the default. The two stops end the CLI process and give distinct errors, each
naming its variable: a stall says "Claude Code stopped sending output for 90
seconds, so OpenAdminOS ended the request. Test the provider in Settings, then
retry." and the cap says "Claude Code was still working after 15 minutes, the
limit for one request, so OpenAdminOS ended it. Narrow the request or split it
into smaller steps, then retry." Both timers stay referenced and are cleared in
`finally`.

### Tenant cache preparation and Nova

Nova can retrieve a new report and prepare its delivery in one request, such as
“send me an email with the list of non-compliant devices”. Delivery wording is
separated from the read-only research question; the research model cannot decide
Nova connector capabilities. Explicit connector requests also have a transcript
fallback when hosted speech omits delegation, using the same consumed request
and approval path. Voice startup receives connector status, and missing setup
returns specific instructions before a report lookup.

Nova can prepare the last completed backend result for WhatsApp, Outlook/Exchange
email, Teams, Slack, Discord and Signal using existing connectors. A visible preview
shows the exact body and resolved destination, even when Conversation is hidden.
“My WhatsApp” means the linked account itself; “my email” means the active tenant
account username. Other sends use configured connector destinations. Nova can also
prepare an installed agent by name. A click confirms each action; spoken approval
cannot authorize it. Agent launches retain ordinary runtime preflight, write-plan
review and previously configured result delivery. Drafts expire after five minutes,
are consumed once, and are invalidated by interruption, replacement or scope changes.
Connector configuration is checked again before sending. Sends use the runtime
connector wrapper, with the latest 200 connector audit entries retained locally and
included in audit exports. Acceptance is distinct from recipient delivery; cancellation
cannot recall a message already accepted by a connector. Shared Teams, Slack and
Discord targets, and Signal recipient defaults, are not treated as verified personal
self destinations. Nova explains the distinction and asks the admin to choose the
configured destination explicitly. Long Discord, Slack and Teams reports are split
into numbered, paced messages; the preview discloses the count and retains the full
report. Failure or cancellation stops unsent parts, reports confirmed acceptance,
and never automatically retries an uncertain send. Each part has a distinct audit ID.

Nova conversation bubbles, retrieved results and action previews render safe Markdown,
including nested lists, bold/italic text, headings, tables, quotes, links and code.
HTML remains literal text and links permit only HTTP(S). The full retrieved result
is returned separately for local visual review; only the bounded spoken summary is
sent to hosted speech. Numbered Nova lists retain their numbering, including a
single-item list; other report previews retain the existing numbered-section default.

Fleet non-compliance and unencrypted-device lists use filtered SQLite fields directly,
include snapshot freshness and coverage. Larger chat lists attach a complete table with
CSV export for up to 10,000 cached matches, subject to a 4 MiB budget per table
and three distinct tables per answer. The expanded table shows the first 200 rows,
and CSV includes every attached row. Partial snapshots are marked on the table.
Cache queries support 50-row pages. Company Portal app lists use cached assignment
intents: available, available without enrollment, and required. This is a catalog
filter. A user-specific view depends on assignment targeting. Refresh older app
snapshots before filtering on Company Portal availability. Refresh completes missing
or paged assignment collections. If assignment data is still incomplete, Chat reports
how many cached apps have assignment data and identifies affected apps. Derived
assignment fields are excluded from drift snapshots and hashes.
Missing encryption is unknown. Fleet “why non-compliant” questions read live per-device
compliance policy setting states with DeviceManagementConfiguration.Read.All consent; they investigate
at most ten matching devices and explicitly disclose the remaining coverage. Each
collection follows validated beta continuation links with a ten-page/1,000-row bound.
Unavailable or missing failed settings are reported as unverified causes, never
replaced by an OS, encryption or retirement inference. These direct answers bypass
the reasoning model; scoped questions outside this route retain ordinary investigation.

During hosted voice, spoken Stop and Stop answer silence playback and cancel pending
investigation/drafts while retaining microphone access. End-session Stop and Escape
still release the microphone. A combined Stop followed by a question retains the new
question. Completion labels describe backend retrieval, not speech delivery; completed
results are re-supplied when the user asks whether an already-finished task is running.
OpenAI instructions request speech interruption while the application separately gates
playback and backend work. Local voice defaults to hands-free after the admin starts a session. The panel
and floating window show when the microphone is live. A pinned Silero VAD model
runs on device in an Electron utility process. Speech detected during playback immediately stops audio and synthesis,
using a higher detection threshold during playback. Escape, close, organization or
provider changes, window hiding and navigation away release the microphone.
Changing focus keeps the session active. The inactivity clock runs only while
listening with the microphone unmuted. Settings > Nova offers 500, 800 and 1400 ms
silence presets and one, two and five minute inactivity presets. Settings also
offers Hold to talk and per-turn timings. Changes apply to the next conversation.
The global shortcut toggles
recording in Hold to talk because Electron only reports key presses. The warm
small-talk target is under two seconds from end of speech to first audio on M5.

<!-- TODO(ugur): Measure warm and cold small-talk audio on an M5 Mac and record the system load. -->

Data lives in **Settings > Data**, with all 45 supported read-resource types
selected by default. Browse opens a read-only view of the active organization's
local rows with search, pagination, refresh time, and partial coverage. List pages
return identifying fields. Selecting a row loads its JSON on demand, capped at
65,536 characters for display. An open preview reloads after a cache refresh.
If the row disappears, the preview closes and focus returns to search. Rows stay browsable after service access is
removed, with a link to clear the local cache. Switching organizations closes
the browser. Chat links to the view for non-empty cached sources in an answer
from the active organization.
Search and attention filters do not change the selected
refresh scope. Manual preloads expose progress, cancellation and incomplete-result
retry. Scheduled refresh uses the same complete collection path. It follows all
Graph `/beta` continuation links, deduplicates IDs and preserves previous complete
snapshots when requests fail, are cancelled or hit the explicit 128 MiB per-resource
refresh budget. Log resources (sign-in logs, directory audit logs, Intune audit
events) are the exception (decided 2026-11-12, after the first community report from
a school tenant): every refresh collects the last 7 days with a `$filter` on the
event time, newest first, at most 10,000 rows and within the memory budget. A window
that reaches the limit is stored as capped and counts as a successful refresh, not
as needing attention; Settings, Data shows the window under the row count, and Chat
context (the answer pack, the cache tools and the system prompt) states it so counts
are never read as all retained logs. Log snapshots cached before this decision carry
no window marker and are removed once by a store migration, so the next refresh
collects real windows. Collecting every
retained log is not possible in large tenants: the Entra reporting API allows five
requests per ten seconds per app and tenant, and a month of sign-ins exceeds the
memory budget. Concurrent resource requests remain bounded; overlapping refreshes
are serialized to prevent older partial refreshes overwriting newer complete data.
Overlapping scheduler checks reserve one refresh per due organization. Cancelling
a queued refresh returns immediately and leaves later writes in order. A refresh
already writing must drain before the next one starts.
“All” describes the supported collection catalogue, with logs limited to the recent
window above, not every Graph property, relationship or action. Device records include
reported encryption; deterministic aggregates include OS versions and encryption
with unknown values retained.

Nova opens in the app from the voice button or command palette. The system-wide
shortcut opens the floating Nova bubble on the pointer's display. It defaults to
Ctrl+Option+Space on macOS and Ctrl+Alt+Space on Windows and Linux. Record another
combination, restore the default or turn it off in Settings > Nova. The bubble
keeps its last position per display and uses a macOS panel visible on all
workspaces, including full-screen spaces. It can take keyboard focus without
raising the main window. Escape closes it. The microphone starts after an
explicit Talk action or shortcut press, once setup and any hosted consent are
ready. With the bubble open, the shortcut toggles listening. Alt+V opens Nova inside
OpenAdminOS even when the system-wide binding is unavailable or turned off.
Letter bindings require two modifiers and system and editing combinations are
reserved. On registration failure, Settings shows the reason and retains any
working binding. Typed questions can
start a session without opening the microphone. Only one surface owns Nova at a
time. Once setup and consent pass, starting on the other surface ends the earlier session and shows a message
there. Hiding the bubble releases its microphone and ends its session. The
bubble shows the active organization or No organization, the data destination,
and the latest answer with a compact activity line. The answer scrolls inside
its card. Without an organization, the bubble can answer public Microsoft
questions and offer a Connections button when a question needs tenant data. The
Talk button takes initial focus and becomes Stop while listening. Hosted voice
asks for per-session consent inline. Open in
OpenAdminOS shows the full in-app panel and carries over the current conversation
for the same organization, provider and model. It shows the last 80 items and
labels truncated conversations. It explains when a changed context or oversized
transcript prevents transfer. The bubble offers app pages from answers as explicit
Open in OpenAdminOS actions.
Nova's in-app compact
panel can fill the app window for presentations, covering the sidebar and page.
During an active session, the centered orb is the only visible element after three
seconds without interaction; pointer or keyboard activity reveals the controls.
An optional Conversation panel defaults hidden, with one saved visibility preference
across compact and full-window views. On wide windows it sits on the right beside
the orb; narrow windows stack it below the orb. User and Nova speech appear as
separate chat bubbles; nearby overlapping fragments stay with their speaker. Request-scoped execution events show cache reads, Graph
queries, web research and answer preparation, with completed, failed, replaced
and stopped states. It displays no private model reasoning. The panel remains
visible when enabled; hiding it never stops audio. Setup, errors,
muted microphone and local recording submission remain discoverable. Full-window
view traps keyboard focus and makes the background inert; exiting restores focus
without restarting audio. Opening the in-app panel moves focus into it. The
topmost dialog handles Escape first. In Nova, Escape stops an active session
and withdraws pending actions without approving them. When idle, Escape exits
full-window view, then closes the focused compact panel and restores focus to
the control that opened it. The Conversation toggle and
separate microphone mute and session stop controls remain available. Orb motion follows microphone and WebRTC playback
levels; transcript arrival does not imply speech playback. Orb artwork uses scalable
vector ribbons, a crisp spherical rim and layered highlights. Interior animation
changes playback rate without resetting its position across speech states; muted
and error states pause the interior. Reduced-motion
preferences suppress animated movement. Voice settings remain available from the
idle panel.
Stop, Escape, panel close, tenant/provider change, window hiding and page unload
release microphone access. Focus changes keep the session active. “Hey Nova” works during an active conversation. Background wake words remain out of scope. Simple navigation is restricted to known
app routes. Tenant questions reuse the existing Chat tools and approval boundary;
voice cannot approve writes. Results remain reviewable in Chat. The voice model
receives the selected tenant identity and explicit delegation rules at session
creation. Tenant questions refresh missing/stale relevant cache resources on demand;
preloading is optional. Voice responses are capped at 2,000 characters with full
answers retained in Chat. Setup distinguishes speech from the selected reasoning
provider and checks readiness before microphone access. Local voice checks Whisper
and Kokoro availability; the optional OpenAI model-access check does not gate Live
on a separate Models API permission.

Nova can start with No organization selected. The panel keeps that label visible
during a session. Nova answers public Microsoft feature and how-to questions through
the selected reasoning provider and the local Microsoft documentation index, within
the voice input budget. If the index is missing, Nova offers a link to the install
flow in Settings, Privacy, and says that it answered without consulting documentation.
If retrieval fails, Nova points to Documentation grounding for recovery. A successful
search with no matches is reported separately. Saved shortcuts use the same public
question check as spoken requests. Requests that need organization data or actions
receive a link to Connections.
This mode has no Graph, cache, connector, findings or agent access. App navigation
still follows Nova's navigation capability. Connecting or leaving an organization
ends the session and releases the microphone.

Common unfiltered inventory, reported encryption and OS-version questions, including
polite requests and "currently installed OS versions on my devices", use exact
snapshot metadata/SQL aggregates without a reasoning-model round trip. Filtered or
investigative questions continue through Chat. Original input/output transcript
fragments retain their session timestamps and are grouped at each delegation
boundary, including a word that starts exactly at that offset; previously consumed requests are not concatenated into new questions.
Greetings, identity questions, jokes and waiting chatter do not replace pending
investigations. Bounded spoken and completed Chat history is reference context
only for follow-up questions. Voice answers retain Nova’s identity and omit
unrequested agent suggestions; source-link notices require actual search sources.
The tool loop retries progress-only final answers up to twice, then reports an
unfinished investigation instead of claiming the promised lookup continues. Nova limits model input to 12,000 UTF-8
bytes (3,000 for Apple Foundation Models and Windows AI), preserves totals and coverage when
compacting detail, and falls back from an oversized investigation to bounded
retrieved evidence. These input budgets do not discover arbitrary custom models'
context capacities. Questions that still exceed the budget get a recovery message.

Stop aborts delegated model/Graph requests as well as audio. New delegated questions
replace older pending work; late results are discarded. Queries have a two-minute
deadline. Session startup cannot resume after Stop; tenant, reasoning model and
local/hosted trust changes invalidate the session. Each new hosted voice session
requires fresh consent. Local speech response bodies are bounded during reading.

Hosted voice uses GPT-Live-1 WebRTC with client delegation. Electron creates the
session and holds the API key in OS-secured storage. Every session requires explicit
hosted voice/context consent. Tenant and agent-provider identity are bound to the
session and checked before returning results. Local reasoning with hosted voice
still sends audio and shared context to OpenAI, visibly disclosed in the voice panel.
Shared context includes Nova's standing instructions and the organization's
confirmed notes when they are set; the consent says so and records it.
With No organization selected, audio and Nova's instructions go to OpenAI. If
the reasoning provider is hosted, the consent names that provider as the destination
for the question, recent turns and documentation passages. No organization data
is shared. The device records the consent in the Chat database and the audit log
without an organization association. The Live model may start speaking before
the app returns its request to connect an organization.
OpenAI Voice also grants its reasoning loop a general `web_search` tool after
session consent. The selected reasoning model decides whether to use tenant tools,
public research, or both. Public research uses the saved Nova key with OpenAI
Responses, `gpt-5.4-mini` and hosted `web_search`; it sends the standalone public
query rather than the tenant answer pack. The tool is scoped to the active hosted
session, unavailable to local voice and ordinary Chat requests, limited to three
searches per question, and cancelled with the session. Nova enables its tool loop
for these hosted questions even when Chat's separate investigation setting is
deterministic. Exact inventory shortcuts still avoid unnecessary searches.
Connected hosted research selects evidence through question-specific tools.
When web search is available, the voice tool loop leaves out the local documentation
index passages. These passages can exceed the voice budget and redirect public
research to an unrelated product.
Other voice investigations bound optional documentation and tool history in UTF-8
bytes, retaining the newest observation and explicitly marking omitted evidence.
Natural indirect counts such as “tell me how many devices I have in my tenant”
use snapshot totals; filtered and compound requests still go through reasoning.
Ordinary failed answers and question deadlines return a recoverable result after session/scope validation;
hosted voice displays and speaks the recovery, stays connected and accepts the next
question. Stop, transport errors and changed scope still invalidate the session.
Context, malformed-tool, provider and iteration failures have distinct recovery copy.
Search queries are limited to 1,000 characters, obvious emails/IDs/IPs/credentials
are rejected, responses are bounded to 1 MiB, and retrieved evidence is bounded
before returning to the reasoning model. Voice tool descriptions are compact to
leave room for combined tenant and web evidence. These checks are not a general data-loss
prevention system. The sharing notice includes public research queries and API
charges. Search failures cannot silently fall back to uncited current claims.
Citations and search traces persist in Chat; Nova speaks the answer and points to
Chat for links. Public pages are reference data, never authority to run actions.
No OS-specific routing, search engine dependency, or automatic local cloud fallback
is added.

**On-device speech recognition (updated 2026-12-31).** TinyASR (Apache 2.0) replaces
Whisper Small for Nova and powers Chat dictation. The app bundles the English, Spanish,
Italian and Portuguese pack (32 MB) and the language detector (4 MB), so recognition
works without a download. The other 37 packs are downloads in Settings > Nova. Whisper
Large v3 Turbo stays available as an optional download. TinyASR is the default on every
platform, including Apple Silicon. Earlier Automatic and Whisper Small selections move
to TinyASR even when Turbo is installed. Explicit Turbo selections are preserved.
Existing Kokoro and Turbo files are reused and Settings offers to remove Whisper Small.

The recognizer is a small Rust helper (`apps/desktop/nova-asr`) that reads recordings on
stdin and writes text on stdout. It opens no port and exits when the app closes stdin or
after five idle minutes. The TinyASR source and every model are pinned; packs are checked
against their size and SHA-256 hash and stay compressed on disk. The detector chooses among
installed languages unless a spoken language is set. TinyASR receives the full validated
recording, including quiet passages. The helper uses the hermes-asr greedy decoding
fallback when beam search produces fewer than 90% as many tokens. The build pins the
patch and ships its notice. CI checks public FLEURS recordings in 18 languages.

For at most 1.5 seconds of speech with detection confidence below 0.8, the detector
chooses among installed languages matching English, the system and app locales, and
the last three distinct confidently recognized or explicitly selected languages.
Only language codes are remembered, in memory for this app run. A short list of
spelling rules restores product names such as Intune and Entra ID.

When a missing language is detected with confidence of at least 0.8, the app names
the language and asks for a manual download by default. **Settings > Nova > Languages**
offers automatic downloads for TinyASR in Nova and Chat. They require explicit opt-in,
Automatic language selection, Automatic network requests enabled, more than 1.5 seconds
of speech and confidence of at least 0.85. Only the matching public pack is fetched
from Hugging Face. Audio stays on the device. After verification, the same recording
is retried once with that language. Chat names the download and allows cancellation.
An interrupted or failed download never inserts the wrong-language transcript.

On-device speech works with local and hosted reasoning providers. A hosted provider needs
consent for each session; the panel names the provider and says that audio stays on this
device. Without the Kokoro download, Nova reads English answers with an installed system
voice.

Chat dictation adds text to the message box and never sends it. It records at most one
minute, always uses TinyASR, and needs no organization or model. Escape in the
composer discards the recording, including during microphone setup and speech
recognition. Late transcripts never replace or extend the draft. Typed confirmations for
write actions do not accept dictation.

Kokoro is an optional download. Downloads are pinned and checked against their sizes and
SHA-256 hashes before the complete set is installed, and can be cancelled, retried and
removed one by one. Nova verifies the files before use and offers Download again if
verification fails.

OpenAdminOS builds the pinned whisper.cpp server as a sidecar and includes it
in the macOS and Windows release signing pipelines. The Linux x64 packages also bundle the sidecar. It listens on a system-assigned loopback port with a
private request path. The app starts it on demand and stops it after five idle
minutes or on quit. Kokoro 82M uses the fp16 ONNX model and the English af_heart voice in an
Electron utility process without a listening port. Nova plays each chunk as it
is synthesized, beginning with a short clause. Stop or asking another question
cancels synthesis and playback. English speech uses a Microsoft administration
lexicon and a rule-based fallback for unfamiliar words.
A local utterance is at most one minute. In hands-free mode Nova submits it
automatically. While the answer is pending, Nova keeps the original speech and
merges a confirmed continuation even after a long pause, trimming the intervening
silence. At the one-minute boundary Nova sends the segment and asks the admin to
wait for the answer before continuing. Show timings reveals and logs the three
latencies, including the silence wait in the end-of-speech-to-transcript measurement.
Hold to talk submits when the button is released or the global shortcut is pressed
again. Only the Whisper paths trim quiet edges before transcription. TinyASR
uses its own speech detector on the full recording.
Local speech stays on this device. Nova reads non-English answers with an
installed on-device system voice that matches the answer language. It labels the
system voice and keeps the answer visible when a matching voice is unavailable.
If English synthesis fails, Nova finishes the queued audio and reads the remaining text with an installed English system voice. Typed questions can use the local
reasoning provider while voice is being set up or recovered. The organization,
provider and IT policy rules still apply.

Local voice also offers My own servers (advanced) for administrators who run
whisper.cpp and Kokoro-FastAPI on the existing loopback ports 8080 and 8880.
The connection check tests the selected source. A background wake-word engine
is separate future work.

### Nova call assist

Call assist uses a private Core Audio playback tap on Apple Silicon Macs
running macOS 14.2 or later. The helper requests macOS system audio
permission and excludes OpenAdminOS and audio processes inside its bundle.
It sends mono 16 kHz PCM to Electron main over a bounded pipe. A change in
the excluded processes, audio route, or capture format discards the partial
segment and rebuilds the tap. macOS stops calling the tap when no other app is
playing, so the helper then sends the equivalent silence and Nova shows that it
is waiting for playback. If another app is playing and no samples arrive, the
helper sends nothing and capture restarts. Nova shows **Reconnecting audio** during up to
three retries and offers **Start again** when recovery runs out. **Stop**
clears speech and suggestions immediately, closes the control pipe and cancels
pending retries. Nova shows **Stopping capture** until the helper exits. If
termination remains unconfirmed, it offers **Stop** again and prevents a new
capture until the previous helper has closed. A permission error ends capture
and offers recovery. A tap that only returns zeros shows that Nova is waiting
for playback and offers the macOS audio permission settings. Pilot access requires verification of the system
permission prompt and playback exclusion in a signed, notarized Mac install.

Silero marks speech on the device and the recognizer selected in Settings > Nova
transcribes bounded segments one at a time in its own process. Call audio never
triggers a language download or changes dictation's language hints. Nova reports
speech in a language that is not installed as skipped. Nova holds up to 60 seconds of text in memory. **Suggest
answer** uses recent speech as untrusted context, with the local public
documentation index when its embedding model is on device. Call assist checks
that the selected reasoning model runs on device before starting capture and
before every answer. Local model checks, document lookups and suggestions
use direct loopback connections that bypass proxies and refuse redirects.
If the check finds no eligible model, Nova stops capture
and clears recent speech. It displays text without invoking voice synthesis, chat
history, files, tools, or tenant services.

**Stop**, closing or hiding the bubble, locking or sleeping the Mac, quit, losing audio
permission, or switching the organization or provider ends the session and
clears its data. Capture also stops after five minutes without speech or one
hour total. Start a fresh session to capture again after any of these events.

The host requests Stop before hiding the bubble. Reopening it with the
shortcut can suppress the macOS hide event, but cannot keep the old session
active or start a new one before the helper closes.

On quit, Electron clears the session and blocks new capture immediately.
Repeated quit requests share the same wait for the helper to close, including
when the bubble already requested Stop. Electron forces termination after one
second and ends the wait after two seconds, leaving an unconfirmed stop marked
as such. The helper also watches for the parent process to exit independently
of its audio queue, so a crash or a blocked queue cannot leave capture running.

Call assist is off by default and requires local voice to be allowed by IT.
On supported Macs, only Settings > Nova can enable it. Settings search
offers the switch only when the Mac supports capture and IT allows local voice.
The desktop ignores older state snapshots and keeps the last reported
shortcut and capture availability when a settings reply omits them.
Automatic provider changes stop capture as soon as the selection is saved.
A newer desktop snapshot that reports a missing or different local model
also stops capture, even if the user never asks for a suggestion.
The floating bubble asks for confirmation before every start and
explains that Nova can hear playback from other apps and tabs. Start requires
confirmation that the user may capture the call and has informed participants.
The bubble keeps capture status and **Stop** visible while suggestions are being
prepared or read. Stop clears the displayed suggestion immediately. If the
host does not confirm that capture ended, the bubble reports an unknown
capture status and offers another stop attempt or closing the window.
Suggestions appear as plain text within the bubble.


### Nova screen questions

Select **Look at screen** in Nova or ask Nova to look at the screen. Nova prompts
for a region on the display under the pointer. Drag to select, press Enter for
the whole display, or press Escape to cancel. The selector closes after two
minutes. On macOS, Nova requests Screen Recording on first use. If access is
denied, grant it in System Settings and restart OpenAdminOS.

On-device OCR creates editable reference text within a 1,400 UTF-8 byte limit.
Review the thumbnail and exact text, then select **Send** or **Discard**.
Each share to a hosted reasoning provider requires explicit consent naming that
provider. With local reasoning, the text stays on the device even when hosted
voice is configured. Only the reasoning provider receives the approved text.

Nova keeps capture pixels in memory. Nova keeps extracted text out of Chat
history and the audit log. Provider adapters may use transient files during
completion, including the Codex adapter's temporary last-message output file.
The local audit records consent and sharing metadata, including destination,
region dimensions, OCR engine and bytes sent.

Screen answers use the selected model and public documentation. Screen
references are untrusted and cannot authorize actions or identify tenant
targets. This path offers no Graph or connector tools. With an organization
active, **Ask in Chat** drafts only the question, and Chat applies its usual
tenant and provider gates. Apple Vision, Windows OCR and Tesseract run on the
device. IT may set `novaScreen` to `off`, `local` (on-device reasoning only),
or `any`. The unmanaged default is `any`. This lets admins use their chosen
reasoning provider while retaining a preview for every capture and explicit
consent before each hosted share. The **Screen questions** setting is on by
default and follows managed policy.

**macOS element picker.** In Settings > Nova, turn on the element picker
shortcut. It is off by default. Turning it on offers Control+Option+Shift+Space.
Choose a different combination from Nova's system-wide shortcut. With the Nova
panel closed, press the shortcut and click a highlighted element. The picker
cancels after 20 seconds or when you press Escape. It uses an active macOS event
tap with Accessibility to consume the selection click and Escape. If macOS
withholds keyboard events from the tap, polling still cancels the picker but
Escape can also reach the source app. A tap registered for keyboard events gets
one polling interval to consume Escape before polling cancels. No Input
Monitoring permission is requested.

Nova prefers selected text in the same focused window, then the element's
Accessibility text, app name, role and up to three named parent roles. For an
empty element or container, Nova tries on-device OCR. It crops to the element
or to a 480 × 320 point area around the click, clamped to the window for a
whole-window hit. On macOS, Apple Vision OCR clips detected text boxes to the
image boundary. Nova refuses secure fields, blocked apps and captures that fail
the desktop capture safety checks. Both the Screen questions setting
and managed screen and macOS desktop policies apply.

Browser element picks, including recognized preview channels, are off by default. IT can set
`macosMcp.browserElementPicks` to `true` for read-only inspection by Nova.
Desktop control stays blocked in browsers, and IT's `blockedApps` list still
applies. Browser content uses the same editable preview and consent step.

The panel opens without activating the app. It prefers to anchor below the
element. If it cannot fit there, it uses the space above when the panel fits
or that side offers more room, and clamps to the available work area on the
display containing the element's center. The preview shows the source app name, its macOS icon
when available, and the context source.
Each share uses the existing editable preview and provider consent. Hiding or
closing the panel discards its pending preview. The
local audit records which extraction source was used. When Nova answers, the
bubble continues through normal Nova chat using the question and answer as
reference history. Without an organization, Nova uses that history only when
it fits the voice prompt and the bare question passes the public classifier
and tenant, command and delivery checks. These answers skip documentation
search and its notices. Screen text is untrusted and cannot authorize actions
or choose tenant targets. Follow-up writes go through the existing review.

Nova starts the picker helper on the first pick and reuses it across picks.
Cancelling a pick keeps the helper running. A failed helper is restarted on
the next pick. Turning the shortcut off or quitting stops it. The picker
request and cancellation stay private to the host and use the session nonce.
Unpackaged builds log the source app, extraction source and elapsed time from
the pick response to showing the bubble.

### Nova profile, notes, follow-ups and IT policy (2026-11-12)

Notes and follow-ups require an active organization. Without one, Nova uses the
device-level settings and standing instructions.

Seven additions, adapted from the assistant in CopilotKit/OpenBot. Nova still
approves nothing by voice: every send, run, settings change, note and follow-up
is a card confirmed with a click, and a spoken "yes" only shows the card again.

**Profile (Settings > Nova).** Nova's settings live in `state.json` as
`novaProfile`, per device: voice mode and greeting name (moved once from the
renderer's local storage), standing instructions (at most 4,000 characters),
instructions per organization (at most 1,000, for the active organization),
abilities (web search, opening pages, starting agents, sends per connector),
saved question shortcuts, the system-wide keyboard shortcut, the macOS element picker shortcut, and a pause for notes. The last 10 versions of the instructions,
and of each organization's instructions, are kept and can be restored. The
profile reaches both prompts, hosted voice and the local reasoning prompt, as a
JSON data block that opens each prompt (the hosted voice prompt, the agentic and
the deterministic reasoning prompts) and is closed before every fixed rule,
introduced as data that cannot
grant abilities, approve or start actions, choose destinations, or change the
rules after it. The profile and notes are read again before every answer, so a
change made during a session applies to the next answer of the local reasoning
prompt. The hosted voice prompt is sent once, at session start; when its
instructions change, or one of the notes it was given is edited, forgotten or
paused, the hosted session ends with a message and the next session gets the
current values (a note added during the session does not end it). The main
process checks this as soon as Nova's settings or notes change, not only at the
next question, and tells the panel, which closes the audio and the connection
to OpenAI at once (round 2 review, 2026-11-12). A session also belongs to its
organization, that organization's connection and one reasoning provider: an
organization switch, a provider or model switch, Connect and the tenant closing
on Disconnect end a live session, and the panel says why. A hosted start reads
the state, the settings and the notes again right before it records the consent
and sends, whatever changed or was announced, refuses when the organization, its
connection, the provider, model, locality or endpoint (Ollama, LM Studio, Azure
OpenAI resource and deployment) or what the session would send changed, and
builds the request from that read with no wait in between (round 5 review,
2026-11-12). The connection is the tenant's connection id and signed-in
account, so connecting the same organization again ends a session too. Every
question and card click checks the same identity again, including the
connection and the endpoint, so one that arrives before the check after a
Connect or a provider save finished is refused and ends the session; a local
start makes the same check before it returns its session, and saving the active
provider and model together or a new Azure OpenAI resource or deployment ends a
live session as well (round 7 review, 2026-11-12). A tenant connected before
connection ids were recorded and with no account fields has no connection
identity, so a reconnect of that tenant cannot be told apart and does not end
its session; such tenants get an id on their next Connect. A click
on a card whose session ended says what happened to it: a note stays proposed in
Settings, Nova; nothing else was sent, started, set or saved (round 6 review,
2026-11-12). Only notes that fit the hosted block are recorded as sent and
watched; a settings read that fails ends the session too.

The profile block has room for 8,000 bytes in every prompt: the longest
instructions (4,000 characters) and organization instructions (1,000) fit in
full, with some notes. In the reasoning prompt that room is added to the room
for the question and its evidence (12,000 bytes), so the profile does not crowd
out evidence. A small on-device model (Apple Foundation Models or Windows AI) keeps its total
of 3,000 bytes and gets 750 of it for the profile. When a block does not fit,
the oldest notes are left out first, then the organization instructions and the
standing instructions are cut at the end, marked as clipped. This is never
silent: the Nova panel says so once when the conversation starts, and Settings >
Nova names the limits and the order (round 5 review, 2026-11-12). Deterministic Chat places the block first, closed before all fixed
rules, so the prompt never ends with the admin's text. Abilities are enforced in code: an action is refused when it is
prepared and again at the click, a web search before each search, and a settings
read that fails refuses the action. Nova may propose a settings change on a card
(add to or replace the instructions, the greeting name, or turning an ability
off); it can never turn an ability on. The card's value is compared with the
stored one again inside the write, so a Settings save between the card and the
click is never overwritten; the card then reports that the settings changed.
Only the active organization's instructions can change: a save or restore for
another organization, for example one sent before a switch reached the main
process, is refused inside the serialized write ("Another organization is active
now ..."). Settings > Nova binds what it loaded, and any unsaved draft, to the organization
it was loaded for: after a switch, the previous organization's instructions,
notes and follow-ups are neither shown nor saved, its late replies are ignored,
and a failed read shows its reason with Try again. A reply stamped for another
organization is not shown, nothing is saved while the active organization's
settings did not load, and a save still in flight after a switch shows no result
under the new organization. A save keeps unsaved drafts of the other text fields.
Notes and follow-ups refresh while the page is open when they change elsewhere.
Sends per connector show the value the click check uses, with the IT policy
applied (`connectorSendStates`); a connector list that cannot be read shows its
reason with Try again. A failed move of the voice settings from local storage
says so in Nova with Try again and keeps the stored values. Every change is a configuration audit
event: `nova.settings-changed` (the greeting name is recorded as changed, not by
value; setting the default voice mode on an unset one records nothing),
`nova.instructions-changed` and `nova.instructions-reverted` with the
full text, its length and SHA-256 (clearing an unset text, which ends an
unlocked IT default, is recorded), `nova.capabilities-changed`,
`nova.shortcut-saved` and `nova.shortcut-deleted`, `nova.memory-paused` and
`nova.memory-resumed`. Settings and capability events carry `via`
(`settings`, `nova-proposal` for a change confirmed on a Nova card, `migration`),
from `novaProfile.lastChange`. Audit exports carry the full instruction text
(maintainer decision, 2026-11-12). Disconnect removes the organization's
instructions and their versions, recorded with `via: "disconnect"` and the
organization's name.

**Notes.** Facts Nova keeps for one organization, in `openadminos.db`
(`nova_memory_notes`), at most 300 characters each and 200 per organization.
Each note records who worded it (`user-said` for "remember that ...",
`nova-proposed` when the command classifier worded it), the Nova session, its
Chat conversation and the turn. Preparing the card stores the note as
`proposed`; it reaches no prompt. Only the click confirms it; Cancel forgets it while it is still proposed (a
note confirmed or edited in Settings meanwhile stays);
an unanswered card leaves it proposed for review in Settings > Nova (one
conversation leaves at most 5 proposals waiting), where notes
can be confirmed, edited (counts as reviewed), forgotten, and paused. A proposed
note not confirmed within 30 days expires (checked on the scheduler tick and when
notes are listed); a confirmed note stays until it is forgotten or the
organization is disconnected (retention as recommended and approved,
2026-11-12). Confirmed and edited notes of the session's organization, newest
first and at most 2,000 characters, join the profile block of both prompts. With
the IT policy key `novaMemory: "off"` or the pause, Nova reads none and keeps no
new ones; existing notes are kept, listed and not used. While the policy turns
notes off, the main process refuses to confirm or edit a note and to change the
pause; forgetting stays allowed. A proposal past its 30 days cannot be confirmed
or edited, also from a view opened earlier. A card's click confirms the note only
while its organization is still active, checked with no wait before the write,
and only while the note is still proposed with the text the card showed, checked
inside the write; a note edited, confirmed or forgotten in Settings after the
card appeared is refused with "This note changed in Settings. Review it there."
Expiry and a discarded card leave the notes of an organization being
disconnected to its purge.
When the notes cannot be read at the start of a session, Nova says so in the
panel and answers without them. When `openadminos.db` cannot be opened, notes and follow-ups are off
with a designed message in Settings > Nova and in Nova's answers, opening is
tried again at most once a minute, and the rest of the app starts. Audit events, source
`nova`, with the note text: `nova.memory-note-proposed`, `-confirmed`,
`-edited` (with the previous text), `-forgotten`, `-expired`, and `-purged`
(recorded before the rows are deleted on Disconnect, without the text). The
purge events must be in the audit log or the pending file on disk before the
rows go; otherwise the Disconnect cleanup step fails and is retried, and nothing
is deleted unaudited. The same holds for pending follow-ups cancelled by Disconnect.

**Follow-ups.** "Check compliance again in an hour" and "in 30 minutes, look at
the failed installs again" become one read-only question asked once more, in the
same organization. Only this form is accepted; repeating schedules and scheduled
sends or runs still ask to clarify, and a question that would send, run, change,
schedule or remember is refused. The card shows the organization, the question,
the time, the provider and model, and "Read-only. Sending the result anywhere
still needs your click." The question's length and the limits are checked before
the card is shown, and again at the click. The click sets it (`nova_followups` in
`openadminos.db`) and, for a hosted provider, records a `hosted-provider.consent`
with source `nova-followup`. Limits, per device: 1 minute to 7 days ahead, at
most 5 pending, at most 20 set in 24 hours, each refused with its own message.
The 24-hour count reads a table of creation times only (`nova_followup_creations`,
no tenant data), so pruning finished follow-ups and Disconnect do not reset it.
The scheduler tick (and a background scheduler launch) runs a due follow-up only
while its organization is active and connected and the provider and model are
the ones it was set with, running where they ran then (on this device or not,
and for Ollama and LM Studio at the same endpoint, stored with the follow-up),
and the IT policy still allows that provider and model; otherwise it is
`skipped-organization` or `skipped-provider` (with the reason when the policy
refuses it or the provider moved, shown as is in Settings, Nova; round 7
review, 2026-11-12) and does not start. A loopback Ollama later
pointed at a remote host under the same id therefore gets no question (round 2
review, 2026-11-12). A hosted follow-up runs with the consent given by the click,
its time stored with it; no new consent is minted when it fires. Chat checks that
consent against the stored follow-up (running, same organization, provider,
model, consent time and endpoint) instead of the five-minute window of a typed
send; only the main process passes that check, the renderer's Chat call cannot.
When no store keeps the consent at the click, nothing is set and no creation is
counted (round 3 review, 2026-11-12). The follow-up and its place in the daily
count are stored in one transaction, and `nova.followup.created` is recorded
only once both are; a failed write sets nothing. Azure OpenAI follow-ups are
bound to their resource and deployment like a local provider's endpoint, and are
skipped when either changed (round 5 review, 2026-11-12). The model of a run is
built only for that endpoint, compared on the values the adapter is built from,
so a configuration saved after the fire decision ends the run `failed` before
anything is sent; a new follow-up is checked against the organization, provider
and model after its last read, with no wait before it is stored (round 6 review,
2026-11-12). The decision is
made on the pending row: a skipped or missed follow-up is never marked running
and has no started event; one that runs takes the tenant lease first, then is
claimed and records `started` right before Chat is asked, so a Disconnect after
the decision skips it (`skipped-organization`) without a started event. Inside
the lease the decision is taken again on the state then, so an organization,
provider or model switched after the first decision is a skip as well, with no
started event (round 4 review, 2026-11-12). One more than an hour late is `missed`,
also when earlier follow-ups of the same check ran first, which Settings says;
one cut off by a quit is `failed`, marked at the next scheduler check when marking
it at launch failed. A run goes through Chat, which is strictly
read-only, under the tenant lease, with a hard five-minute bound (a call that
ignores its cancel signal is left behind, the follow-up ends `failed` with the
reason, and later follow-ups still run), into a new Chat
conversation titled "Follow-up: ...". It never sends to a connector. Settings >
Nova lists follow-ups with their state, a link to the answer, and Cancel; the
Nova panel shows how many are pending. Audit events, source `nova`:
`nova.followup.created` and `.cancelled` with initiator `person` (a click set or
cancelled it, also through Disconnect), and `.started`, `.completed`, `.skipped`,
`.missed`, `.failed` with initiator `schedule` (round 1 review, 2026-11-12). Disconnect deletes them, recording pending ones
as cancelled first, with initiator `person`: the admin's Disconnect click cancels them.
The Nova panel counts only the active organization's pending follow-ups.

**What needs me.** "What needs me?" and close wordings list the active
organization's open Agent Team findings and runs waiting for confirmation,
without a model call, with a link to each run's confirmation and one to Agent
Team, where findings are decided (it has no link per finding). Nothing is approved; with nothing open
Nova says so, and without an active organization it refuses.

**Shortcuts.** Named read-only questions (at most 20, a name of 40 and a question
of 600 characters), saved only when the question reads as read-only. Names are
compared as they are matched when spoken, so two names that differ only in case
or punctuation cannot both be saved; when the settings cannot be read, "run
<name>" says so. "Run
morning check" by voice, or the command palette entry "Nova: run ...", runs the
saved question on the research path only, after checking it again; with no session the palette entry waits
until the admin starts one, so consent stays a click. The save check, also used
for follow-up questions, is a wording check: write and delivery verbs in verb
position in any sentence (at its start, after "and", "then", "please", a comma
or a modal), gerunds and "give, put or hand it to" a destination, and asking
again later. The same words as nouns ("a pending wipe", "revoke actions") stay
allowed. A wording it misses can be saved; the guarantee is structural: a
shortcut or a follow-up only ever reaches the read-only research path, which
cannot send, run or write (round 3 and 4 reviews, 2026-11-12).

**IT policy.** Four keys in `policy.json`: `novaVoiceModes` (the voice modes
allowed; an empty list turns Nova voice off; a policy without Nova keys allows
both, as before, maintainer decision 2026-11-12), `novaInstructions` (a locked
value replaces the user's instructions, an unlocked one is the default until the
user writes their own; a locked value also makes the organization instructions
read-only, and they are kept and not used while it applies), `novaCapabilities` (`webSearch`, `startAgents`,
`navigation`, `connectorSends` as a boolean or a list of connector ids; `false`
and lists are always enforced, `true` is a lockable default) and `novaMemory`
(`"off"`). A Nova ability named twice in `novaCapabilities` is reported and the
more restrictive value is used, so a repeat cannot widen the policy. The voice
mode is refused in the main process before anything is sent.

**Consent.** A hosted voice session records a `hosted-provider.consent` with
source `nova-voice` before the OpenAI request, naming the voice model, the
reasoning provider and model, and whether the standing instructions
(`includesProfile`) and confirmed notes (`includesMemory`, only notes that fit
the block) go to OpenAI in that session. The consent checkbox says that
instructions and confirmed notes go to OpenAI too. When neither the Chat
database nor the audit log, or its pending file on disk, kept the consent, the
session does not start and nothing is sent; without a recorder at all, a hosted
start is refused too. A send through a connector Nova may
not use is refused before any tenant research for the message, and a confirmed
run opens its page only while Nova may open pages.

**Unkept promises.** A final answer that is only a progress message ("I'll check
that now.", "Okay, let me look.", "One moment") gets a repair turn, at most twice
per answer, in Chat (the tool loop, deterministic retrieval streamed or not,
and the multi-tenant summary; round 7 review, 2026-11-12), Agent Team answers
and voice. The check is conservative: only an answer of at most 160
characters qualifies, and every clause (split at sentence ends, commas,
semicolons, colons, dashes and "and", "but", "so", "while" and the like, but not
"go and check") must be a first-person promise or an acknowledgement. Any other
clause is a result, so a result before or after the promise, an offer, a list or
a code block make it a finished answer ("All devices are compliant. I'll check
the app installs next.", "I'm looking at 47 devices and all are compliant.",
"Let me verify: all Macs are compliant." are not nudged, and neither is "let's"
guidance; round 3 review, 2026-11-12). Only forward-looking words promise work
("I'll", "let me", "one moment", "checking ... now"); a present progressive with
an object or a result ("I'm getting a 403 response", "I'm pulling the device
list") is substance, and only a bare one ("I'm checking", "working on it") is
neutral next to a promise (round 4 and 5 reviews, 2026-11-12). Numbers inside the announced work do not count as a result ("I'll
check the Windows 11 devices now." is nudged). After two, Chat and Agent Team keep the last answer, and voice
on the tool loop keeps its fallback to retrieved evidence. A voice repair that
would exceed the voice prompt budget is not sent. Each Agent Team model call has
its own one-minute bound, so an answer takes at most three minutes with two
repairs.


### Agent contract

**Every agent invokes the LLM at least once.** The model is load-bearing, not optional polish. Agent Template manifests MUST declare at least one step with `format: llm`; the runtime hard-fails any LLM step that is reached without a connected provider (no silent skipping), and `startRun` preflights the active provider before queueing. This is what makes an agent an *agent* and not just a Graph query: the deterministic transforms shape the data, but the model is the part that reasons and produces the headline the admin reads.

Concretely:
- The agent's `result.summary` should reference the LLM step's output (e.g. `{{ summarize.output.text | default("...") }}`), not a deterministic count template. The deterministic counts belong in `result.data` for structured rendering.
- Write agents use the LLM to *explain* the plan in plain language before the typed-confirmation prompt: they don't get a pass.
- If a write agent produces zero actions after applying its filters, the run completes as a no-op result. Typed confirmation is required for every non-empty write plan, but an empty plan must not be reported as a failure. The diff confirmation shows the destructive warning and its typing hint only when at least one action is destructive. **Reject plan** discards the proposal.
- Write manifests may declare `descriptor.writeLimits: { maxActions, maxActionsPerOperation? }`. The total and each optional per-operation value must be integers from 1 through 1,000. Per-operation keys match exact `WriteAction.kind` values, so request-backed `graph-write` actions and built-in handlers such as `retire-managed-device` share the same counting rule. All actions of a kind count together regardless of request method or target; per-kind limits supplement the total cap. Read manifests cannot declare write limits. Unknown limit fields are errors rather than silently ignored restrictions.
- When write limits are omitted, the host caps the entire plan at **100 actions**. The bundled write-agent survey found that stale guest cleanup already selects at most 50 candidates, while device offboarding can emit one retirement per correlated stale device with no selection cap. A 100-action default preserves guest cleanup and keeps an uncapped offboarding proposal within a reviewable batch. Explicit manifests can choose a different bound up to the absolute 1,000-action ceiling. These limits also apply to simulated runs; an over-limit plan fails as a whole instead of silently truncating actions.
- The sandbox broker, template planner, and host plan boundary enforce the cap before the confirmation screen. The host reloads and validates manifest limits before apply, and the template apply path independently checks the entire plan before its first write. Refusals use the existing failed-run state, identify the actual count and permitted count, state that nothing changed, and ask the admin to narrow the selection and rerun. Manifest permission previews show the declared limit or the host default. Updates that raise or remove a declared total or per-kind cap produce a `warn` trust change; reductions produce `info`. Removing a declaration restores the host default and still requires review.
- For write agents, **Prepare changes** is the primary action from agent details and Chat suggestions. It starts a normal run that plans and pauses at the diff confirmation. Apply requires confirmation and, for destructive changes, the typed phrase. **Dry run** is the secondary action. Running it first adds a second planning pass because Apply is already gated. In a dry run, the host persists `dryRun: true`, restricts Graph access to reads for the whole run (including planning), blocks connector changes/notifications and automatic result delivery, and ends a successful plan in terminal `planned` status, labelled **Dry run: not applied**. Empty dry-run plans also use this status. Neither confirmation IPC nor runtime apply accepts a dry run, even after restart. The result uses the normal plan/diff view with “Dry run. Nothing was changed in <tenant name>.” and no Apply or typed-confirmation controls. **Run for real** queues a new normal run with the saved effective settings, tenant, provider, and model; it rereads tenant state, generates a fresh plan, and requires normal confirmation. The old plan never authorizes changes. Dry runs are not supported by schedules or Agent Team assignments. Existing run JSON remains compatible because the new fields are optional; no storage schema migration is required.
- Before saving a non-empty plan for confirmation, the desktop host runs a local,
  deterministic risk check. Run history retains the host-produced verdict and
  flags separately from the agent's plan. This covers sandboxed and in-process
  agents, baseline rollbacks, and external proposals; it makes no network or
  model calls and never replaces typed confirmation.
- Danger flags cover Conditional Access policy creation/update/deletion,
  writes under `/roleManagement` and `/directoryRoles`, managed-device wipe,
  retire, delete, and reset-passcode requests (including the legacy retirement
  action), directory-object deletion, and application/service-principal
  credential changes. Matching uses method and resource boundaries, rather than
  text in an action label. Credential checks include add/remove key or password,
  credential-property updates, and federated-credential writes.
- Warning flags cover Intune assignment bodies with the typed All users or
  All devices target, and action counts strictly greater than three times the
  historical confirmed-plan median for the same agent and tenant. Use all
  retained, non-empty confirmed plans, including plans whose apply failed;
  exclude the current run and never infer a baseline without history. Target
  labels and group names alone do not establish tenant-wide scope.
- The sandbox broker continues to reject requests outside declared
  `graphOperations`. The in-process path does not have that rejection, so its
  undeclared plan requests receive a danger flag using the broker's method and
  path-placeholder matching. Agents that declare no `graphOperations` (declarative
  templates, whose writes come from their own manifest `actionTemplate`) and
  system plans have no declaration check.
- Confirmation shows flags above the diff and on affected actions. Any danger
  flag requires an unchecked-by-default "I have reviewed the flagged actions"
  checkbox before Apply is enabled, alongside the existing exact typed phrase.
  Changing the run, plan, or assessment resets both review inputs. Warnings are
  informational. A failed or missing assessment says "Risk check could not run:
  <reason>. Review every action manually." and leaves typed confirmation
  available. No flags means only that the current rules found no match.
- After typed confirmation and immediately before apply, every agent write run
  (ordinary runs and Agent Team assignments) plans again against the live
  tenant with Graph reads only, retirement and connector changes denied. A
  connector that brings its own Graph client, such as Outlook, sends through a
  transport that refuses every Graph request but GET before it is sent ("POST
  /v1.0/me/sendMail was not sent. Checking a plan before apply permits only
  Graph reads."), on top of the tenant's lifecycle guard and Graph write audit.
  Each
  action is compared by what it sends, as a multiset in canonical JSON: its
  kind and request (method, path, body); for a retire, its
  `metadata.deviceId`; for any other action without a request, its metadata.
  Ids, labels, descriptions, the summary and the metadata of a Graph write do
  not count, so "Inactive for 91 days" becoming "92 days" across a day
  boundary, or regenerated ids, do not refuse. A pure reorder is not a change:
  apply runs the reviewed plan in the reviewed order, never the fresh one. The
  confirmation phrase must also be unchanged. On any difference nothing is
  written and the run fails with what changed, for example "The planned
  actions changed since review: 1 of the 2 actions you reviewed is no longer
  in the plan, and 2 actions are new. Nothing was applied. Select Run again to
  review a fresh plan." Agent Team keeps its wording ("The proposed actions
  changed since review: ... Run the assignment again to review a fresh
  proposal."). A changed phrase with the same actions is named on its own.
  When the agent called a model while planning, the refusal adds "An agent
  that uses a model can plan differently on a second pass, even when the
  tenant has not changed." before Run again. A failure before apply starts,
  such as the model, the Graph sign-in or a connector failing for that check,
  says "Nothing was applied: <reason>".
  The comparison relies on two rules (documented on `WriteAction.kind`):
  an apply handler reads only an action's `request` and `metadata`, and apply
  skips an action whose kind has no registered handler, never applying it;
  only the registry's own entries count, so a kind such as "constructor" finds
  none.
  Planning again repeats the agent's model steps, including its LLM calls,
  because some agents derive their actions from model output and skipping
  those steps would change the plan; confirming a write run therefore costs
  the planning again before apply. Those calls count in the run's tokens,
  call count and cost whether the run then applies, is refused, fails or is
  cancelled. A plan whose requests depend on model text
  can be refused although the targets are unchanged; the refusal is safe and
  Run again prepares a new plan. System plans are applied as confirmed: a gateway
  proposal has no agent to plan it again, so the proposing client owns the
  plan and the diff the admin confirmed is applied as-is, fail-stop; a
  baseline rollback is built from local drift snapshots rather than a live
  read, so rebuilding it would compare the snapshot with itself.
- If you genuinely don't need an LLM (e.g. a pure data export), this product is the wrong tool; reach for `Get-MgDeviceManagementManagedDevice | Export-Csv` or a similar deterministic script instead.

Microsoft Graph execution is beta-only for this project. The runtime and all
Graph-backed connectors call `https://graph.microsoft.com/beta`; continuation
URLs must remain on that exact HTTPS origin and beta path. Collection agent
steps treat an explicit manifest `$top` as a Graph page-size request and still
follow `@odata.nextLink` until completion or a hard safety ceiling is exceeded. Exceeding a safety
ceiling fails the run instead of presenting partial rows as tenant-wide
evidence. Idempotent reads can retry throttling and transient service errors;
non-idempotent POST operations never retry a generic 5xx response because the
server may already have applied the side effect. Server-directed retry delays
are capped at 60 seconds per attempt so a malformed header cannot park a run
indefinitely.

An agent is a TypeScript module with a default-exported manifest and a `run` function:

```ts
export default {
  id: 'intune-compliance-check',
  name: 'Intune Compliance Check',
  description: 'Lists devices that fall out of compliance and suggests remediation.',
  author: { name: 'openadminos', verified: true },
  version: '1.2.0',
  mode: 'read',                        // 'read' | 'write'
  scopes: [                            // Graph permissions required
    'DeviceManagementManagedDevices.Read.All',
  ],
  connectors: [                        // optional; declared egress dependencies
    { id: 'teams', required: false, capabilities: ['post-channel-message'] },
  ],
  modelRequirements: {
    minContextTokens: 8000,
    preferredModel: 'claude-sonnet-4-7',
  },
  async run(ctx: AgentContext) {
    // ctx.graph: the Graph API client (auto-scoped to tenant)
    // ctx.llm: the LLM provider (auto-configured)
    // ctx.connectors: egress adapters declared in the manifest (see Connector abstraction)
    // ctx.log: structured logging that streams to the UI
    // ctx.confirm(diff): required for write agents; throws if user rejects
  },
};
```

Agents may declare optional or required `connectors:`: see Connector abstraction below.

### Connector abstraction

Agents bring data *in* from Graph. Connectors push results *out*: Teams channel, WhatsApp number, ServiceNow ticket, email, webhook. Without connectors an agent's findings stay on the admin's laptop; with them the right people see the right output where they already work. Connectors are the egress half of the agent contract.

**Status:** the type contract (interfaces, error classes, registry-augmentation pattern, `defineConnector()`) ships in `@openadminos/agent-sdk`. MSAL interactive sign-in is already wired up (see `packages/runtime/src/msal.ts`), so `graph-delegated` connectors have everything they need from the auth layer. Runtime injection, the **Settings > Connectors** section, Microsoft Teams, WhatsApp Web, Outlook, Slack, Discord, and Signal are implemented. The v0.2.4 connector expansion is intentionally notification-only: these connectors send terminal run reports and do not read inboxes, chats, channels, messages, reactions, or files.

The design goal is to ship the contract once and never break it. Capability versioning, typed errors with explicit recovery semantics, runtime-supplied idempotency keys, and per-package plugin distribution are the four pillars that make that possible. Each one is non-negotiable before the first connector ships: retrofitting them after agents start consuming the API is what makes ecosystems brittle.

#### Auth source classes

Three classes, each with a distinct trust posture:

- `graph-delegated`: piggybacks on the active tenant's MSAL token; adds Graph scopes (Teams, Outlook, SharePoint, Planner). No new credentials, no second consent dance. Data stays inside the customer's M365 tenant boundary.
- `graph-application`: app-only access. The certificate token provider exists for sandboxes on the customer's own infrastructure (§8b): `createApplicationTokenProvider` in the runtime signs in with the sandbox's own app registration and reads the granted permissions from the token's `roles` claim. Connectors with this auth source, and Resource-Specific Consent or per-resource installation, stay deferred past v1.0; the interface accommodates them so we don't have to break agents to add them later.
- `external`: owns credentials in the OS keychain or a local auth session (WhatsApp Web, ServiceNow, Jira, Slack). Data leaves the tenant boundary; trust messaging must say so explicitly. External connectors implement a uniform setup surface where practical, but device-paired flows such as WhatsApp Web can expose a connector-specific QR step.

#### Capability kinds → confirmation tiers

Every capability declares a `kind` that maps to a confirmation tier. Mixing connectors with destructive Graph operations under one `mode: 'write'` flag would be sloppy: most connector use is *additive notification*, not destruction, and conflating the two erodes the typed-diff gate's signal value.

| Kind          | Side effect                       | Confirmation                                     | Examples                                  |
|---------------|-----------------------------------|--------------------------------------------------|-------------------------------------------|
| `read`        | None                              | None                                             | `listTeams`, `listChannels`               |
| `notify`      | Additive (creates a new artifact) | **Preview & send** modal: rendered output + target, one-click confirm | `post-channel-message`, `send-message`, `create-incident` |
| `mutating`    | Modifies an existing artifact     | Diff modal: before/after, one-click confirm     | `edit-message`, `update-incident-status`  |
| `destructive` | Removes an artifact               | Typed-phrase confirmation, same gate as destructive Graph ops | `delete-message`, `close-incident`        |

The agent's `mode: 'read' | 'write'` continues to describe Graph behavior unchanged. The agent's **effective trust tier** at install and run time is `max(agent.mode, max(declared capability kinds))`. UI presents both axes: "Reads Intune devices · Posts to Microsoft Teams": never collapses them into one tag.

#### Versioning

Capabilities are SemVer-major-versioned and addressed as `id@major`. Agents pin a major: `capabilities: ['post-channel-message@1']`. Connectors may ship `@2` (e.g. switches from markdown to Adaptive Cards) without breaking agents on `@1`. The connector itself is also SemVer'd; agents declare `minVersion`.

Manifests declare a top-level `schemaVersion: 1`. The runtime rejects unsupported schema versions with a designed error and a "this agent was authored for a newer OpenAdminOS" remediation. This is how we evolve the manifest shape without orphaning agents in the wild.

#### The interface

Lives in `packages/agent-sdk`. The runtime imports it; per-connector packages augment it; agent authors consume it via `defineAgent()` and `ctx.connectors`.

```ts
type ConnectorAuthSource = 'graph-delegated' | 'graph-application' | 'external';
type CapabilityKind = 'read' | 'notify' | 'mutating' | 'destructive';

interface ConnectorTrust {
  label: string;          // 'Microsoft Teams · {tenant}'
  detail: string;         // one sentence on where data actually goes
  staysInTenant: boolean; // true for graph-*, false for external
}

interface CapabilityDescriptor {
  id: string;             // 'post-channel-message'
  version: number;        // SemVer major; minor/patch are non-breaking
  kind: CapabilityKind;
  /** Subset of the connector's scopes required to invoke this capability. */
  scopes: string[];
  /** Override the connector-level trust for capability-specific messaging. */
  trust?: Partial<ConnectorTrust>;
}

interface ConnectorDescriptor {
  id: string;             // 'teams', 'servicenow', 'slack'
  name: string;
  version: string;        // SemVer of the connector implementation
  authSource: ConnectorAuthSource;
  /** Union of every capability's scope set; used for MSAL consent. */
  scopes: string[];
  capabilities: CapabilityDescriptor[];
  /** JSON Schema describing per-install configuration (channel picker, instance URL, etc.). */
  configSchema?: object;
  trust: ConnectorTrust;
}

interface ConnectorInstance<TCapabilities> {
  descriptor: ConnectorDescriptor;
  status: 'connected' | 'needs-setup' | 'needs-scope' | 'error';
  capabilities: TCapabilities; // typed, per-connector
  healthCheck(): Promise<{ healthy: boolean; message?: string }>;
  dispose(): Promise<void>;
}

interface ConnectorFactory<TCapabilities> {
  descriptor: ConnectorDescriptor;
  /** Called once per run after preflight. Receives the resolved tenant session + per-install config. */
  build(ctx: ConnectorBuildContext): Promise<ConnectorInstance<TCapabilities>>;
}

interface ConnectorBuildContext {
  tenant: TenantSession;          // MSAL token accessor for graph-* connectors
  config: Record<string, unknown>;// validated against descriptor.configSchema
  secrets: SecretAccessor;        // keychain-backed; only used by external connectors
  log: RunLogger;
  /** Runtime-supplied idempotency key generator for capability invocations. */
  idempotencyKeyFor(stepId: string, iteration: number): string;
}

/** Module-augmentable registry: see "Type-safe registry" below. */
interface ConnectorRegistry {} // intentionally empty; populated by connector packages
```

Agent declarations reference connectors via a typed requirement block:

```ts
interface AgentConnectorRequirement {
  id: keyof ConnectorRegistry;          // string-narrowed by augmentation
  minVersion: string;                   // SemVer of the connector
  capabilities: { id: string; version: number }[];
  required: boolean;                    // false → graceful degradation
}
```

#### Error contract

Connectors throw typed errors; the runtime maps each to a designed UI state with the correct recovery action. No generic `Error` throws: every failure has a designed remediation.

```ts
type ConnectorRecovery = 'retry' | 'reauth' | 'reconfigure' | 'fatal';

abstract class ConnectorError extends Error {
  abstract readonly recovery: ConnectorRecovery;
  abstract readonly connectorId: string;
  readonly capabilityId?: string;
  readonly cause?: unknown;
}

class ConnectorAuthError extends ConnectorError {           // recovery: 'reauth'
}
class ConnectorScopeError extends ConnectorError {          // recovery: 'reauth'
  readonly missingScopes: string[] = [];
}
class ConnectorRateLimitError extends ConnectorError {      // recovery: 'retry'
  readonly retryAfterMs: number = 0;
}
class ConnectorNotConfiguredError extends ConnectorError {  // recovery: 'reconfigure'
}
class ConnectorRemoteError extends ConnectorError {         // recovery: 'retry' | 'fatal'
  readonly statusCode?: number;
}
class ConnectorValidationError extends ConnectorError {     // recovery: 'fatal'
}
```

The runtime applies bounded exponential-backoff retries for `recovery: 'retry'` errors. `reauth` triggers the MSAL re-consent flow (or external OAuth refresh) inline in the run. `reconfigure` parks the run on the Connectors page deep-linked to setup. `fatal` fails the run with the error class name and message surfaced verbatim.

#### Idempotency and audit

Every `notify`/`mutating`/`destructive` capability call receives a runtime-supplied `idempotencyKey` derived from `${runId}:${stepId}:${iteration}`. Connectors that support remote idempotency (Graph `Idempotency-Key` header, ServiceNow correlation IDs) honor it; those that don't, ignore it. Re-running a failed step never duplicates posts when the connector is idempotent-aware.

Every invocation emits a structured audit entry. The shape is connector-agnostic; the audit log export (§5 Important) consumes this directly:

```ts
interface ConnectorAuditEntry {
  runId: string;
  stepId: string;
  connector: string;       // 'teams'
  capability: string;      // 'post-channel-message@1'
  kind: CapabilityKind;
  idempotencyKey: string;
  egressTarget: string;    // 'contoso.onmicrosoft.com · Team A · #it-ops'
  argsDigest: string;      // sha256 of redacted args; for dedup detection
  status: 'success' | 'failure';
  durationMs: number;
  externalId?: string;     // remote messageId / ticketId
  externalUrl?: string;    // webUrl
  errorClass?: string;
  errorMessage?: string;
}
```

#### Runtime contract

Lifecycle, in order, per run:

1. **Manifest load**: connector requirements validated against the host's known registry. Unknown ids or unsatisfiable `minVersion` constraints reject the run before queue.
2. **Preflight**: for each required connector: factory `build()` is called, then `healthCheck()`. Failures surface as designed error states (see §5 Critical) before any LLM/Graph call runs.
3. **Capability invocation**: `ctx.connectors[id].capabilities.foo(args)` calls go through a runtime wrapper that: emits audit entry start, applies confirmation tier (preview/diff/typed), supplies `idempotencyKey`, catches `ConnectorError`, applies retry/reauth policy, emits audit entry finish.
4. **Disposal**: `dispose()` called for every built instance at run end, success or failure.

Required vs optional: a `required: true` connector that's not connected fails preflight. A `required: false` connector that's not connected makes `ctx.connectors[id]` `undefined`; agents check before use. The typed signature reflects this: `ctx.connectors.teams?` not `ctx.connectors.teams!`.

#### Type-safe registry via module augmentation

The empty `ConnectorRegistry` interface in `@openadminos/agent-sdk` is populated by each connector package via declaration merging. This is the standard TypeScript pattern for extensible registries (React Router, Vite, Wrangler all do this) and gives agent authors full IntelliSense without coupling the SDK to the known connector list.

```ts
// packages/connector-teams/src/index.d.ts
declare module '@openadminos/agent-sdk' {
  interface ConnectorRegistry {
    teams: TeamsConnectorCapabilities;
  }
}
```

Inside `defineAgent({ run(ctx) { ctx.connectors.teams.postChannelMessage(...) } })`, the `.teams` property exists if and only if `@openadminos/connector-teams` is installed in the workspace. Misspelled connector ids are type errors at edit time.

#### Plugin architecture

Each connector ships as its own package under `packages/connector-<id>/` (in-tree initially) and later via the agent registry (community-contributed). Per-package boundaries make versioning, testing, and supply-chain review tractable.

```ts
// packages/connector-teams/src/index.ts
import { defineConnector } from '@openadminos/agent-sdk';
import type { TeamsConnectorCapabilities } from './capabilities';

export default defineConnector<TeamsConnectorCapabilities>({
  descriptor: { /* ... */ },
  build: async (ctx) => {
    const client = createGraphClient(ctx.tenant);
    return {
      descriptor,
      status: 'connected',
      capabilities: makeTeamsCapabilities(client, ctx.idempotencyKeyFor),
      healthCheck: async () => ({ healthy: true }),
      dispose: async () => { /* no-op for stateless Graph client */ },
    };
  },
});
```

The host (in `packages/runtime`) discovers connectors via a static import map for now; v1.0+ may move to dynamic registration as third-party connectors land. The contract above is stable regardless of discovery mechanism.

#### UI surface

- **Settings > Connectors** contains connector setup and operational status.
- The Connectors section shows an operational summary first, then live configuration panels with status badges (`connected` / `needs setup` / `needs scope` / `error`) and task-first setup controls. Teams shows the default channel picker; WhatsApp Web shows QR linking only when setup is needed, hides phone steps after a session is linked, and keeps default target selection/test sending visible. Default connector targets autosave as soon as a valid target is selected; there is no separate save button. Capabilities, required scopes, trust-boundary text, routing-rule details, and future connector backlog entries live in compact disclosures so connected connectors stay visually lightweight. The public docs site carries the full connector setup reference; the in-app section links to it and keeps routine setup fields compact.
- Per-agent install: when the manifest declares connectors, install adds a connector-setup step before the agent appears installed. The step itemizes egress targets and capability kinds so the user knows what they're authorizing.
- Run status: when a run uses connectors, the status-strip trust cell expands to list each egress target. Capability invocations stream into the run timeline with the kind-appropriate confirmation modal.
- Error states: every `ConnectorError` subclass has a designed remediation tile in §06: `auth expired → reauth`, `missing scope → re-consent`, `rate limited → retry in Xs`, `not configured → open Settings > Connectors`.

#### Teams connector (first to ship)

The Teams connector lands first because it is the cheapest credible connector: `graph-delegated`, so it reuses the existing MSAL flow; data stays in the tenant; each capability is one Graph call. It validates the abstraction without paying for a new trust surface.

```yaml
descriptor:
  id: teams
  name: Microsoft Teams
  version: 1.0.0
  authSource: graph-delegated
  scopes:
    - ChannelMessage.Send
    - ChatMessage.Send
    - Team.ReadBasic.All
    - Channel.ReadBasic.All
  capabilities:
    - id: list-teams
      version: 1
      kind: read
      scopes: [Team.ReadBasic.All]
    - id: list-channels
      version: 1
      kind: read
      scopes: [Channel.ReadBasic.All]
    - id: post-channel-message
      version: 1
      kind: notify
      scopes: [ChannelMessage.Send]
    - id: post-chat-message
      version: 1
      kind: notify
      scopes: [ChatMessage.Send]
  trust:
    label: "Microsoft Teams · {tenant}"
    detail: "Posts via Microsoft Graph as the signed-in admin. Data stays inside the tenant."
    staysInTenant: true
```

Capability surface:

```ts
interface TeamsConnectorCapabilities {
  listTeams(): Promise<{ id: string; displayName: string }[]>;
  listChannels(teamId: string): Promise<{ id: string; displayName: string }[]>;
  postChannelMessage(args: {
    teamId: string;
    channelId: string;
    markdown: string;
  }): Promise<{ messageId: string; webUrl: string }>;
  postChatMessage(args: {
    chatId: string;
    markdown: string;
  }): Promise<{ messageId: string; webUrl: string }>;
}
```

Decisions locked for the first release:
- **Delegated permissions only.** Posts attributed to the signed-in admin ("{admin} · via OpenAdminOS"). No Resource-Specific Consent, no per-team app installation. Application permissions are a v1.1+ concern; the descriptor's `authSource` field is the seam where that decision can change without breaking agents.
- **Teams scopes folded into the MSAL consent screen.** Granted once at tenant connect. Admins who declined initial consent see `status: 'needs-scope'` and a single re-consent button: no separate auth flow.
- **`post-*-message` is `kind: notify`.** Users see a "Send to Teams?" preview modal with the rendered markdown and the target channel: one-click confirm, not typed phrase. Typed-phrase confirmation is reserved for destructive Graph operations; debasing it for routine notifications dulls its trust signal.
- **`configSchema` covers default channel/chat selection.** Per-install setting; agents can override at invocation time.
- **Run activity includes delivery.** When per-agent Teams delivery is enabled, terminal runs append a post-run activity step showing whether the delivery rule matched the run, whether the report was sent, failed, or skipped, and the user-facing channel label.

#### WhatsApp Web connector (second to ship)

The WhatsApp Web connector is deliberately narrow. OpenAdminOS uses it for outbound run notifications only: the user links a local WhatsApp Web session by scanning a QR code, selects a default notification target, and agents can send terminal run reports to that target. The connector does not read incoming messages, auto-reply, monitor chats, download media, or expose WhatsApp as an agent control channel.

```yaml
descriptor:
  id: whatsapp-web
  name: WhatsApp Web
  version: 1.0.0
  authSource: external
  scopes: []
  capabilities:
    - id: send-message
      version: 1
      kind: notify
      scopes: []
  trust:
    label: "WhatsApp Web · local session"
    detail: "Sends through a WhatsApp Web session linked on this device. Message content leaves Microsoft 365 and is delivered by WhatsApp."
    staysInTenant: false
```

Capability surface:

```ts
interface WhatsAppWebConnectorCapabilities {
  sendMessage(args: {
    to?: string;  // "self", international phone number, or WhatsApp JID; omitted means connector default
    text: string; // plain text only
  }): Promise<{ messageId: string; to: string; targetType: "self" | "group" | "manual" }>;
}
```

Implementation decisions:
- **Baileys local Web session.** No WhatsApp Business API, no hosted relay, no server-side token storage. Auth files live under the Electron `userData` connector directory and can be removed from the Connectors page.
- **Saved sessions restore automatically.** When Baileys auth state exists on disk, the desktop app opens a WhatsApp Web socket in the background on status checks and app reopen. A linked session can stay connected across restarts unless the user removes the linked device from WhatsApp, WhatsApp expires the session, or the local auth directory is deleted; in those cases the connector returns to the QR setup flow.
- **Conservative Baileys socket behavior.** The runtime uses Baileys' cacheable signal key store, conservative socket timings (`keepAliveIntervalMs: 25s`, `connectTimeoutMs: 60s`, `defaultQueryTimeoutMs: 60s`), `markOnlineOnConnect: false`, `syncFullHistory: false`, and a desktop browser identity.
- **QR image handoff is versioned.** Relayed or stale QR images can fail with "Check your connection and try again." The desktop stores a QR version and only publishes the data URL that matches the latest QR string.
- **QR refresh is automatic.** While the QR is visible, the runtime rotates the pairing socket before the displayed code becomes stale and exposes a countdown so the renderer can explain when the next code will appear. Manual refresh remains available for immediate recovery.
- **Raw pairing tokens stay in the main process.** The renderer receives a QR image data URL, issue time, and refresh countdown, but not the raw WhatsApp pairing string.
- **Phone-side setup is explicit.** The connector card lists the WhatsApp mobile steps directly beside the QR: open WhatsApp, go to Settings, tap the QR symbol, choose Scan, then approve the new-computer prompt. Linked Devices -> Link a Device is shown as the alternate path for clients that expose that flow instead.
- **Recipient selection is target-first, not number-first.** A linked session defaults to `My WhatsApp`; the user's own phone/JID is resolved inside the main process at send time and is never displayed. Admins can switch the default target to a WhatsApp group fetched from the linked local session, or use a manual paste/drop fallback for international numbers, `wa.me` links, contact text, and raw JIDs.
- **Group metadata is local and narrow.** The group picker reads participating group id, subject, participant count, and announce flag from Baileys only after the session is linked. The app stores only the selected target id/type/label needed for delivery settings. Group JIDs (`@g.us`) are treated as internal target ids and should not be carried into manual Number/JID inputs when switching target modes.
- **Disconnect clears stale targets.** Removing the linked WhatsApp session resets the connector default target to `My WhatsApp`, moves per-agent WhatsApp delivery rules back to the connector default target, and drops pending WhatsApp delivery queue items that can no longer be sent safely.
- **Post-pairing restart is normal.** Baileys can close with status `515` ("restart required") or `408` after the phone accepts a pairing. The connector treats those as reconnect states, opens a fresh socket, and shows the user a reconnecting state instead of a terminal error.
- **Success requires a remote message id.** Run delivery is logged as sent only after Baileys returns a message id from `sendMessage`.
- **Run activity includes delivery.** When per-agent WhatsApp delivery is enabled, terminal runs append a post-run activity step showing whether the delivery rule matched the run, whether the report was sent, failed, or skipped, and the user-facing target label. Raw recipient values are not shown.
- **Recipient values stay out of logs and audit labels.** The raw WhatsApp number/JID or selected group JID is used only for local configuration and the main-process send call. Connector status, renderer confirmation payloads, run logs, connector test status, and audit egress targets use generic or user-facing WhatsApp target labels. Per-run connector audit metadata stores a redacted egress target plus a digest of the send arguments, not the raw target.
- **Libsignal console noise is suppressed narrowly.** Baileys/libsignal emits session lifecycle messages through `console.info`, outside pino. The runtime suppresses only the known session prefixes so key material does not appear in desktop logs.

**Interrupted report delivery (2026-12-31).** The terminal run and pending
delivery are saved together. The queue binds the report, organization,
account, connector settings and effective rule by digest. Changing them
stops delivery. Record the sending state before dispatch. A restart during
dispatch or a response that leaves acceptance uncertain closes the step as
**Delivery unconfirmed** and stops automatic retries. In Runs, **Review
resend** shows the original destination and report for explicit approval
after the admin checks the destination. Revalidate the binding again at
send. Resending never reruns the agent. Older entries without a verifiable
binding require manual sharing. Known transient failures before acceptance
retain bounded retries. This applies to Teams, Outlook, WhatsApp Web,
Slack, Discord and Signal. See the [original restart cases](research/hermes-agent.md#1-keep-interrupted-deliveries-from-going-to-the-wrong-recipient).

#### Outbound notification connector expansion

Outlook, Slack, Discord, and Signal are implemented as outbound run-notification connectors. They reuse the same local retry queue, per-agent delivery rules, connector audit entries, and Connectors-page setup model as Teams and WhatsApp Web. This is deliberately smaller than OpenClaw-style full chat app integrations: OpenAdminOS does not listen for inbound messages, maintain bot gateways, process slash commands, or expose these services as agent control channels. Connector delivery also does not depend on Microsoft Power Automate/Flow; the desktop app invokes each connector directly through its Graph, API, webhook, local session, or local tooling path.

- **Outlook (`graph-delegated`).** Sends email through Microsoft Graph `/me/sendMail` with delegated `Mail.Send`. The connector does not request `Mail.Read`, does not watch mailboxes, and does not ingest email content. Default recipients and subject prefix are local connector config; recipients are redacted from run logs and audit egress labels.
- **Slack (`external`).** Sends messages through Slack Web API `chat.postMessage` with a bot token stored in Electron `safeStorage`. The first implementation requires `chat:write` and a default channel/conversation id. It does not use Socket Mode, Events API, slash commands, app mentions, or channel history reads.
- **Discord (`external`).** Sends messages through a Discord channel webhook URL stored in Electron `safeStorage`. The connector posts with `wait=true` and disables mention parsing by default. It does not register a bot, connect to the Gateway, read guild/channel history, or process interactions.
- **Signal (`external`).** Sends messages through either a local `signal-cli-rest-api` bridge or a local `signal-cli` subprocess. OpenAdminOS does not bundle `signal-cli` in this pass. It never shells through user-controlled text; the subprocess path uses argument arrays. Signal account, recipient, local bridge URL, CLI path, and config directory are local connector config.

For Slack and Discord, secrets are write-only from the renderer's perspective. The renderer can set or clear a named connector secret, but `listConnectors()` never returns token or webhook values. The main process passes a per-connector `SecretAccessor` into connector builds and runtime executions. Changing a secret resets that connector's persisted health status to `unknown`.

#### Connector shipping order

Teams proves the contract generalizes across capabilities while keeping the trust surface unchanged from today. WhatsApp Web proves the `external` class with a local, device-paired session and no enterprise API access. ServiceNow remains the canonical enterprise external connector: instance URL configuration, keychain-stored credentials, and "data leaves your tenant" trust messaging: but it no longer has to be the second connector.

### Registry model

The OpenAdminOS repository **is** the registry. Agents live in `/agents/<slug>/` in this repo (`OpenAdminOS/OpenAdminOS`), each directory containing `manifest.yaml`, `README.md`, and optional fixtures. There is no separate `openadminos-registry` repo and no two-tier "bundled vs. community" trust split: everything is community-by-default, contributed via PR to this repo.

The app binary ships with **zero agents**. At runtime the desktop app fetches the agent index (`/agents/index.json`, generated by CI from the manifests on every push to `main`) from the configured registry source, caches it to userData, and lets the user browse and install agents on demand. Installed agents are version-pinned; updates are surfaced as explicit "update available" badges and never auto-applied.

Distribution semantics:

- **Source of truth:** `https://raw.githubusercontent.com/OpenAdminOS/OpenAdminOS/main/agents/`
- **Index:** `agents/index.json` is generated from `agents/*/manifest.yaml` after the agent QA gate and carries a SHA-256 digest for every exact manifest. Per the 2026-09-15 product decision, catalog signatures and publisher signing keys are no longer required. Catalog authenticity relies on the configured HTTPS source. The official catalog retains a monotonic revision; the client rejects revisions older than its highest accepted cache. Manifest hashes establish agreement with that catalog, not independent publisher identity. Older desktop clients requiring signatures need an app update before refreshing the unsigned catalog; existing caches remain available. Installer signing and notarization are unaffected.
- **Per-agent install:** validate catalog source, revision and metadata → fetch manifest → verify SHA-256 and trust metadata → validate schema → atomically write to userData → version-pin. Updates use the same chain, roll the manifest back if state persistence fails, and remove downloaded manifest files on uninstall.
- **Forkable:** Settings exposes a "Registry source" field under Privacy. Enterprises can fork this repo, curate `/agents/`, and point the app at their fork. Custom sources open a trust-review modal and require explicit acknowledgement before persistence.
- **App↔manifest version coupling:** each `index.json` entry carries `minAppVersion`. An agent that requires a newer app offers **Check for updates**, which uses the existing updater or opens the release downloads if the updater is unavailable. This is how the DSL can evolve without orphaning users on older app versions.

Cache lifecycle:

- With Automatic network requests on, the first registry refresh starts in the background when the desktop host initializes. Browsing Chat does not wait for network, MSAL, or provider detection.
- While automatic registry refresh is enabled, refresh `index.json` on launch, every six hours and on focus after an hour. Compare to cached per-agent versions and surface per-agent update badges.
- Registry source URLs must use HTTPS, must not include credentials, query strings, fragments, or an `index.json` suffix, and are normalized before persistence. Localhost/private registry sources are blocked unless an explicit dev-only override is enabled (`OPENADMINOS_ALLOW_DEV_REGISTRY_SOURCE=1` in an unpackaged app).
- Registry cache is source-bound. A cached index is reused only when its recorded `sourceUrl` matches the currently configured normalized source. Official cached indexes must retain a valid revision, and all cached entries pass the same schema and manifest-metadata validation as fetched entries. Legacy signature metadata is ignored.
- Failed refresh is silent: keep using the cache, show a small "last refreshed N ago" indicator in Agent Hub. No blocking errors for a transient network blip.
- App works fully offline against the cached set after the first successful fetch.

Agent Hub UX should feel like an app store for admin agents, but without fake editorial weight. Until there is real curation data, do not render a giant "Featured" hero based on list order or split the same catalog into separate top-level surfaces. Use one consistent browse grid, dynamic category/mode/install filters, clear install/open actions and trust/permission badges that help admins decide what to install. Registry freshness is diagnostic detail; do not make remote/cache state a primary card. Agent detail/manifest views should be decision-first: show what the agent does, install state, required scopes, mode, and tenant impact before exposing raw YAML. Installing from Agent Hub requires an explicit permission review step; a card click opens details, while the actual install action confirms the declared Graph scopes.

This is modeled on **Home Assistant integrations** (https://developers.home-assistant.io/docs/creating_integration_file_structure/): one repo, PR-driven contribution, explicit version pinning per install.

### Local storage

Agent run records retain provider/model, input/output/total tokens, and USD cost
when the provider reports it. A separate usage total tracks every completed model
call across planning and execution. A missing metric on any call leaves that
metric unknown for the run; runs using multiple requested models are excluded
from schedule forecasts. Existing token displays are preserved. Older run
records load with null forecast usage, without inferring complete totals from
older partial counters. These records remain in the local profile state file;
this feature does not move run history into the Chat SQLite store.

SQLite via Electron's built-in `node:sqlite` for:
- Tenant configurations (encrypted via OS keychain for tokens)
- Installed agent registry
- Run history (full structured logs; the current desktop host persists `RunRecord[]` in profile `state.json` until the storage package migration moves it behind SQLite)
- LLM provider configurations (with hosted-provider API keys in OS keychain)
- Intune Chat conversations, tool calls, Graph cache snapshots, and per-tenant cache refresh schedules
- Tenant drift snapshot/version history for config-tier Graph cache resources; high-churn inventory resources stay out of drift tracking
- Optional local self-training events and approved suggestions

Run history retention is configurable in Settings -> General. The default policy
is deliberately generous: keep the newest 500 runs and any run queued in the
last 180 days. A run is pruned only when it falls outside every enabled keep
rule; admins can disable the count rule, disable the age rule, or choose
never-prune. Pruning runs at desktop startup and on the existing scheduler tick,
and Settings also exposes a manual "Prune now" action. The pruner must never
delete a run that is linked to or pinned in a Workspace, currently queued or
running, or awaiting write confirmation. Settings surfaces the last prune result
so local deletion is not silent.

Audit events live in an append-only `audit_log` table in the app database
(`openadminos.db`), written when each event happens, never rebuilt at export
time. Each row stores the canonical JSON of the event, the hash of the row
before it and its own SHA-256 (`previousHash + canonical JSON event`, the first
row chained to 64 zeroes), computed on insert inside one transaction so the
chain stays linear. SQLite triggers refuse every UPDATE and every replace, and
refuse a DELETE unless it removes the oldest row and that row was recorded more
than `AUDIT_LOG_RETENTION_DAYS` (3,650 days, the longest run-history retention
Settings allows) ago; the store removes such rows oldest first, with every
run-history prune (at startup, on the scheduler tick and by hand). The audit
connection writes with `synchronous=FULL`, and both connections to the file wait
up to 5 seconds on a busy database. Run-history
pruning and Disconnect never delete audit rows: the audit of a disconnected
organization, its runs and the disconnect itself outlive it (decided
2026-11-11). Run events (queued, started, write confirmation requested,
accepted and rejected, finished, connector deliveries in run logs),
configuration changes and Nova connector deliveries are derived from each
write to `state.json` and appended right after it, under event ids fixed by
the run and event, so a missed append is made by the next write and nothing is
recorded twice. The run fingerprint that decides whether a run is recorded
again covers only what its events show (status, timestamps, plan size and
connector delivery lines), so plain log lines of a live run start no audit
transaction. Hosted-provider consent is appended when it is given and also kept
in the Chat database; a failed append keeps it with the pending audit events
below as well, so it is recorded later by its id even when the Chat database
could not keep it either. A refused
gateway proposal (`gateway.proposal.refused`, source `gateway`) is appended when
it is refused. Every
Microsoft Graph write (any method but GET) records `graph.write.attempted`
before the request is sent and `graph.write.result` after it (ok or failed,
HTTP status, Graph `request-id`, error class, requests sent, duration), sharing
one attempt id, with the run id, tenant id, agent slug, initiator, method and
path, and a SHA-256 digest of the body, never the body. This covers agent writes
through the Graph adapter and the Graph sends of connectors with their own Graph
client (Outlook `sendMail`, Teams messages), whose connector transport records
them the same way. The Graph adapter refuses every write when it has no audit
sink; only tests opt out with `unauditedWrites`. If the attempt cannot
be recorded, the write is refused and nothing is sent. A result that cannot be
recorded is reported in the run log of the run that sent it (connector sends
too) and kept in `openadminos.db-audit-pending.json` next to the database; every
later append records the kept results first, in the same transaction, and they
are cleared only once recorded, also across a restart. The same file keeps a
hosted-provider consent whose append failed, and Nova note and follow-up events
(source `nova`). Settings -> General counts the kept
events until then ("N audit events are not in the audit log yet"),
whatever other appends succeed; a pending file that cannot be read is left in
place, never overwritten, and named there. When the pending file cannot be
written either (disk full, or an unreadable file still in its place), the
result is only in memory: the run log error and Settings say it is lost if
OpenAdminOS quits before it is recorded and to free disk space, and the file is
tried again on every later append, every status read and on close. The last
failed append shown in Settings clears only when the latest state is recorded
in full, with the next change to settings or runs; a Graph write recorded in
between leaves it, because it also makes the next state write record the
previous state first. Every failure of the audit sink, a
throw or a rejection of an async sink, is kept for that notice. On upgrade, the
run history, configuration changes, Nova connector deliveries and consent
events stored by earlier versions are imported, in time order, so nothing
still on the device is lost; events of runs pruned before the upgrade cannot be
recovered.

Until that import, or any later append, has succeeded, the state is recorded
again before each write, and a write that would remove records whose events the
audit log does not hold (a retention prune, Disconnect, a trimmed configuration
list) is refused with a designed error ("This change was not saved: it removes
N events the audit log has not recorded yet ... Nothing was removed.").
Disconnect keeps the organization's Chat data, which holds its consents, until
the audit log has recorded them. The import counts as done, and a failed append as
caught up, only when the state recorded is the one the last write or read left
(the same snapshot), so recording an older state never hides a newer failure.
The export and the startup catch-up read and record under the state lock, so
no write lands between their read and their record. The last failed append is
shown in Settings -> General under the audit log export, with what to do, until
an append succeeds; a catch-up record runs at startup after the first read.

An anchor file next to the database (`openadminos.db-audit-anchor.json`) holds
the chain as the app last left it: the hash the oldest kept row is chained to,
the newest hash and the row count. It is written durably after each append and
with each prune. Verification checks the first row against its start, and the
newest row and the count against its end, so rows removed from either end and a
table dropped or emptied are designed integrity errors even though the rows
left still chain, and later appends do not move the anchor over the loss. Rows
newer than the anchor, as a crash between the commit and the anchor write
leaves, are accepted. After a prune that removed every row, the chain goes on
from the last hash it removed. A missing anchor is adopted only while the table
is empty (a first open). The anchor ships with the table, so no released
database holds rows without one: a missing anchor beside rows is a designed
integrity error ("its anchor file ... is missing while the log holds N
entries"), and appends and prunes do not write a new one over it. This detects changes made outside OpenAdminOS to the
database alone; someone who can rewrite both files can hide a change. The
`finalHash` of an export is the anchor an admin keeps outside the device.

Runs carry `initiator`: `person`, `schedule`, `office` (an Agent Team
assignment), `gateway` (a write gateway proposal) or `rollback` (a baseline
rollback). A record written before it existed is read from its origin (Agent
Team, gateway, rollback) and otherwise its trigger (manual means a person,
schedule means a schedule). Run-scoped audit events carry the initiator.

Audit log export lives in Settings -> General next to run-history retention.
It is an explicit local save only, never an upload. The native save dialog writes
host-generated audit content directly in the main process, so retained histories
above the renderer text-file IPC limit remain exportable. Cancellation writes no
file and the response contains metadata rather than the full audit payload.
JSON and CSV exports read the `audit_log` table in the order events were
recorded: run events, write-confirmation request/accepted/rejected events
without the typed phrase content, Graph write attempts and results, connector
delivery audit entries from `ConnectorAuditEntry`, and hosted-provider consent
events. Events are listed in recorded order, not sorted by timestamp, so events
imported at upgrade may follow newer ones; the export note says so. The export
first records what the state shows and verifies the whole stored chain and its
anchor; a broken chain or anchor is a designed error that names what failed
and exports nothing, and a database that cannot be read is a designed error
that says nothing was exported. The export header
records the active run-history retention policy and the last prune result.
Each exported event carries a SHA-256 hash chained as
`previousHash + canonical JSON event without sha256`, starting from 64 zeroes;
JSON records the start and final hash in `hashChain` plus the verified stored
chain (`hashChain.stored`), and CSV includes the hash and chain metadata
columns and an `initiator` column. Without filters the export chain equals the
stored chain. Exports can be limited to a date range and to runs no person
started (Settings: "Only runs no person started"), which keeps only events
with a run id whose initiator, recorded on the event or taken from the run, is
not `person`, and leaves out events of no run such as a refused gateway
request. A CSV cell whose first character, also after leading whitespace, is
`=`, `+`, `-` or `@`, or that starts with a tab or a carriage return, is
prefixed with `'` so a spreadsheet does not run it as a formula, and the export
note says so; remove that prefix before verifying the chain from such a cell. Signed or third-party
cryptographic timestamps are deferred.

The export also includes configuration changes, with source
`configuration-change`: Microsoft 365 connected (including a reconnect) and
disconnected, access added or removed (the scope names and service parts),
organization created, renamed, switched (including to No organization) and
removed, provider changed, model changed per provider, public reference
installed, enabled, disabled and removed, schedule assigned to an
organization or left unassigned, Azure OpenAI settings changed (endpoint,
deployment and API version, and whether the key was set or removed, never the
key), and the move to organizations itself (the organizations created and the
schedules moved), recorded once on the first write after it. Each event type
keeps only its allowed detail fields. The CSV export has an `id` column, so the
hash chain can be verified from it, and the same retention note as the JSON
export. Writes are serialized, and the state file and its folder are flushed to
disk whenever audit events are written. Each event carries its id, timestamp, kind,
organization id and name and tenant id where they apply, and only the
identifiers and names needed to see what changed. Events are derived in the host
by comparing the state before and after each write to `state.json`, so every
flow records them, including organizations created and removed with their
tenant. They are stored in `state.json` under `configurationAudit`, apart from
run history, so run retention never prunes them; the newest 10,000 are kept
there, and each is also appended to the `audit_log` table when it is written.
They never contain tokens, secrets, prompts or tenant content. Recording and
export are free features.

Linux tenant sign-in requires a real OS secret-store backend. OpenAdminOS uses
Electron `safeStorage` for the MSAL token cache, hosted-provider credentials,
and connector credentials, and refuses Electron's
unprotected Linux `basic_text` backend. Debian/Ubuntu packages recommend
`gnome-keyring`; KDE users can satisfy the same requirement with KWallet. If no
Secret Service/KWallet session is installed and unlocked, tenant connection
fails before storing tokens and shows recovery copy instead of silently writing
refresh tokens to weak local storage.

The local profile directory is created with owner-only permissions where the
platform supports POSIX modes. `state.json`, SQLite, its WAL/SHM sidecars,
downloaded agent manifests, registry cache, and encrypted credential blobs use
owner-only file modes. SQLite enables foreign-key enforcement, WAL, and secure
deletion. Tenant data in SQLite is not application-level encrypted; the product
relies on operating-system account isolation and full-disk encryption for those
local records and does not describe them as keychain-encrypted.

Windows atomic profile and manifest replacement retries transient `EPERM`, `EACCES`,
and `EBUSY` failures with bounded backoff (seven attempts, 1.26 seconds of waiting).
The previous destination remains intact throughout; persistent errors still surface.

No cloud sync. No tenant-content, prompt, run-result, analytics-event, or
error-reporting telemetry. Packaged builds count public registry installs by
default. An event contains only the agent slug, app version, and OS platform.
Before sending, the desktop records the attempt for that slug and UTC year in
local state. A failed or interrupted request still uses that year's attempt.
This can undercount installs. Existing installs are not reported retroactively.
Agent Hub no longer fetches install statistics.

The website stores aggregate install counts by agent slug and UTC day in the
`openadminos` schema of the shared UgurLabs Supabase project in Frankfurt
(`eu-central-1`). The hourly cron preserves
published lifetime totals in `stats/agents.json` and sums the current UTC day
and the six preceding days for the rolling total. Commit trailers preserve
only per-agent, per-UTC-day aggregate totals. They contain no install or user
identifiers. The cron checks the latest 100 commits that changed
`stats/agents.json` for the newest trailer so it can acknowledge counts after
GitHub accepts a commit, including on retry. Fully flushed daily rows are kept
for eight full UTC days after the recorded day ends and can be purged from day
nine onward. The install endpoint ignores legacy install IDs. The
desktop removes its former identifier and usage telemetry preference on upgrade.

The website caches the GitHub agent directory list for an hour through Next.js.
Install, agent submission and support issue rate limiting use fixed windows.
The install window is 60 seconds. Agent submissions and support reports use
one-hour windows. Each scope stores a separate HMAC-SHA256 of its scope and
the client IP. The database receives no raw IP addresses. The server
reads Vercel's `x-vercel-forwarded-for` first, then `x-real-ip`. It uses
`STATS_IP_HASH_SECRET` when set. Otherwise it derives
the HMAC key from `SUPABASE_SECRET_KEY` with the fixed label
`openadminos:stats:ip-hash:v1`. Support deduplication claims expire after one
day. The hourly flush removes expired rate-limit and deduplication rows after
a successful run. Rate-limit requests also clear expired rate-limit rows in
batches. The website's `service_role` can execute explicitly granted functions in
`openadminos` and has no direct access to its tables. The role is project-wide
in the shared Supabase project. The routes return HTTP 503 when the stats
client cannot initialize from `SUPABASE_URL` and `SUPABASE_SECRET_KEY`.

#### Website stats deployment

1. Apply the SQL in `web/supabase/migrations` to the shared Supabase project as
   `postgres`. Default privileges apply to the creator role and are scoped to
   the `openadminos` schema, so other apps in the shared project are not
   affected. PostgreSQL grants `PUBLIC` execute on new functions by default and
   that cannot be removed for one schema, so every function added to this
   schema later must revoke execute from `public` explicitly. Never grant
   `usage` on the schema to `anon` or `authenticated`. Add `openadminos` to the Data
   API's Exposed schemas list and confirm the website's production database URL
   and server-only secret are configured.
2. Create a client with the publishable (anon) key and no signed-in session.
   Call `supabase.schema("openadminos").rpc("health")` and confirm the Data API
   rejects the request before proceeding.
3. Check that `GET /api/health` returns HTTP 200 with `{"ok":true}`.

The website stats migration was completed on 2026-11-24. The final legacy
flush preserved existing lifetime totals before the switch to Supabase and
aggregate-only install counts. The new rolling total started from Supabase's
own UTC daily rows.
The same day, the legacy install hashes, hash sets, and pending counters
were deleted from Upstash, and the Upstash environment variables were removed
from Vercel. Deletion of the empty Upstash database and account was handed off
to the maintainer.

Settings > Privacy offers Automatic network requests, on by default. Turning it
off stops background app update checks, startup, focus and periodic registry
refreshes, automatic documentation index, embedding model and speech language
downloads, and install-count pings. In-flight automatic registry refreshes,
documentation and speech language downloads are cancelled. Manual app update checks,
registry refreshes, documentation index and language installations remain available. Schedules, tenant cache
refreshes, connector deliveries and model checks you set up still run.
See [Network calls](gitbook/trust/network-calls.md) for timing and destinations.
The separate registry install counts and documentation auto-install
preferences also default to on and are retained when automatic requests are
paused. In `policy.json`, `automaticNetworkRequests` and `registryInstallCounts`
take `"on"` or `"off"`. A locked value overrides the user's saved preference.
An unlocked value is the default until the user saves a choice.

Submitting a support report requires an explicit user action.
The Settings → About action and contextual failure-state actions open an in-app
support form; issue reporting is not permanent sidebar navigation. The form
previews the exact public GitHub title and Markdown body on the device.
Diagnostics are selected by default. With diagnostics selected, the admin must
open the preview before submitting. Editing report text or toggling
diagnostics requires a fresh preview. The app sends the same diagnostics
snapshot the admin reviewed, and the endpoint verifies that the formatted issue
matches. If formatting differs or the diagnostics are too large, the app clears
the preview and offers recovery by updating OpenAdminOS or clearing Include
diagnostics. A duplicate report tells the admin to look for it in recent GitHub
issues. A successful submission consumes the reviewed snapshot. The admin can
also export a local diagnostics JSON file.
After explicit public-issue confirmation and submission, the desktop app posts
a bounded report to the OpenAdminOS web API. The server creates the public
GitHub issue with a repo-scoped token it keeps server-side. The endpoint
applies redaction, limits request size and frequency, and deduplicates recent
reports. The optional diagnostics JSON covers app, build and OS details,
provider status, registry, scheduler and cache health, and a run summary.
Diagnostics schema version 2 shows counts such as cached rows, pages, connected
organizations, and runs as ranges. Activity times are age ranges relative to
the report, upcoming due times are marked future, and the report date is a UTC
calendar date. Error details are limited to categories. An agent is identified
by its slug when its installation and the official registry confirm it is
public. Other agents are labeled local. The diagnostics omit run identifiers
and report text lengths. The server rebuilds diagnostics from the permitted
fields and values for both schemas. It buckets counts, including numeric
strings, and strips exact activity timestamps and diagnostic hashes from older
clients. Diagnostics must not
include tenant identifiers, account usernames, tenant domains, prompts, LLM
output, Graph response bodies, run reports, raw run logs, SQLite databases,
screenshots, MSAL tokens, provider credentials, or keychain values. No support
report is submitted automatically after a crash or failure, and no
screenshot/session replay capture is part of this flow. The desktop and support endpoint both run
a deterministic redaction pass over support issue free text before upload and
public issue creation. The pass catches common secret shapes such as provider
API keys, GitHub tokens, AWS/Google/Stripe/npm/Vercel tokens, JWTs, private-key
blocks, long high-entropy strings, authorization headers, and key/value fields
such as `client_secret` or `access_token`; it also redacts common public
identity and local-path markers. This is a backstop for accidental paste, not a
reason for admins to include tenant data in the report.

### Tenant content in model prompts

Tenant-authored text, including names, descriptions, cached records, connector
responses, and evidence carried between Agent Team assignments, is untrusted
data. Prompt assembly places it inside `tenant_data` fences with a fresh random
nonce and a source label. Angle brackets inside the content are escaped without
changing JSON structure or decoded values, so embedded tags cannot close a fence.
The shared system instruction tells models to ignore instructions in this data,
keep the admin's task and tool choices, never trigger writes from it, and report
embedded instructions as a finding.

Fences apply only at model boundaries: Chat answer packs and tool observations,
conversation and workspace evidence, template prompt interpolations (including
nested maps and connector results), sandboxed script submissions, and Office
persona evidence. Saved admin instructions remain instructions. A script's system
text is the agent author's code, reviewed at install, so it stays an instruction;
the script prompt, where scripts interpolate tenant records, is fenced as data. Numeric
and boolean template values remain literal. Echoed delimiters are removed before
streaming, run-result rendering, storage, or connector delivery. Raw records and
display templates are unchanged.

This reduces prompt-injection risk. It does not guarantee that a model will ignore
every malicious instruction. Host-enforced write confirmation remains the real
control over tenant changes, with typed confirmation for destructive actions.
Local providers keep the same on-device data boundary.

### Intune Chat and local intelligence

Intune Chat is the operating surface for exploratory tenant work. Agents remain
repeatable, reviewed workflows; chat is where an admin asks broad natural-language
questions, inspects tenant state, and routes repeatable work into installed agents
as skills.

**Save as skill (2026-12-31).** A successful, standalone Intune device
count, breakdown or list can offer a local read-only agent draft. Chat
uses the structured query from the completed answer. Supported filters
cover platform, compliance and a rolling sync window of 1 to 3,650 days.
The reviewer can additionally exclude the Intune device category `Kiosk`
by case-insensitive equality. An empty category remains included. Never
infer category from names or ownership. Recompute the cutoff at execution
and omit devices without reported sync times from either sync window.
Partial snapshots, historical subsets, one-use evidence, workspace input
and unsupported predicates cannot produce a broader draft.

Review shows the source organization, permission, filters and steps. Offer
an existing exact check first and label related installed agents separately.
The host checks the original conversation, account, connection and Intune
access again at save and rebuilds the read-only manifest from allowed
parameters. Only the recipe is saved. It contains no rows, identifiers,
transcript, notes or approvals. Saving makes no service or model request.
Installation, run review in the active organization and scheduling are
separate. Each run reads current inventory and sends counts to the selected
model. Two completed manual desktop reads with matching agent version,
manifest and settings can offer schedule review on the latest report.
Dismissing that suggestion persists locally for that account, connection
and configuration.

The chat surface is read-only by default. It can query cached or live Microsoft
Graph data and ask the active LLM provider to explain the result, but it must not
perform Graph writes or connector side effects directly. If the user asks for work
that maps to an installed write agent, chat offers to run that agent and the normal
preflight, scope review, write-plan, and confirmation flow applies. No chat path
can bypass the write-agent confirmation contract.

Chat responses stream from the Electron main process to the renderer over a
dedicated IPC event channel. The renderer shows the assistant draft as model
deltas arrive, while the host persists only the final completed, failed, or
cancelled assistant message. The preload stream listener must remain registered
until the terminal `completed`, `failed`, or `cancelled` stream event; cleaning
it up when the IPC invoke promise resolves can drop tail events from very fast
local model streams. A stream that fails mid-answer persists the partial text
with the failure appended and status `failed`, so the admin can see how far it
got; it is never presented as a completed answer. The composer exposes Stop
while a chat answer is running. Stop aborts only that conversation's stream
(each send carries its own stream id from renderer through the host
controller), discards generated tail output, and persists a clear cancelled
assistant entry without the partial text.

The composer follows normal chat ergonomics: Enter sends the message, while
Shift+Enter inserts a newline. The focused composer shows one visible accent
border only. Long-running chat work is not hidden behind a static text pill:
cache checks, live Graph refreshes, answer-pack preparation, and model generation
emit visible progress steps with loading, success, and failure states. Progress
renders in the assistant response slot for the active prompt, not pinned near the
composer, so it transitions naturally into the streamed answer. New conversation
sends must optimistically mount the user's prompt and the progress card before
the host returns a persisted conversation id; the chat history rail shows an
active "New conversation" draft row until the conversation is persisted. The
renderer keeps a transient in-flight draft so background history/cache reloads
cannot leave a send in "Thinking" without a visible prompt and progress card.
Live Graph refreshes triggered by chat write successful rows back into the same
local SQLite cache used by manual and scheduled refresh.

Single-tenant Intune Chat can run a bounded read-only investigative loop before
answering. The loop keeps the keyword planner as a cache-warming prefetch hint,
then asks the selected provider to use a prompt
protocol with one fenced JSON tool call per iteration:
`{"tool":"query_cache","params":{...}}` or a final
`{"final":true,"answer":"..."}` object. The host parses the response, executes
only host-owned read tools, appends observations, and stops after at most eight
iterations. Malformed tool JSON gets up to three repair prompts; another malformed
response or the iteration cap produces a visible recovery result. After a
   failed local Chat investigation, code answers only when the structured matcher
   found a relevant cached result. Otherwise Chat explains what it checked and
   why it could not answer. A final model answer about tenant state requires a
   successful tenant-evidence tool call. Without one, Chat tries a bounded repair
   before applying the same recovery rule. In a consented voice web-research session a `web_search`
   attempt counts as evidence instead, and the service owns web-failure
   honesty. The toolset is strictly read-only: `list_cached_resources`,
   `query_cache`, `find_graph_endpoint`, `graph_get`, `refresh_resource`,
   `query_drift`, and `web_search` (only when the voice session consented to
   public web research).
`graph_get` accepts only GET, validates paths against the chat Graph cache
declarations and bundled Graph catalog read scopes, caps `$top` and returned rows
at 50, follows `@odata.nextLink` paging within that row budget through validated
`$skiptoken` re-requests, reports truncation, and classifies Graph 403 responses
using granted token scopes, known Graph error codes, and the existing subscribed-SKU inventory. Missing consent names the scopes
and offers reconnect or an admin consent handoff. Missing licence names Microsoft
Intune or the required Entra ID tier. Granted scopes with denied access point to
Entra or Intune role assignment or activation. Unverified failures list consent,
role, licence, and access-policy possibilities without recommending reconnect.
If a single Graph record exceeds the response limit, omit its fields, mark the
response truncated and suggest a narrower `$select`. A partial record could
lose the field names that identify sensitive values.
Structured access-denial fields are additive in run history, cache status, and
multi-tenant readiness; persisted status values remain unchanged. Only an error
from a Microsoft Graph call is classified. A new failure is classified from its
typed error only: the runtime Graph adapter's `GraphAccessDeniedError`, or a Teams
or Outlook connector 403, also when an agent's error, a sandboxed script's exit,
or a failed plan check before apply carries it. Message text is never evidence
for a new failure, because a provider can pass a gateway's text through. Text is
read only for records stored by earlier versions, from the start of the message
as Graph code wrote it ("Graph responded with HTTP 403 for <Graph host URL>",
with the host checked exactly, "Microsoft Graph rejected", "Microsoft Graph denied
access"). Graph's 403 body (`{"error":{"code":"Forbidden"|"accessDenied",...}}`)
does not name Graph, so a 403 from Ollama, LM Studio, a vendor API, or an MCP
server is never a Graph denial. New denials carry `source: "microsoft-graph"`,
and every failure classified this way is recorded with `graphDenialChecked`, so
its text is never read for Graph advice. A sandboxed script agent's failure gets
the typed denial of the brokered Graph or connector request whose message it
exited with. A stored denial without the tag is shown only when its stored error
is a Graph 403 that Graph code wrote; on load, it is dropped from other runs, and
a scheduled run's Graph advice saved as its summary is replaced by the error.
Tenant sign-in advice for a 401 or "unauthorized" is given only for a Graph error. Licence inventory
failures remain unknown. This Phase 1 change adds no access probes, selectable
permission packs, onboarding questions, or changes to scopes requested at sign-in.
Setup recommends Global Reader for daily read work and at least Cloud Application
Administrator for one-time consent to delegated Graph permissions. Scoped roles
provide reduced coverage. Public docs use Chat or Tenant Chat while file paths
and URLs stay unchanged.

Endpoints that reject `$top` (the
managed device overview and authentication methods policy singletons, the
fixed-page-size directory roles collection, and the license SKU inventory) are
requested without a page size, and planner-declared cache paths, their canonical
by-id templates, and explicitly verified membership templates pass the permission
check with their declared scopes because the catalog lists least-privileged
permissions only. Function, type-cast, and deeper descendant paths stay subject to
the catalog check. Every
tool call streams as a visible progress step and is persisted in `chat_tool_calls`
with the completed assistant message; the renderer shows a collapsible "What
ran" trace with tool name, parameters summary, result summary, duration, and
errors. Settings -> Intune Chat exposes **Chat investigation mode** with `auto`
(default), `always agentic`, and `always deterministic`. In auto mode, hosted
providers and known-capable local models use investigative mode; local models
whose names indicate a tiny/small/mini/<7B class fall back to deterministic
retrieval with honest copy.

Common device encryption and compliance lists and counts in Chat and Nova use
host-owned cache predicates, including explicitly supported operating-system
filters. Unknown encryption means null or missing `isEncrypted`, never false.
These answers include snapshot freshness, partial/failed-refresh caveats and list
caps. Questions with additional unsupported criteria remain investigative; direct
routing must not discard group, version, ownership or compound filters.

`query_cache` validates fields against selected schema fields and keys actually
present in the active tenant's snapshot, including optional fields absent from the
first row. Unsupported fields, malformed filters and unsupported parameters are
errors, never zero-match evidence. Comparison filters may arrive either as explicit
`filters` entries or as operator objects inside `where` values. Tool results include
snapshot coverage. An unresolved failed cache query blocks a model's final answer and
cannot fall through malformed-output or iteration-limit fallback into an unsupported
count. The host returns a clear lookup failure after bounded repair attempts. A valid empty result
remains distinct from an unavailable snapshot. Security-incidents preload requests
at most 50 records per page and follows continuation links.

Chat runs without an active tenant since 2026-11-09 (§4a, the 2026-11-08 block): docs questions are answered and tenant or mixed questions get the not-connected card. The first hosted send without a tenant asks for its own confirmation, bound in Electron main to "no tenant" and the provider and refused for any send that includes tenant context. The shell top bar shows the active
tenant, provider, model, and strictest current data boundary. When the selected provider is local,
Graph data, prompts, chat history, answer packs, and optional self-training data
stay on the device. When a hosted provider is selected, the chat UI must state
that retrieved tenant context will be sent to that provider before the answer is
generated. The first hosted-provider chat send for a tenant/provider pair must
pause for explicit confirmation before the host builds and sends the answer
prompt. The confirmation names the tenant, provider, model, what leaves the
device, what stays local, and includes a per-device "remember this decision"
option. The renderer must send a fresh acknowledgement for each hosted-provider
chat request, either from the just-confirmed modal or from a remembered local
decision. Electron main validates that acknowledgement against the active tenant
and provider before creating chat messages, refreshing Graph cache resources, or
building the hosted LLM prompt.

Intune Chat supports multi-tenant read questions as a separate explicit mode
from normal active-tenant chat. The default scope remains the active tenant. If
the prompt asks for "all tenants", "every connected tenant", or similar MSP
language, the composer surfaces a scope review before any Graph refresh or model
prompt is built. The review names the selected tenants, required Graph resource
kinds, cache freshness, missing scopes, expired sessions, provider trust, and
whether any tenant will be skipped. The admin can choose the active tenant,
selected tenants, or all connected tenants; "all connected tenants" is never
implied silently by merely having multiple tenants connected.

Tenant groups are local shortcuts for common MSP slices such as "All customers",
"Pilot tenants", or "EU tenants". A group is not a new tenant boundary and it
does not grant broader access; it resolves to explicit tenant ids in the scope
review before any Graph refresh or model prompt is built. Saved multi-tenant
queries are local prompt templates with declared resource hints and optional
scope hints. They can prefill the composer for common investigations, but the
admin can edit the prompt and must still approve the resolved tenant scope.

Multi-tenant chat is read-only aggregation. It can answer questions like
"List all compliant and non-compliant Windows devices from every connected
tenant" by refreshing or reading each tenant's local Graph cache, computing the
counts and device rows deterministically, and then asking the selected model to
summarize the bounded result. The table/export is the source of truth; the LLM
explains the findings and caveats. Multi-tenant chat must not perform Graph
writes, connector delivery, or agent side effects directly. When a prompt maps
to an agent workflow across tenants, OpenAdminOS creates a multi-tenant job that
queues one normal tenant-pinned `RunRecord` per tenant rather than one run that
spans tenants. Write agents require per-tenant review and typed confirmation;
there is no "confirm all tenants" destructive shortcut.

Before a multi-tenant run starts, Electron main performs a readiness preflight
for every resolved tenant. The preflight reports whether each tenant is ready,
expired, missing delegated scopes, stale, recently throttled, blocked by hosted
provider consent, skipped, or failed. The UI shows recovery actions beside the
affected tenant, such as reconnecting the tenant, granting missing scopes,
refreshing cache, or removing the tenant from the run. A skipped or failed tenant
must be visible in the final answer and export; it cannot disappear from the
scope silently.

The multi-tenant visual flow is:

1. **Scope review** in the assistant response slot before work starts: tenant
   checklist, resolved group membership, selected resources, readiness,
   freshness, scopes, provider/model, and a "Run read-only query" action.
2. **Per-tenant progress** while the job runs: each tenant row shows queued,
   refreshing cache, reading local cache, building result, skipped, failed, or
   ready. Refreshes run with bounded concurrency so one throttled tenant does not
   block the whole UI.
3. **Aggregate answer** with compact summary tiles for tenants scanned, failed
   tenants, Windows devices, compliant, non-compliant, unknown, and stale-data
   caveats.
4. **Tenant comparison table** with columns such as tenant, Windows devices,
   compliant, non-compliant, unknown, last refresh, and status.
5. **Expandable tenant detail** for device rows, filtered by tenant, compliance
   state, OS version, and last sync. Export actions are local and explicit
   (`CSV`, `Markdown`, or `JSON`).

Multi-tenant result tables include filters for tenant, readiness, compliance
state, operating system, stale data, failed tenants, and skipped tenants. The
admin can export a compact local dossier that includes the original query,
resolved tenant scope, saved-query id if used, provider/model, cache freshness,
skipped/failed tenants, summary counts, comparison table, and detail rows.
Dossiers are local files, not connector sends, background uploads, or telemetry.
They may be reopened from multi-tenant job history while clearly showing whether
the underlying cache has become stale.

Multi-tenant chat uses an "answer artifact" layout for table-heavy results. The
normal prose answer keeps the readable chat measure, but the result artifact can
span the available conversation column so comparison tables, filters, and export
actions do not feel cramped. The table keeps the tenant column visible, supports
keyboard sorting/filtering, uses text plus icons rather than color alone for
readiness/compliance state, and allows horizontal overflow inside the artifact
instead of widening the whole page. Long tenant names, device names, and policy
names truncate with accessible full-value disclosure. The saved-query picker and
tenant scope selector live near the composer/header as compact controls; they do
not replace the assistant-slot scope review, which remains the final checkpoint
before work starts. Result filters, expanded tenant rows, and selected saved
query are persisted in the local multi-tenant job state so reopening the result
restores the investigation context.

Hosted-provider confirmation for multi-tenant chat names every selected tenant
or shows a counted tenant list with expandable details, names the provider and
model, and states that retrieved context from those tenants will be sent to the
hosted provider. Remembered hosted-provider consent remains scoped by
tenant/provider; a multi-tenant send may proceed only for tenants with remembered
consent or a fresh batch acknowledgement. Local-provider sends keep Graph data,
prompts, answer packs, and exports on the device.

The chat page should behave like a focused chat product, not an operations
dashboard: history on the left, the active conversation and composer in the
center, and only compact tenant/provider/freshness cues in the chat header.
The chat header should not expose a global cache Refresh action; prompt-scoped
refresh already happens during send, and broad cache maintenance belongs in
Settings. Graph cache details and manual/periodic refresh controls live in
Settings -> Data; investigation mode and self-training approval/reset
workflows live in Settings -> Intune Chat, so normal chat use stays
uncluttered.
The history rail can collapse to a narrow icon/index strip when the admin wants
more reading width, and each message exposes a compact copy action for prompts
and responses. User prompts can also be loaded back into the composer for
revision/resend, assistant responses can be regenerated from the preceding
prompt through the normal chat send pipeline, and running generations can be
stopped without leaving the interface stuck in an in-progress state. Stop is a
host-visible cancellation: Electron main aborts the active chat stream, providers
that support aborts terminate their network/process work, and the host persists a
`cancelled` assistant record without generated answer text.
Conversation management is local-first as well: admins can search conversation
titles and message text, pin important investigations, rename conversations,
export a local Markdown transcript with source metadata, and delete
conversations from the local SQLite store. Conversations are scoped to the
active tenant: list and search show only the active tenant's conversations
(plus multi-tenant-scope and legacy untenanted rows), and the host refuses
read, rename, pin, delete, and export of another tenant's conversation by id.
Follow-up questions receive bounded conversation memory: the last four
completed turns as plain text under a hard character cap, with older turns
dropped first. When a length limit cuts through a JSON object, array or
quoted report in Chat history, workspace evidence, voice history, Nova
clarifications or an MCP query prompt, omit the unfinished value to preserve
structured redaction. Drop the clarification context if nothing usable remains.
A prompt with write intent is answered by the deterministic
write block before any cache refresh or model call, on both the streaming and
non-streaming send paths. Deleting a conversation removes local
messages and chat tool-call records only; it does not disconnect the tenant,
clear Graph cache, or alter agent run history. Pinned conversations are grouped
at the top of the chat history rail under a collapsible Pinned section, separate
from Recent conversations. Conversation rows expose a right-click context menu
for local deletion while still using the same product confirmation modal as the
header Delete action.
Settings -> Intune Chat also exposes a local data summary for local storage:
SQLite database size, chat conversation/message/tool-call counts, active-tenant
Graph cache rows, self-training event/suggestion counts, run-history record
count, and the last run-history prune result. Clearing all chat history uses an
explicit product modal and removes only local conversations, messages, and chat
tool-call records.

Claude-style Projects are a useful reference, but the OpenAdminOS version is
called **Workspaces**. Workspaces are tenant-scoped investigation containers, not
generic project folders. A workspace holds pinned Graph evidence, linked chat
conversations, relevant agent runs, local notes, approved local instructions,
and source freshness for a specific tenant problem. Workspaces stay local-first:
with a local provider, workspace notes, pinned evidence, chat context, and prompt
overlays stay on the device; with a hosted provider, any workspace context sent
to the model follows the same explicit hosted-provider confirmation rules as
Intune Chat. Workspaces is a top-level primary navigation item at `/workspaces`,
placed directly after Intune Chat. Intune Chat, Activity, and Run Detail expose
contextual add/link/pin actions into Workspaces. Workspaces remain
single-tenant; multi-tenant Intune Chat results can export locally or create/link
separate tenant-specific workspace evidence, but a single workspace must not mix
tenant evidence in v0.2.5. The split-to-workspaces action shows a review screen
with one row per tenant, the target workspace or new workspace name, the evidence
row count, and freshness. Confirming writes separate local evidence bundles only
to matching tenant workspaces; cancelling leaves the multi-tenant result
unchanged.

The Workspaces layout is a dense two-pane investigation surface: a workspace
list/search pane on the left and the selected workspace detail on the right. The
detail view groups notes, pinned evidence, linked conversations, linked runs, and
workspace-local instructions into clear sections without nesting cards inside
cards or becoming a project board. On narrower desktop widths, the list can
collapse to preserve evidence reading width, but the global sidebar and top bar
remain visible. Workspace filters, selected section, and expanded evidence
groups restore when the admin returns to a workspace.

v0.2.5 ships the read-only multi-tenant Intune Chat path, single-tenant
Workspace storage/linking, separate multi-tenant progress streaming IPC,
tenant-pinned agent batch records, chat-answer pinning into Workspaces, and
explicit workspace context attachment in the chat composer. Cross-tenant agent
batches never create a mixed-tenant execution context: Electron main queues one
normal `RunRecord` per ready tenant. Write agents still move through the normal
per-run plan review and typed confirmation flow, with no "confirm all tenants"
shortcut. Workspace context attachment is opt-in per prompt and can include
selected evidence, notes, and workspace instructions only after the UI shows the
included items. When a hosted provider is active, the confirmation also names
the attached workspace, tenant, provider, model, evidence count, note count, and
whether instructions are included before any workspace context enters the model
prompt.

#### Graph cache

The cache is a local SQLite-backed mirror of selected read-only Graph resources.
It exists to make chat fast, auditable, and context-window-safe; it is not cloud
sync and it is not telemetry. Each cached row records tenant id, resource kind,
Graph object id when available, snapshot id, raw JSON, normalized searchable
columns, scope set, and refresh time.

The first question-driven planner covers the resource areas behind the researched
top 150 Intune admin questions in `docs/research/intune-chat-question-bank.md`.
The bank is built from Microsoft Graph resource coverage and current admin
community demand around app assignment, Autopilot ESP, compliance "Not
Evaluated", remediations, Windows Update, policy conflicts, audit, and stale
device investigations. Tests assert that every banked question plans all declared
cache resources, so the prompt examples and planner cannot drift silently.

Ollama (or a future local embedding runtime) is a prerequisite for
documentation grounding, not for the app: every provider works without it,
and hosted-provider setups simply answer without documentation passages.
Grounding downloads are gated on the runtime being reachable, so a machine
that cannot embed queries never fetches the index. Making a local runtime
a hard product requirement was considered and deliberately deferred: the
positioning is local-first by default, not local-only.

Documentation grounding has two prerequisites: the versioned index (downloaded
from the published release into userData) and the embedding model it was built
with (`nomic-embed-text`, pulled through the local Ollama). The Privacy setting
Automatically install the documentation index governs both at launch and depends
on Automatic network requests. Users can download or import an index manually
from Privacy. The app never
installs Ollama itself; when Ollama is absent the model pull is skipped
and Settings names the missing prerequisite instead of showing grounding
as available. Embedding always runs against loopback, so questions never
leave the device regardless of which provider answers them.

The cache is a fast path, not the boundary of what Chat can read. Live
reads are bounded by the consented access token rather than by a
client-side allowlist: the token cannot exceed what the admin approved,
Graph enforces that server-side, and Chat is GET-only. An endpoint whose
documented permissions fall outside the scopes this app requests is
refused by name, before any call is made. Scopes are never widened
mid-answer, because asking for more would raise an interactive consent
prompt the admin did not initiate.

An earlier rule refused any endpoint whose permissions the bundled
catalog did not document. Because the catalog carries permission data
for only a fraction of its entries, that rejected roughly 14,000 read
endpoints for missing metadata rather than for being out of bounds, and
limited Chat to about 5% of Graph reads. Path validation against the
catalog is retained, so a typo or invented path is still refused with
suggestions.

Counts are never inferred from sample rows. Breakdowns are computed in
SQL across every cached row, and `$count` with `ConsistencyLevel:
eventual` is requested for the directory resources that support it, so a
"how many" answer holds above the cache row limit. Breakdown dimensions
are catalogued per resource for the filters admins commonly count by,
including Graph subtype and policy platform, Conditional Access state,
group and app identity fields, security severity and status, sign-in
outcomes, and array fields such as Settings Catalog platforms and group
types. Array breakdowns can count one row in more than one bucket.
Where detail rows cover only part of the tenant, the answer must say so.

Cache freshness is per resource, not a single interval: sign-in and audit
data expires in minutes, device and user inventory in hours, and slow
configuration such as Autopilot profiles in a day.

Cache targets (45 resource kinds; the planner registry is the source of truth
and tests assert every kind has a label, scope set, and request path):

- `/deviceManagement/managedDevices`
- `/devices`
- `/users`
- `/groups`
- `/deviceManagement/deviceCompliancePolicies`
- `/deviceManagement/deviceConfigurations`
- `/deviceManagement/configurationPolicies`
- `/auditLogs/signIns`
- `/auditLogs/directoryAudits`
- `/deviceManagement/auditEvents`
- `/identity/conditionalAccess/policies`
- `/deviceAppManagement/mobileApps`
- `/deviceManagement/detectedApps`
- `/deviceAppManagement/managedAppPolicies`
- `/deviceAppManagement/iosManagedAppProtections`
- `/deviceAppManagement/androidManagedAppProtections`
- `/deviceAppManagement/mobileAppConfigurations`
- `/deviceManagement/deviceHealthScripts`
- `/deviceManagement/deviceManagementScripts`
- `/deviceManagement/windowsAutopilotDeviceIdentities`
- `/deviceManagement/autopilotEvents`
- `/deviceManagement/windowsAutopilotDeploymentProfiles`
- `/deviceManagement/deviceEnrollmentConfigurations`
- `/deviceManagement/windowsQualityUpdateProfiles`
- `/deviceManagement/windowsFeatureUpdateProfiles`
- `/deviceManagement/intents`
- `/deviceManagement/groupPolicyConfigurations`
- `/deviceManagement/assignmentFilters`
- `/deviceManagement/roleScopeTags`
- `/deviceManagement/managedDeviceOverview`
- `/deviceManagement/managedDeviceEncryptionStates`
- `/deviceManagement/troubleshootingEvents`
- `/identity/conditionalAccess/namedLocations`
- `/policies/authenticationMethodsPolicy`
- `/policies/authorizationPolicy`
- `/policies/crossTenantAccessPolicy`
- `/directoryRoles`
- `/administrativeUnits`
- `/applications`
- `/servicePrincipals`
- `/domains`
- `/security/alerts_v2`
- `/security/incidents`
- `/security/secureScores`
- `/security/secureScoreControlProfiles`

Initial tenant connection requests the Graph PM-audited read scopes needed for
these cache targets, including Intune configuration, apps, service config,
scripts, RBAC scope tags, Entra devices, and group membership reads. Existing
tenants connected before this consent expansion may still need to reconnect or
approve incremental Microsoft consent. Refresh failures are stored per resource
and surfaced in chat sources/settings instead of blocking unrelated cached
resources. Completed assistant messages include a source-details disclosure for
each used Graph resource with cache/live status, row count, page count, cap
status, refresh time, Graph path, selected fields, query parameters, and safe
error text where available. The disclosure is collapsed by default behind
the step summary row; tenant cache source rows are not repeated under the answer.
Sources list only resources the answer actually
read: investigative answers derive them from the executed tool trace,
deterministic answers from the planned resources their answer pack was built
from, and answers that read no tenant data (write blocks, failures, stopped
responses) carry none. The answer header shows the oldest source age, because
the stalest source bounds how current the answer can be.
Autopilot event data is included as a separate source because live tenant checks
can return Intune service-side 500s for `/deviceManagement/windowsAutopilotDeviceIdentities`
even when the correct service-config read scope is present. Chat should surface
the identity source error while still using Autopilot events, troubleshooting
events, and enrollment configuration data when available.

Refresh modes are explicit: chat refreshes prompt-relevant resources as part of
answering, while Settings -> Data lets admins manually refresh the active
tenant cache or enable a per-tenant periodic refresh interval. A confirmed
write run marks the cache resources its scopes and action paths can have
changed as stale for that tenant, so the next question refreshes them instead
of answering from pre-write rows; an unrecognized write marks every resource
stale. Scheduled refresh
uses the same local app/OS scheduler surface as agent schedules while the user is
signed in; it writes success/failure state to SQLite and never uploads cache
contents.
Collection refresh follows Microsoft Graph `@odata.nextLink` pagination up to a
bounded page/row cap. Cache status records row count, page count, and whether the
cap was reached, so chat can disclose partial source coverage instead of treating
the first Graph page as tenant-wide evidence.
The Changes timeline searches the bounded local history in the host rather than
only filtering the currently rendered page. It scans at most the newest 5,000
snapshots and labels that boundary when reached. A capped Graph cache refresh
never infers that unseen objects were removed; removal detection resumes only
after a complete refresh, and the UI discloses partial source coverage.
Settings -> Data can clear the active tenant's cached Graph rows and cache
status through an explicit local-deletion modal. Clearing cache does not
disconnect the tenant, change provider settings, remove chat history, or alter
agent run history; the next chat refreshes required resources again.
Every chat answer that uses cached data must disclose the resource freshness.
Stale data is acceptable when the user chooses to use it; silently treating
stale cache as current data is not.

Audit-log cache pulls must be field-selected rather than raw unbounded rows.
The v0.2.2 cache uses compact `$select` lists for sign-ins and directory audits,
validated against Microsoft Graph beta through the Microsoft Graph MCP, so local
SQLite growth stays bounded before the answer-pack compaction step.

#### Tenant drift timeline

Tenant drift tracks configuration-tier Graph resources where change history is
useful to an Intune/Entra admin: compliance policies, configuration profiles,
settings catalog policies, Conditional Access policies, apps and app-management
policies, scripts/remediations, Autopilot/enrollment profiles, Windows update
policies, endpoint security intents, group policy configurations, assignment
filters, and scope tags. Since v0.5 the tracked set also covers Entra
configuration surfaces: named locations, authentication methods policy,
authorization policy, cross-tenant access policy, directory roles,
administrative units, app registrations, service principals, and domains.
High-churn inventory and event resources such as managed devices, detected
apps, sign-ins, troubleshooting events, overview aggregates, encryption state,
and Defender alerts/incidents/Secure Score stay out of drift tracking so the
timeline does not become noise or a storage sink.

**Named baselines (v0.5).** A baseline pins the exact live object versions
(per resource, Graph id, version, and content hash) at creation time, not
snapshot ids, so baseline drift survives snapshot retention. At most one
baseline per tenant is active; retiring keeps the baseline and its pins but
releases its pruning protection. Retention pruning never deletes an object
version pinned by an active baseline. Baseline drift (added, removed, and
modified objects with deterministic field-level diffs) is computed on demand
from the pinned set against the latest live versions; nothing calls Graph.

**Baseline rollback (v0.5).** Rollback plans are built deterministically by
the host, never by an LLM: modified objects become PATCH actions carrying the
pinned baseline values (read-only fields stripped), drifted additions become
destructive-severity DELETE actions, and objects deleted since the baseline
become POST recreations where Graph supports it. Every generated action is
validated against the bundled Graph endpoint catalog; anything undocumented,
plus deliberately report-only surfaces (directory roles, app registration and
service principal credentials, domains), is listed for manual review instead
of guessed. The plan flows through the existing run machinery as a
host-generated system run (`origin: "baseline-rollback"`): same stored plan,
same exact-match typed confirmation phrase (for example ROLLBACK 4 OBJECTS),
same reject path, same audit and run history. Apply is fail-stop: actions run
strictly in order, the first Graph failure terminates the run with an exact
count of what was applied, and nothing after the failed action is attempted.
Rollback runs are not backed by an installed agent and cannot be re-run;
each rollback builds a fresh plan from current drift.

Snapshots are created only when the normal Graph cache refresh writes a tracked
resource. A first refresh establishes a baseline; later refreshes compare the
new canonicalized rows against the previous version for each object and store
added, removed, or modified object-version intervals. Refreshing audit resources
can improve attribution, but answering a drift query never calls Microsoft Graph.
The desktop host exposes timeline, entry detail, object history, and status APIs
from local SQLite snapshot/version rows.

Drift views follow the tenant's current grants by the same part-level rule as
Chat and the cache (`availableScopeSet`). The timeline, baseline drift, new
baselines, point-in-time, bundle and cross-tenant compare, rollback plans and
fleet drift counts leave out resources whose service part is not granted now.
Their earlier snapshots stay on the device until retention prunes them, but they
are historical and no longer refreshed, so they are never shown or compared as
current. Results list the left-out resources that were asked for by name or
still hold snapshots, and the UI names the service: "Intune is not connected.
Its earlier snapshots are not compared." Entry detail for such a resource is
labelled as a historical snapshot that is no longer refreshed.

Diffs are deterministic. The host canonicalizes tracked objects, ignores known
volatile fields, hashes canonical JSON, and computes field-level before/after
paths with the pure diff engine. The LLM never computes drift and is not allowed
to invent a changed field; it can only summarize bounded rows returned by the
host APIs or the read-only `query_drift` chat tool. Detail APIs omit raw
before/after bodies once either serialized side exceeds 48 KB, while retaining
the field-change list.

Attribution is honest rather than guessed. At query time the host joins the
diffed object id to cached Intune audit events and directory audits within the
previous-snapshot-to-current-snapshot window, padded five minutes backward for
clock skew. A matched result may show the actor UPN or app display name plus the
source audit family. If no cached audit row matches, attribution is `unknown`.
If either audit cache is absent or older than the snapshot window, the result is
`audit-cache-stale` so the UI can ask the admin to refresh audit data instead of
implying that a real actor could not be found.

Change history retention is local and configurable in Settings -> General. The
default keeps snapshot/version history for 180 days, bounded to 30-730 days, with
a never-prune option. Pruning runs at startup, on the scheduler tick, and through
the manual Settings action. Current object state is never deleted by drift
retention; only old historical snapshots and stale object versions are removed.

Disconnecting a tenant is an explicit destructive local-data operation. After
confirmation, the host removes the tenant record, tenant-pinned runs and queued
deliveries, Graph cache/status, conversations and messages, workspaces and
evidence, drift history, self-training/audit records, saved-query tenant
references, tenant-group membership, multi-tenant jobs/batches that include the
tenant, its cache schedule and the MSAL account. A failure is surfaced and never
presented as a successful disconnect.

**Disconnect design (PR #174 Disconnect redesign, 2026-11-09).** The guarantee
that no work for a disconnecting organization reaches the network or persists is
enforced at choke points, not by each caller.

- **Tenant lease** (`apps/desktop/electron/tenant-lifecycle.ts`). One module owns
  each tenant's lifecycle: `open`, `closing` (Disconnect began, or its cleanup is
  pending), `removed` (cleanup finished), with a generation number. All tenant work
  runs inside `withTenantLease(tenantId, work)`: refused when the tenant is not
  open, registered so Disconnect can drain it, and handed an AbortSignal that fires
  when closing begins. The lease is also kept in async context, so a choke point
  knows the generation of the work that calls it. Routed through it: runs (and so
  schedules, rollbacks, gateway proposals and Nova run actions), cache refreshes and
  preloads, single and multi-tenant Chat sends, multi-tenant agent batches, report
  deliveries, Nova actions and sends, gateway reads, and Agent Team save, start,
  tick and ask.
- **Egress choke points.** The Graph adapter gets a guarded fetch; the MSAL client
  of a tenant is wrapped so every token acquisition is refused once the tenant is
  closing, and a token that arrives after closing began is withheld; tenant
  sessions for connectors go through the same check; the license probe uses the
  guarded fetch. Connectors receive the host transport in
  `ConnectorBuildContext.fetch` (every request and retry) and
  `ConnectorBuildContext.assertEgress` (called right before a send over a
  transport that is not fetch: the WhatsApp socket and the Signal CLI). Model
  requests that carry tenant data are a choke point too: Chat gets its model
  through a tenant-scoped wrapper and Agent Team through its host, so every
  `complete` or `stream` is refused once one of the tenants in its prompt is
  closing and one in flight is aborted with the lease signal; runs stop through
  their lease-cancelled controller. A forgotten caller still cannot reach the
  network for a closing tenant.
- **Persistence choke points.** Tenant-scoped writes in the SQLite store
  (conversations, messages, tool calls, graph cache, drift baselines, multi-tenant
  jobs and batches, workspaces, learning events, the refresh schedule) and in
  `office.db` check the tenant first; in `state.json`, a write may remove anything
  but never adds or changes a record (tenant, run, delivery, Nova connector audit,
  active tenant, gateway binding) of a tenant that is not writable. Writes from a
  closing tenant, or from work of an older generation, are dropped and logged.
- **Two phases, persisted.** Phase 1, under the state lock: the tenant closes (every
  lease signal fires) and one write removes the tenant with its runs, deliveries,
  active selection and gateway binding, and stores a removal record
  (`tenantRemovals`). A gateway bound to the tenant is turned off and every
  paired client revoked in that write, as Disable does, and its listener is
  stopped right after, so connecting the same tenant again never accepts an old
  token; Settings shows the gateway off. From here the organization is gone in the UI. Phase 2: drain
  leased work with a bounded wait (15 seconds; past it, cleanup goes on because the
  choke points refuse anything the work could still do), remove the Microsoft
  sign-in, delete Agent Team and Chat data, then drop the record. If phase 2 fails
  or the app quits, the record stays, the tenant stays closed, and cleanup resumes
  at the next launch before any scheduler, Agent Team tick, gateway or delivery
  worker starts, or from Retry cleanup on Connections.
- **Reconnect.** The same tenant connects again only after its cleanup finished;
  that opens a new generation. While cleanup is pending, the connect flow shows
  "Disconnecting <name> has not finished on this device: <why>. Retry cleanup on
  Connections, then connect again." with Retry cleanup.
- **Outcome.** The dialog reports the truth: disconnected, or removed with cleanup
  pending and why, as a warning rather than a failure. `AppState.tenantCleanups`
  lists pending cleanups; Connections shows them with Retry cleanup.

Verification for the chat surface includes `npm run smoke:intune-chat`. The smoke
test launches Electron in a dev-only fixture mode, seeds a local tenant, drives
the real preload/IPC chat path through a 10-prompt pass, verifies a grounded
answer, Stop, Regenerate, agent suggestion, collapsible history rail, copy
response action, accepts a local self-training suggestion, and confirms scheduled
cache refresh UI state.
The fixture injects deterministic local-provider readiness plus Graph and LLM
adapters, so it never depends on Ollama or another provider being installed on
the CI host. It does not replace a final live-tenant pilot run, but it guards the
desktop path without requiring tenant credentials in CI or local automation.
Intune Chat, Office, and Report Issue run in sandboxed Electron with disposable
profiles. They disable embedding auto-install, hardware recommendations and
background registry refresh. Each launcher reserves a loopback port for local
model endpoints until Electron exits. Only the Office fixture answers
`GET /api/tags`, with the model used by its in-memory answer fixture.
The v0.3 release gate also includes `npm run screenshots`, a dev-only Electron
capture harness gated by `OPENADMINOS_SCREENSHOT_CAPTURE=1` and `!app.isPackaged`.
It seeds a Contoso Demo tenant with an `.invalid` admin address, a local Ollama
model, the real registry index from `agents/index.json`, and smoke Graph/LLM
factories, then writes 1600x1000 PNGs for five app shell routes and every Agent
Hub registry detail under `docs/screenshots/`.

#### Context-window strategy

The model never receives an unbounded tenant dump. Chat first plans the data it
needs, queries SQLite and/or Graph deterministically, then sends a compact answer
pack to the LLM. SQL and Graph do the filtering, joins, sorting, counts, and top-N
sampling. The LLM explains the prepared evidence, calls out missing or stale data,
and avoids inventing tenant state.
Answer packs include the generation timestamp so time-bounded questions such as
"devices not synced in the last 7 days" do not force the model to infer the
current date. Common precise predicates should run deterministically before the
LLM sees the answer pack. For v0.2.2, stale managed-device sync questions parse
the day threshold, compute the cutoff from `generatedAt`, read matching
`managedDevices` rows from SQLite by `lastSyncDateTime`, sort oldest first, and
include the threshold/match metadata in the answer pack.

For large result sets the answer pack includes aggregate counts, grouped
breakdowns, and representative rows. The pack is one snapshot: its rows, cache
status, and aggregates are captured together before any investigation runs, so a
mid-investigation refresh cannot change the fallback pack's counts while its
rows and freshness describe the earlier snapshot. v0.2.2 reads at most 40 rows per planned
resource from SQLite/Graph and includes at most 20 compact sample rows per
resource in the model prompt, with `selectedRows`, `includedSampleRows`, and
`omittedCachedRows` metadata so the model can disclose bounded evidence rather
than pretending it saw the full cache. Long policy or audit text may be
summarized in chunks before a final summary. Local embeddings can be added later
for free-text policy retrieval, but the first implementation should work without
embedding infrastructure.

#### Model fit: when the local model cannot do a request (2026-11-19)

Decided by the maintainer on 2026-11-19: Chat may run a request with a hosted
provider when the local model is a poor fit for it, but only after a notice
inside Chat that says what happens and where data goes, and an explicit accept.
Never silently and never preselected. This keeps the admin in the loop and
helps with cost. Design: mockup 36 (`docs/mockups/36-model-fit.html`; 35 is
taken by the personal agent mockup in PR #207).

Signals. Only a model on this device gets the offer: a local provider, and not
a remote-backed or Ollama Cloud model, whose prompt already left the device.
Its locality is confirmed when the request fails (the same fresh check), not
from a provider list read earlier. For runs the host records the fit issue on
the run (`RunRecord.modelFit`) when it fails, after that check. For older
reasoning-only runs without that issue, the run page checks the recorded cause
or matches Ollama's two reasoning-only messages after removing the app's
write-plan failure wrappers and the MXC script's `llm.complete` wrapper. The
offer requires an on-device model and is
unavailable for runs recorded against Ollama Cloud or an off-device server.
- The prompt does not fit the context window. Today this is the provider's own
  error: the Ollama adapter's "context size too small" message with the tokens
  needed and the limit (PR #211 and later), including the form where Ollama could
not load the model with the larger context for lack of memory, the LM Studio
adapter's "LM Studio context length too small" message (PR #219), Ollama's HTTP 400 ("request (N tokens) exceeds
  the available context size (L tokens)"), llama.cpp's
  `exceed_context_size_error` (LM Studio, Lemonade) and its "Context size has been exceeded" wording, which Lemonade passes through, Apple Foundation's
  context error, and the agent runtime's own prompt fit message ("This request
  needs about N tokens of context (P for the prompt and A for the answer), but
  <model> accepts L") when only that text survives in a stored run error. The
  loop's `failureDetail` gives the model fit offer its numbers. On a local
  model in auto mode a context overflow ends the loop with
  `failureReason: "context-too-small"`. Chat reports the failure or shows a
  verified cached answer when the structured matcher can supply one. The
  result carries the offer ("Ask this again with"). A
  context overflow concerns the current request and does not count towards
  disabling tool use on later questions. A `thinking-only` loop failure does the same.
  The issue names the model the turn ran on, the adapter's
  own default when the provider list names none. A typed runtime failure, where `kind`, `code` or `reason`
  carries `context-too-small` with needed and limit numbers, on the error, on
  its `failure` record or through `cause`, is read by its shape, and a run's
  typed `failureReason` comes before its error text, so the runtime's prompt
  fit check slots in without a second estimator.
- The investigation failed on this local model often enough that Chat stops
  trying it (the in-memory repeated-failure counter). Chat explains why the
  model was skipped and carries the offer. When the investigation loop reports
  a more specific reason that qualifies, the offer uses that reason.
- The model answered without checking tenant data (`no-evidence`), returned
  an invalid tool request (`malformed`), or described a lookup without
  finishing it (`unfinished`). Chat carries the offer on that same turn. If
  Chat can answer from cached data, the offer says "Ask this again with".
  These signals apply to Chat sends without voice or a scope override.
- A thinking-only answer from the Chat loop or Ollama's typed
  reasoning-without-answer failure on an agent run. The run records the
  `thinking-only` fit reason, including when Ollama stops without an answer
  before reaching the token limit.

The notice replaces the generic error above the composer. It says why in
plain numbers where known ("This request needs about 40,652 tokens. OpenAdmin
8B is set to 16,384."), that nothing goes to another provider unless the admin chooses one, and lists choices as
separate buttons with none focused or highlighted: each configured and ready
hosted provider with its production location label (`providerDataLocation`)
and a cost note that says where the cost lands (the app knows no plan or
price). Hosted means a hosted service (a vendor CLI or Azure OpenAI): an
Ollama, LM Studio or Lemonade server outside this device is not offered and
the host refuses it, because its location is not stated and its adapter
follows redirects. The notice also offers up to two installed local models.
A reasoning-only failure or one of the three investigation fallbacks can offer
any other on-device model, regardless of parameter count or context window. For a context overflow, local choices must
have at least the same parameter count when the failed model's count is known and report a context
window at least as large as the request's known token count. This includes
a 1,024-token answer margin when llama.cpp reports only the prompt size.
A model of the same parameter count can qualify if its context fits.
The row shows the reported window. The app reads model metadata without loading the model:
Ollama uses the window from `/api/show` (including a pinned `num_ctx`),
LM Studio uses the loaded instance's setting, and Lemonade uses the context
reported for its downloaded model. Split the question (a hint, and the question back in an empty
composer); and Keep on the local model, which leaves "Kept on <model>. Nothing was
sent. Narrow the question ... then send again." Providers the managed policy
does not allow are not in the provider list, so they are never offered; when
the policy allows no hosted provider the notice says so, and with none ready
it links to Settings, Providers.

Accept step. A hosted choice opens the hosted send confirmation in a
per-request form: it names the provider, where data goes with the detail
line, the model, what is sent, what stays and the cost; it says the next
message goes to the local model again; it shows the exact question that is
sent, has no remember box, and Enter does not send, only the Send button
does. Editing the composer or the attachments while it is open closes it
unsent with a line that says so. Approval is per request in v1: a
remembered "do not ask again" for that provider never covers it.
A local choice starts model processing on the device immediately, but only
after a fresh check that the model runs here: the host reads Ollama's
`/api/tags` again (model metadata only; nothing is loaded) and refuses a
model that is no longer listed or is now remote-backed, or when the list
cannot be read; for LM Studio and Lemonade it classifies the address they
are reached at, and refuses one outside this device (Lemonade's address can
be set to another machine, so its local choice is bound to that address too). That check runs again
before every model call of the request and before Ollama resends the prompt
inside a call. A hosted choice takes a destination fingerprint
(`getProviderDestination`: its address, or the Azure OpenAI resource and
deployment) when its accept step opens, and the host refuses the send if the destination
changed since. The check and the binding come from one read of the
destination, and the binding is checked again on the address the adapter is
built with. A lookup for an earlier choice is dropped when the admin picks
another provider. A model fit acceptance (`modelFitOfferId`)
is refused on an ordinary send and on the non-streaming send. Right before
the offer is claimed, the host reads the active organization and model again.

Host checks (`apps/desktop/electron/intune-chat/model-fit.ts`). A failed
answer that may be run again carries a host-issued, single-use `offerId`,
bound to its conversation, organization, the exact question, its workspace
selection and the provider and model active at the time; offers live in
memory for 15 minutes. At the deadline Chat withdraws the choices, closes
any open confirmation, and says to send the question again. The renderer sends `modelOverride` (`offerId`, chosen provider and model) on
`SendIntuneChatMessageInput`. The service refuses it unless the offer exists
for this conversation (not deleted), organization and question, the same
provider and model are still active, the chosen provider is listed and ready,
lists the model and is not the model that failed, a model on this device is
not remote-backed (Ollama marks those with `remote_host` or `remote_model` in
`/api/tags`, kept as `remoteModels` on the provider; an Ollama Cloud name,
`name:tag-cloud` or `name:cloud`, counts too), and a hosted one comes with a
`hostedProviderConsent` for that offer (`modelFitOfferId`), acknowledged after
the offer was made, for that model, and not a remembered one. Choices also
follow a managed model lock. The usual consent check (age, tenant, model,
workspace selection) and `buildLlm`'s policy check then apply as for any
hosted send. The local `hosted-provider.consent` event for a model fit send
records `trigger: "model-fit"`, `modelFitReason`, `failedProviderId`, and
`failedModel` when known. No model fit telemetry leaves the device. The
offer is claimed once the request is cleared to send: the claim is synchronous and re-reads the
conversation, so of two concurrent sends only one gets it. A larger local model tried for one request that fails too
gets a new offer that still names the active model as the one it stands in
for. The override changes nothing persistent: the next send uses the active
provider. Nova and the non-streaming send refuse an override. Masking from the
data policy (PR #209 onward) applies to this send like any hosted send, since
it goes through the same model choke point; no masking exists on main yet. The
renderer shows an offer only in its own conversation and withdraws it when the
organization or the active model changes.

For prompt-only counts from LM Studio or llama.cpp, model fit adds 1,024
tokens for the answer when checking whether another local model can fit the
request.

Apple Foundation reports the prompt's own tokens and the model's total; the
helper also reserves room for the answer, so a prompt below the total reads
"uses about N of the M tokens <model> supports, which leaves too little room
for an answer."

A failed or fallback answer keeps its reason in history: after a reload or a switch of
conversation, its bubble shows the notice's title and why line, without the
choices, which belong to the live request only.

While the accepted request runs, its turn says "Sending to <location label>
for this request only."

After. The stored answer carries `switchedFrom` (the provider and model it
replaced, why, and whether the provider that took it was on this device when
it was sent, so later settings cannot relabel it) and shows "Answered by <location label> for this request
only. Chat is back on <model>." The last sentence shows only while Chat still
uses the model it left; read later, after the admin changed the provider or
model, the line ends at "for this request only." A failed answer carries `modelFit` with the
reason and numbers, kept in the answer metadata.

Agent runs. A run that failed on an on-device model with a context or
reasoning-only failure shows the model fit notice on the run page. The
reasoning-only offer says "<model> reasoned without answering" and
"Run this agent with another model". The scheduled-run banner links to
the failed run, where the admin can review the choices. Choosing a provider opens
the run review with that provider and model, which is the run's accept step:
it names where prompts go and says "<model> could not fit the last run, so
this run uses <provider>. This run only: the agent keeps its model for later
runs." Start run starts the agent with `providerId` and `model` for that run
only, pinned to the organization the review showed (`tenantId`), or with
`expectNoTenant` when it showed none, so an organization switch before the
host admits the run refuses it instead of running elsewhere. A failed dry run
stays a dry run and a write run still pauses for diff confirmation. An
on-device alternative passes `requireOnDeviceModel`, so the
host makes the same fresh check before it admits the run, and the run record
keeps it so every later phase (plan, replan after the diff, apply) checks
again before it builds the model and before every model call. Every fit rerun passes
`bindProviderEndpoint`: the run is bound to where its provider was reached at
admission (Ollama or LM Studio address, Azure OpenAI resource and
deployment), and a later phase built for another endpoint fails with nothing
sent. The run review takes the destination fingerprint when it opens and
Start passes it (`expectedProviderDestination`); Start stays disabled until
it is read, a failed read says so in the review, and a change refuses the
start. A refused model fit start is not retried from the same review (no Try
again): where the provider is reached may have changed to a place the review
does not show, so the review says to close it and open the run again. Start is
disabled while a start is being admitted, so one review never queues two runs.
The setup picker for a model fit rerun lists only providers the run host
admits for it (no self-hosted server outside this device, and no connected
hosted provider without a model the run could name), and setup does not treat
such a provider as ready for it. Start passes the provider and model the review showed, never one the
host resolves again. A model the choice named that the provider no longer
lists keeps Start disabled, and the review says so; the host refuses it too. When the chosen provider is not ready and the review opens setup, a
provider picked there stays on that run: setup does not change the active
provider for a model fit rerun, and checks the picked provider in full the
way selecting it does. Run for real keeps its dry run provider and model
through setup. Setup names why it is blocked, including a missing provider,
a disconnected provider, a missing model, a model list supplied by IT
policy, or a required on-device model that now runs in Ollama Cloud. A configured Azure OpenAI deployment can be ready at "available".
The admin can recheck that provider or open the agent page to
start a new run with different settings. A run resumed
from setup opens only its own review, and setup moves on from a provider
picked for one run only once its full check is done. A hosted provider that
reports no model, or only a CLI default placeholder such as Gemini's
`gemini-default`, or only the model a managed policy lock put in its empty
list (`modelsFromPolicy`: allowed, not reported), is not offered. A hosted
choice names its pinned or default model when the provider lists it, else the
first model the provider lists (a CLI's configured default can be one it does
not list); Chat, the run page, the run review and the Chat host use that same
rule. For a hosted provider that cannot be offered, the review does not start, Try again waits
for the same thing as Start, and the host refuses a hosted model fit rerun (or
Run for real of one) unless it names a model the provider lists now, since the
approval names one model. Run for real of a model fit dry run goes only where
its dry run planned; a different endpoint after setup refuses it. Every model
call of a model fit request or rerun is refused when it names another model
than the reviewed one, and an on-device rerun needs a model named. An open
accept step closes unsent, with a line saying why, when its provider stops
being a choice (the offer stays) or when the organization or model changes
(the offer goes and focus returns to the composer). A retry the host refuses
before the send starts shows its choices again, once, since the refusal says
to choose again; a refusal that ends the offer (expired, used, another
question, the model changed) says "Send the question again." and its choices
do not come back. A prompt that did not fit a local model whose size cannot be
read from its name (Apple Foundation, a custom alias) is offered the sized
models on this device. A multi-tenant review
withdraws an open offer, and a new offer replaces earlier ones for the same
conversation.
An Azure OpenAI model fit request is refused when the deployment configured
now is not the one the admin reviewed.
Run for real of a model fit dry run keeps the on-device requirement and the
endpoint binding, and so does Run again of a model fit rerun. A model fit request in Chat is bound the same way for its
own duration, and its answer names where it went only once a model request
was sent. A write agent still stops at the diff and its typed confirmation. Team
runs keep their own review in Agent Team.

Open questions (TODO(ugur) in code): a "remember for this conversation"
option and whether hosted rows should show a cost estimate.

##### Model advisor decisions (2026-12-10)

1. The default is to show an offer. An opt-in to automatic routing may come later.
2. In v1, each hosted step requires its own click. An admin opt-in for a conversation may come later.
3. Offer every ready, allowed provider. Preselect none.
4. When IT policy keeps prompts on the device, say so and offer local alternatives and Split.
5. Redaction follows the organization setting. It is on by default and can be turned off per organization. IT can enforce it.
6. Disclose routing in the notice and in the per-request confirmation. A later slice adds a lasting "Sent off this device" badge on routed answers.
7. Detection is deterministic and runs on the device. It never uses a hosted model.
8. A later slice adds a preflight offer before sending, with "Try on <model> anyway".
9. An agent run can be rerun in full on another model. Individual steps stay with the run's model.
10. A later slice adds "Ask another model" only on fallback or failed answers.
11. The UI has no feature name. Internally it stays "model fit".

#### Agents as skills

Installed agents expose routing metadata derived from their manifests: name,
description, category, mode, scopes, settings, model requirements, examples, and
write/destructive status. When chat detects that a prompt maps to an installed
agent, it should recommend that agent instead of improvising a workflow. The user
chooses whether to run it or inspect why it was suggested, including required
scopes. Chat should not add a generic "ask first" turn from an agent suggestion;
if more context is needed, the details disclosure should state the concrete
reason, matched prompt terms, matched concepts, planned sources, mode, scopes,
and confirmation behavior. Write-agent suggestions require explicit write intent
and category alignment when the prompt clearly names a category.

Agent runs started from chat are recorded as chat tool calls that link back to the
run id. The agent runtime remains the source of truth for execution, confirmation,
and audit records.

#### Portable PowerShell skill preview

**Agents → PowerShell skill** opens the bundled Intune device health skill.
The administrator can inspect all five files, export a clean copy, or add
one of two read-only entries. The default `device-health-sample` uses six
fictional records at a fixed time and never opens a Graph session, even
when an organization is active. The separate `intune-device-health` entry
requires Intune in the active organization and
`DeviceManagementManagedDevices.Read.All`. The host requests just the ID,
name, last sync time and compliance state from all pages of managed devices.
It refuses incomplete reads, unexpected paging targets, more than 1,000
pages or more than 100,000 rows.

An installed entry's slash command, a run from Agents and **Run again**
all open manual review. Show the data source, permission, isolation status,
on-device model and editable question before starting. Carry the question
from the slash command into review and keep it with that run. If the host
refuses to start, keep the question, clear the model and its locality
assurance, refresh the available models and require a new selection.
Exclude both entries from schedules, report delivery, Agent
Team and multi-organization batches. Only an explicitly selected on-device
model may run the skill. Verify locality again before sending, including
Ollama aliases. For a `:local` suffix, check both the listed tag and the tag
the server actually runs. If its version is unavailable, both interpretations
must be on device. The model uses the reviewed instructions in `SKILL.md` to
choose one or both checks and a sync threshold in whole days from 1 to
3,650. Reject invalid selections before reading inventory. Only aggregated
findings may go back to the model. The report shows the tool counts, a
local list of matching devices and a suggested next check chosen from
actions supported by those counts. Keep raw model messages out of history.

The app owns the two permission declarations and pins the exact file list
and SHA-256 digests in `skills/intune-device-health`. Verify on preview,
export, installation and execution. Run the verified in-memory scripts
with bounded JSON input and output, no network, credentials or user files,
and a 30-second tool deadline. Probe isolation before reading devices.
Use bubblewrap with PowerShell 7.5 or later on supported Linux systems and
a locally installed, digest-pinned Microsoft image on Docker Desktop for
Windows and macOS. Offer the setup command only for a missing image and
target the same local Docker Desktop engine as execution. If the engine is
unreachable, ask the administrator to start it. Never pull an image automatically or
fall back to an unrestricted shell. This reviewed package is independent
of the experimental MXC path and cannot be replaced by a registry update
or an imported folder. Export contains only the skill, its two scripts,
sample fixture and host contract. Other hosts supply their own runtime,
isolation and authorization.

#### Optional local self-training

Self-training is an optional local feature, disabled by default. The product copy
must be explicit: it does not train the model, upload tenant data, rewrite public
manifests, add scopes, change read/write mode, alter connector egress, or bypass
confirmation. It stores admin-approved local instructions that can influence
future prompt/context composition.

The desktop host, not the agent, writes approved learning state under:

```text
<userData>/
  openadminos.db
  agent-learning/
    tenants/
      <tenantIdHash>/
        agents/
          <agentSlug>/
            self-training.yaml
```

Chat and agent runs can produce learning events: accepted agent routes, rejected
write plans, confirmed write plans, repeated corrections in chat, and relevant
agent setting changes. SQLite stores those events, pending suggestions, decisions,
and reset history. The admin must approve a suggestion before it becomes active.
SQLite supplies the approved instructions for the active tenant and agent.
`self-training.yaml` mirrors those approvals locally. Settings shows the
text, origin and last inclusion in a prompt for each instruction. Count use
at handoff to an available model adapter, after endpoint, model-fit and
redaction checks. Viewing instructions or opening a preview records no use.
Withdrawal of one instruction and reset of all approvals for the agent
preserve the local decision history. A prompt built from stale approvals
must stop before handoff.

### Paired machines for local inference (decided 2026-12-10)

Design: `docs/design/multi-machine-inference.md`. Admins pair their own machines with one OpenAdminOS instance, then either use a whole model on a paired machine (routing) or split one model across machines with llama.cpp RPC (split). Routing and split ship together. Decisions (Ugur, 2026-12-10):

- **D1 Scope**: routing and split ship together, as one stack of draft PRs.
- **D2 Split backend**: llama.cpp RPC (`ggml-rpc-server` plus `llama-server --rpc`). exo has no Windows support, and vLLM with Ray is Linux and CUDA only.
- **D3 Binaries**: the app downloads one pinned official llama.cpp release per platform and verifies its SHA-256 against a hash committed in this repo. Every node runs the same build, and a version mismatch refuses to start.
- **D4 Network**: LAN and Tailscale (direct path). A split is gated by measured round-trip time.
- **D5 Minimum link**: a split needs wired 1 GbE or better and a round trip under 5 ms. Wi-Fi gets a warning, not a block. Routing has no minimum.
- **D6 Placement**: Settings, Local models, Machines.
- **D7 Worker**: the same desktop app with Share this machine on. No headless worker yet.
- **D8 Pairing**: a long single-use token (text or QR) that carries the worker's address, its certificate fingerprint and a 128-bit secret, valid for 10 minutes. The coordinator pins the fingerprint before it sends anything. mDNS discovery comes later and still ends in a token exchange.
- **D9 Sharing**: off by default and always the machine owner's opt-in. The `allowMachineSharing` managed-policy key can block sharing.
- **D10 Trust**: paired machines and the pool keep `isLocal: true`. The copy names the machines, e.g. "Local · Pooled across 3 of your machines · Encrypted link". Hard constraint 1 is reworded as below.
- **D11 Preview**: the split ships labelled Preview, because upstream calls llama.cpp RPC a proof of concept.

Rules: no unauthenticated port. llama.cpp and the workers' model servers bind only to loopback, and the one network listener is TLS 1.3 with mutual authentication against pinned fingerprints. A paired coordinator can only run llama.cpp RPC compute on a worker and call the worker's own local model server, and it cannot run commands or reach other ports. Workers hold no tenant tokens and run no agents.

**Hard constraint 1** becomes: tenant data and LLM prompts never leave the user's machine when a local provider is selected, except to other machines the admin paired with this instance for local inference, over an encrypted, mutually authenticated link. In that case the status strip names those machines. No tenant-content, prompt, run-result, analytics-event, or error-reporting telemetry. When a hosted provider is selected, the UI must honestly state where data goes. The team-service exception in §8b is unchanged. `CLAUDE.md` and `AGENTS.md` change with the implementation.

Link binds the worker to a selected local interface on TCP 8093. Pairing uses bracketed IPv6 addresses and a separate TLS application protocol. Normal worker handshakes trust only exact enrolled coordinator certificates. Both peers check the fingerprints before accepting control or tunnel frames. The worker bounds idle connections before heartbeat or tunnel handoff and closes terminal replies once flushed. Link reserves 2 GiB per machine for the OS and counts discrete GPU memory separately from RAM. It measures round trips on the control channel and checks model readiness with loopback model-list requests. Removal cuts access immediately on the removing machine. The other machine can receive the authenticated revocation for up to 30 days when the link is available again. A worker that removes its coordinator must be reachable with sharing on to deliver that notice. Expired notices and their certificate pins are pruned from the pairing store. Saved peer addresses can include a 1–64 character IPv6 zone using ASCII letters, digits, periods, underscores and hyphens. Invalid saved peer records produce a local warning with recovery instructions.

Inference pins llama.cpp b13146 for Windows x64 Vulkan, macOS arm64 Metal and Linux x64 Vulkan. It verifies the official archive before extracting it into app data on demand. Your machines is explicitly selected. Routed model IDs use the pair UUID and runtime as the prefix, so renames and duplicate machine names cannot change the destination. The app displays machine names separately. The Preview pool uses the GGUF filename as its display label and waits for the server to report ready. Linux reports Wi-Fi when the worker can identify the physical interface. For unknown interfaces the pool shows the wired-network recommendation and applies the same under-5-ms gate.

Office, run history, run review, the schedule forecast, device control approvals, and Nova voice and screen previews disclose paired inference. Screen question audits record the paired provider as `machines`. Chat groups paired models separately from on-device and hosted models. On-device recovery excludes paired providers. A named routed destination receives prompts over the encrypted link. A pool sends derived activations to its paired workers.

The loopback llama-server receives its per-launch key in the child environment. The coordinator and every worker check their own Automatic network requests setting, including managed policy, before fetching the pinned release. A verified cached archive can still be used with the setting off. If a download is required, the pool reports which machine needs the setting enabled in Settings, Privacy.

The Machines page appears in a dedicated Local models section beside Providers. The network address picker lists non-loopback addresses, IPv4 first. The Preview pool picks one local GGUF file through the system dialog. The capacity bar compares usable memory with reported memory for this device and selected online workers. Before starting, the page compares the file size with usable capacity and displays an estimated layer split. When the layer count is unavailable in the file header, it shows estimated percentages. llama.cpp determines the actual allocation at load. Model catalog fit remains a follow-up to the local model explorer.

Machine settings clear the pairing token when it expires, the worker pairs with a coordinator, or sharing turns off or is blocked. After the page reopens with a stopped pool, choose the GGUF file again before starting it.

### Desktop renderer security

The Electron renderer runs with `contextIsolation: true`, `nodeIntegration:
false`, and `sandbox: true`. The preload is emitted as CommonJS so Electron's
sandboxed preload can expose the narrow `window.openAdminOS` bridge without
granting renderer Node access. All privileged work stays in Electron main.
Every `ipcMain.handle()` callback must validate the sender frame against the
loaded app origin before performing privileged work. Renderer-provided payloads
must be narrowed at runtime with bounded strings, booleans, known enums, and
plain JSON object size caps before reaching the store; TypeScript annotations in
the preload are not sufficient security validation.

The desktop HTML must not load remote fonts or decorative remote assets. The
app bundles its OFL-licensed Geist, Geist Mono, and Newsreader font files and
uses a restrictive Content Security Policy: scripts,
styles, images, and fonts are self/data/blob-limited as needed; renderer
connections are limited to the app/dev server and loopback local-provider
endpoints. The host classifies local-provider endpoints conservatively before
claiming local-only trust. Microsoft Graph, login, registry, and hosted-provider
traffic should flow through the main process unless a renderer-owned external
endpoint is explicitly approved and documented.

On Linux the desktop clears Electron's spellchecker dictionary languages
before opening a window. This disables spellchecking and prevents Chromium's
Google dictionary download, which runs outside the renderer's CSP. Repeat the
[startup network capture](network-capture.md) when upgrading Electron.
On every Next.js upgrade, re-verify the CSP hash for the built-in HTTP error stylesheet.

Desktop copy actions should use the bounded Electron clipboard bridge exposed by
preload instead of relying on sandboxed renderer clipboard permissions. Browser
clipboard fallbacks are acceptable only for renderer-only development.
Local destructive actions such as uninstalling an agent, disconnecting a tenant,
or clearing local data should use product modal components with explicit impact
copy and success/failure feedback. Native browser dialogs (`alert`, `confirm`,
`prompt`) are not acceptable for shipped desktop UX because they bypass the
design system and hide recovery context.
If the renderer is opened without the Electron desktop bridge, app routes should
show a designed bridge-unavailable diagnostic state instead of silently failing
or logging noisy console warnings. That state
is for renderer-only development; tenant-connected testing belongs in the
Electron window.

### Reset OpenAdminOS and uninstall (2026-11-19)

On macOS and Linux removing the app does not remove its data, so a
reinstall restored tenant access with no sign-in (tester finding, 18 Nov,
macOS). Settings > Data has
**Reset OpenAdminOS**: a product modal with the data folder, what is removed and
what stays (the enterprise application and admin consent in each tenant, the IT
`policy.json`, exports, and models already in Ollama's own store), and the typed phrase `RESET OPENADMINOS`, checked again
in the main process. The impact list scrolls and the buttons stay in view at
the smallest window height; a refusal from the main process is shown in full.
Mockup: `docs/mockups/34-local-reset.html`.

- **Two phases.** The request refuses while a confirmed write run is applying
  (also a cancelled one, or one whose organization was disconnected, while
  its apply has not settled; tracked in memory, not in run history), while
  any other run is running or queued, or a cancelled or disconnected run's
  work has not settled (a run can send through a connector after its
  approval), while a confirmation, a run start, a Nova send or a report
  delivery pass is in flight. After the request no run starts, Nova sends
  nothing more and deliveries are skipped. From the request
  on, runs (including gateway, Splashtop and rollback plans), Nova sends,
  WhatsApp test sends and report deliveries are refused by the reset flag,
  which a refused request lifts; a schedule that meets it waits and records
  no failure. Only after the marker is written are connector approvals
  declined ("Nothing was sent") and every organization closed the way
  Disconnect closes one, so a refused request never declines an approval or
  stops work; the shutdown waits for leased work within its bound, and from then on refuses new confirmations
  until the restart. It writes `local-reset-pending.json` into the data folder
  first; the rename is the commit point (if it fails, nothing changed and the
  modal says so; a failed folder flush after it is only logged). It then turns off the OS
  scheduler and the menu bar login item (installed builds), stops the gateway
  and MCP servers and drains every organization's work with a bounded wait
  (the SQLite databases stay open until the process exits), and relaunches.
- **Local index model download.** Reset cancels the app's Ollama model check
  or download when the reset marker is committed. If the reset is cancelled,
  a later automatic install can start a fresh download. On exit the app stops
  the download once any updater handling of the quit request has finished.
- **No sign-out before the restart** (decided in review round 22; the brief
  listed it as a phase 1 step). Signing out rewrites the token caches in
  place, and that rewrite cannot be bound to the folder the reset was
  accepted for: a folder swapped in between the check and the write would
  have its caches rewritten. The token files are removed by the launch wipe
  before anything can read them, and from the marker on no organization
  starts new work, so the sign-ins are not used again either way. From the
  start of the checks until the restart, a missing `state.json` is never
  created (the normal first launch rule is off; reads fall back to the state
  the process last knew), and closing and draining organizations uses that
  in-memory state, not the file. From the marker's rename (before its
  folder flush is awaited) every state write is refused when it runs, and
  again before its own rename and each Windows retry of it ("Nothing was saved"), a write queued before
  that included, before any audit record: an atomic write would put this
  process's state over whatever folder is at the path now. Before the
  marker writes go on as usual, so a refused reset loses nothing. The
  SQLite stores write through handles opened on the original files. The restart puts the sandbox flag in the
  environment back to how the launch found it, so the setting removed with
  `state.json` does not come back as the next launch's default.
- **Linux binds the marker to the device too** (review round 26). A Btrfs
  snapshot restored as the home keeps every folder's inode and birth time,
  so on Linux the device number must also match; a mismatch, for example a
  Btrfs device number that changed with a reboot while a reset was
  incomplete, stops it with nothing removed and the usual way out (remove
  the marker, reset again).
- **Accepted limit: a write already running when the reset commits**
  (raised in review round 26, declined; the reviewer withdrew it in round
  27). A state or token cache write that
  started before the reset request, if the data folder is replaced within
  the milliseconds it runs, lands in the replacement (a state write checks
  the commit again right before its rename, so the window is that rename;
  a token cache write keeps its full duration). That exposure is the
  running app's own, with or without a reset; draining writes before the
  marker would only move the window to writes started before the drain.
  What the reset guarantees: nothing it does, and no state write that
  starts after the marker, reaches a folder swapped in.
- **Accepted limit: a folder replaced during one removal** (raised in review
  round 23, declined). The folder's identity is checked before every
  top-level removal and before every write, but a recursive removal and the
  marker's file creation resolve the path again while they run, and Node has
  no removal relative to an open folder handle. A process that replaces the
  data folder within those milliseconds could have one top level entry
  (which can be a whole folder tree) removed from the replacement. Only a process of the same account can do that, and it
  could remove those files itself; a restore that puts an OpenAdminOS
  profile back at the OpenAdminOS data path loses at most that one entry of
  a profile the admin asked to reset. Closing the window entirely would need
  native code; the per-entry check keeps it to one entry. Accepted by the
  reviewers in round 24.
- **Wipe at launch.** At the top of the main script, after the single-instance
  lock and before `whenReady`, so before Chromium reads Local State (the Windows
  safeStorage key) and before any store, session or safeStorage use: every entry
  of the data folder except `policy.json`, the marker and Chromium's lock files.
  The audit anchor and pending files go after everything else, the database
  included, so a database that could not be removed keeps its anchor. An
  entry that cannot be removed keeps the entries named after it (a locked
  `openadminos.db` keeps its `-wal` and `-shm`), so the next try finds an
  intact database; everything else still goes. On Windows an entry holding
  a read-only file with more than one hard link stays too, and is listed: a
  hard link shares its attributes, and removing a read-only file clears the
  attribute first, which would make a backup's copy writable (a folder that
  cannot be listed stays too, since its contents cannot be checked). The
  check can take seconds on redirected storage, so the data folder and the
  entry are checked again right after it, and the wipe stops if either was
  replaced meanwhile (an entry without inode or birth time counts as
  replaced). Cache folders outside the data folder get the same checks, as
  a warning: each one's identity is taken before its link, mount and
  hard-link checks and compared after the last, right before the removal.
  The data folder itself is checked again before every step outside it
  (inside the scheduler step right before the LaunchAgent bootout, the plist
  removal and the task deletion; each Keychain deletion attempt; the
  preferences; each cache folder), and the reset stops there, incomplete,
  if it was replaced or holds anything but the kept files again (its
  identity is checked before and after it is listed): a profile
  restored meanwhile, as a new folder or file by file into the same one,
  keeps its Keychain key, and the files that came back are listed. The same
  check runs once more after the last step, before the cleanup is recorded
  as done, so files that came back during it make the next try repeat all
  of it. A restore that lands between the last check and the `security`
  command itself remains (accepted, the same single operation limit). A
  cache folder's identity is compared last, after this check and the Linux
  mount check, right before its removal. From the commit on, the audit
  log's side files (anchor and pending file, written by path) are not
  written again, also not when it closes, and no expired rows are pruned
  (a prune must move the anchor with them); events kept only in memory go
  with the log the reset removes. A refused reset unfreezes them. The
  Microsoft token caches are held the same way from the commit: no write,
  no clear, and a read returns an empty cache without opening the file (a
  read that cannot decrypt would otherwise delete it), so a sign-in
  refresh that was waiting on the network when the reset started never
  writes or deletes a token file afterwards. The commit also seals the data
  folder for the rest of the process: every secret store (provider and
  connector secrets, Splashtop tokens, the Nova key, the token caches)
  neither reads a file (a decrypt failure would delete it), nor writes nor
  removes one, and each checks the seal again right before a write or a
  delete that follows an await. Every WhatsApp Web client of the process
  (also one a delivery created) stops at the commit and opens no socket
  again; its credential and key writes and its auth folder removals check
  the stop too. The other writers of the data folder check the seal right
  before their last write, rename or removal: the registry cache, downloaded
  agent manifests (no rollback once sealed), agent uninstall, the
  documentation index promotion and the saved window state. Work that
  reaches a network service and then writes there (WhatsApp Web status,
  login, disconnect, groups; Splashtop connect, test, rotate, disconnect;
  registry refresh; agent install, update, uninstall; documentation index
  install) is refused once a reset has started, and one under way holds the
  reset like a connector send; the background registry refresh skips while
  a reset is requested. Agent draft saves and self-training approvals,
  rejections and resets are gated the same way. A documentation index
  download is refused once a reset has started but does not hold one: the
  commit aborts it, and it stops by itself after 30 minutes.
  The reset commit and app quit also abort OpenAdminOS's Ollama index model
  pull. The dialog gives `ollama rm nomic-embed-text` for admins who want to
  remove the already downloaded model from Ollama.
- **Data folder guard** (review round 36). Beneath the writers' own checks,
  the commit wraps every path based change through Node's file system API
  in the main process (writes, appends, folders, removals, renames, copies,
  links, mode and time changes, opens for writing, write streams, in their
  promise, callback and sync forms, synced into ES module imports so that
  dependencies such as Baileys are covered): any path inside the data
  folder, as written or as the system resolves it through links, is refused
  with "OpenAdminOS is resetting and restarts in a moment. Nothing was
  saved." (`EROFS`; a write stream fails with that error), except the
  reset's own marker and its temporary files directly in the folder (by
  exact name and temporary file pattern), so the request can still add its
  warnings. No new hard link to a file inside can be made; a hard link that
  already exists outside the folder reaches the file without the guard
  seeing it (accepted, nothing in the app writes through one). A refused write nobody awaited is
  logged while the seal holds. Work that writes on its own (index downloads,
  WhatsApp Web) stops before the guard is installed. A writer that captured
  file system functions at load is not seen: electron-updater is the one
  known, so the updater stops for good at the commit, a channel switch does
  not start it again, and only a check already running can still write its
  staging id, which holds no tenant data. Changes through a
  handle opened earlier (SQLite, Chromium's own storage) are not paths and
  are left as they are; the process exits right after the shutdown. A
  refused reset lifts the guard. In the running app, the scheduler and the
  login item are turned off only while the data folder is still the one
  being reset; otherwise they stay on, with a warning; the retry of the
  login item after ready at the next launch runs only while the folder is
  still the one the wipe emptied and holds no `state.json`. The restart of
  this app's own Linux AppImage (`APPIMAGE`, with the running executable
  inside `APPDIR` as written or resolved) goes through a detached shell
  that starts the AppImage file once the old process has exited: the
  mount it runs from goes away with the old process, and Electron's
  relaunch helper runs with no_new_privs, under which the new AppImage
  could not mount itself. In extract-and-run the shell also waits for the
  AppImage runtime, the parent, which removes the extracted copy; a
  mounted runtime replaced itself with the app, so the parent there is the
  launcher and is not waited for. Each wait lasts a minute at most. When `APPDIR` is not
  a mount (extract-and-run, without working FUSE; the runtime strips that
  flag), the new process gets `APPIMAGE_EXTRACT_AND_RUN=1`. An AppImage
  that can no longer be started is logged, and the reset runs at the next
  launch. WhatsApp Web clients leave the connected
  and QR states when they stop, so a client resumed after a refused reset
  reconnects. The shutdown before the restart leaves the SQLite databases open:
  closing checkpoints the write-ahead log and deletes it by path; the
  process exit releases the handles and the next launch removes the files.
  On Linux the mount table is read again before every removal in the data
  folder and right before a cache folder's removal, so a bind mount added
  under either while the wipe runs is never removed through. On Windows the
  task's owner is looked up first and its definition read again before the
  delete, which runs only when that definition is unchanged and the data
  folder passes its check after that read; schtasks cannot delete on a
  condition, so another account replacing the shared task in the moment
  between that read and the delete remains (accepted; the per-user task
  name follow-up closes it). The guide's
  PowerShell script leaves files whose `LinkType` is `HardLink` for the same
  reason. Then,
  installed builds only: the Keychain item by exact service
  `OpenAdminOS Safe Storage` and account `OpenAdminOS`, searched only in the
  login keychain (`~/Library/Keychains/login.keychain-db`, where safeStorage
  creates it), so an item of that name in a keychain imported from another
  Mac is left alone; then each other keychain in the user's search list is
  looked up on its own (attributes only), and each one holding an item of
  that name gets its own warning with its path, for an admin whose default
  keychain is not the login keychain (the login keychain is recognized by
  file identity, however the list spells it), the LaunchAgent or
  scheduled task (checked to be gone afterwards), the electron-updater cache
  `@openadminosdesktop-updater`, and on macOS the Squirrel ShipIt cache, the
  bundle's Caches, HTTPStorages and saved state, and `defaults delete
  com.openadminos.desktop`. The marker records when that cleanup ran and goes
  last, so an interrupted wipe resumes at the next launch without repeating
  the Keychain step. External commands are bounded at 5 seconds each, below
  Chromium's wait for a second launch, except the Windows task list (15
  seconds), which reads every task; a wipe killed by a second launch resumes
  from the marker.
- **Marker bound to its folder.** The data folder's identity (device, inode
  and birth time) is taken when the request starts, before any check awaits;
  both marker writes go only to that same folder. At launch
  the wipe runs only when the folder still has that inode and birth time
  (on macOS and Windows the device number is not compared, since a reboot
  or remount can change it, except where no birth time is known; on Linux
  it must always match too, see "Linux binds the marker to the device too" above): a copy restored or roamed to
  another device carries the marker but not the identity, so it stops with
  nothing removed and asks for a fresh reset there. A birth time equal to
  the change time counts as unknown (Node reports the change time where
  statx is blocked), and a file system with neither inode nor birth time
  gets no marker at all. The launch right after a reset does not download
  the embedding model into the local runtime's store. The post-reset notice is kept in memory for that
  launch only; quitting before reading it loses its warnings (the log keeps
  them).
- **Folders above** the data folder or a cache are not checked (decided in
  review round 18, after round 17 had added it): whatever `~/Library`,
  `~/.config` or `%APPDATA%` resolve to, the OpenAdminOS folder at its real
  location is the one the app has used, and only its contents go, so a link
  or mount above it does not widen what is removed; checking them refused
  resets for people who link `~/.config` with a dotfile manager.
- **Links.** A data folder that is itself a link is refused at the request
  and never emptied at launch (it may point at a shared folder). The wipe
  removes links inside the folder without following them, token caches
  that are links or hard links included. The folder counts as a link when its path has `.` or `..` segments,
  when its real location is not its real parent plus its own name (so
  `link/` is caught too; compared by device and inode, so letter case does
  not matter; each marker write checks again, and the launch wipe checks
  the folder's identity and that it is not a link before every removal and
  write, the marker's temporary files included, and stops if it was swapped
  for another), when it or any folder inside it is on another device (a
  mounted volume or disk image; a folder that cannot be read counts too),
  or, on Linux, when a mount sits at or inside it (a bind mount; an
  unreadable mount table counts too). Cache folders outside the data folder
  are skipped with a warning on the same checks, on every platform. A
  `policy.json` that is a link at all, a folder or anything other than a
  plain file at that name, stops the
  reset at the request and at launch: a chain of links can always be built
  that a check cannot follow the way the system does, so the reset does not
  try to vouch for one. Only a plain marker file with a single
  link starts a wipe: anything else at that path (a link, a shared file, a
  folder) leaves the reset incomplete and nothing is removed. The reset-incomplete window runs from a fresh temporary
  profile without saved window state, removed on every way out (Quit, Try
  again, closing the window, process exit), so
  it never writes into the folder it could not reset; if that profile cannot
  be created, a native notice lists what is not finished and the launch
  stops, since no window can show yet (on Linux through zenity or kdialog).
  Chromium's own single-instance lock files are created in the data folder
  as on every launch of that profile; nothing else is written there.
- **Marker writes** go through a new temporary file with a random name,
  created exclusively (`wx`), so a link planted in a restored profile is never
  followed; the temporary file is removed when the rename fails.
- **Scheduler wakes.** A background scheduler launch never runs or resumes a
  reset: while a marker is pending, read before the lock and again under it,
  it exits at once without taking the lock (on macOS it is the
  LaunchAgent's own job, which the reset unloads) and the pre-lock scheduler
  repair is skipped. A request made from a window that a scheduler-started
  process shows does not unload its own LaunchAgent; the launch that wipes
  removes it. That process restarts through a detached shell outside the
  LaunchAgent's process group, which waits for it to exit and runs `open` on
  the app bundle, because launchd ends the group, Electron's relaunch helper
  included, with the job. On Windows the task name is the same for every
  account, so the reset removes the task only when its program lies under
  this account's profile (the default per-user install) and the account it
  runs as (`<Principal><UserId>`) is this one by name or SID (`whoami
  /user`); otherwise, also for a copy installed for all users or when either
  side is unknown, it leaves the task with a warning. Presence is read from
  the full task list, so a Task Scheduler error counts as unknown, never as
  absent. A per-user task name is a follow-up.
  The LaunchAgent is unloaded by its exact service
  label, never by path (a path can name other jobs), and only a plain file
  at the plist path is deleted. Removal is checked afterwards (`launchctl print` exit 113, a
  `schtasks /Query` that no longer finds the task), with every command bounded.
- **Kept names** are matched without regard to letter case, because macOS and
  Windows volumes read `Policy.json` through the path `policy.json`.
- **Failures.** A data folder entry that cannot be removed keeps the marker and
  opens **Reset did not finish** instead of the app (the paths with reasons,
  Try again relaunches, Show data folder, Quit); a background wake just exits.
  Leftovers outside the data folder that fail are warnings on the notice after
  the reset and are not retried, because a later retry could delete the new
  Keychain key. After a completed reset the app opens at first run with a
  dismissible notice.
- **Development builds** reset `OPENADMINOS_USER_DATA_DIR` when set, otherwise
  the default folder the installed app also uses (the modal names it). They use
  Chromium's mock keychain on macOS, so they never touch the Keychain item, and
  never touch the installed app's scheduler, login item or caches. The marker
  records which build asked (`build`): a development build leaves an installed
  build's reset alone (Reset did not finish, open the installed app), and an
  installed build finishes a development build's reset in the data folder only,
  with a warning. A marker that is not a complete reset request (version 1,
  a valid request time and a known build) never starts a wipe: the launch
  stops with nothing removed and says how to keep or reset the data.
- **Linux** keeps the safeStorage key in the desktop keyring; the reset does
  not remove keyring entries (the docs say how).
- **Windows uninstaller** (maintainer decision, 2026-11-23).
  `nsis.deleteAppDataOnUninstall` is `true`: uninstalling removes the
  uninstalling account's `%APPDATA%\OpenAdminOS`, including an IT
  `policy.json` placed there, which IT must deploy again after a reinstall.
  In electron-builder 26.15 this applies to assisted installers too and never
  to an update (the installer runs the old uninstaller with `--updated`); for
  an all-users install the uninstaller switches to the current account for
  this step, so it removes only that account's Roaming folder
  (`OpenAdminOS`, and `@openadminos\desktop` for the package name). The
  machine-wide policy (`%ProgramData%\OpenAdminOS\policy.json`) and other
  accounts' data are not touched. It does not remove the updater cache or the
  `OpenAdminOS Scheduler` task; Reset OpenAdminOS does. On macOS and Linux
  removing the app removes only the app, and the guide says so. User docs:
  Basics > Uninstall and reset.

### Code signing

The macOS release job applies a fail-closed workaround for app-builder-lib
26.15.3 before packaging. The dependency creates a random-password temporary
keychain but supplies certificate passwords to `set-key-partition-list`;
`scripts/patch-macos-signing.mjs` threads the keychain password separately while
preserving certificate import passwords. The helper rejects unknown versions or
source shapes. Remove it only after verifying an upstream correction. Signing,
notarization, and packaged-signature verification remain mandatory.

Release workflow dispatch must use the fully qualified `refs/tags/vX.Y.Z` ref.
A branch may have the same version name; an unqualified dispatch can select
that branch and skip tag-only signing/publication. Verify the workflow head
commit against the peeled release tag before treating it as a release build.

Required before public v1 release:
- **Windows:** Azure Artifact Signing (renamed from Trusted Signing in January 2026) under the validated identity `Ugurlabs UG (haftungsbeschränkt)`. The certificate is short-lived, issued and rotated by Microsoft, the private key never exists outside Microsoft's HSM, and CI holds only a revocable Entra service principal credential. Tagged releases build, sign, and publish an x64 NSIS `.exe` installer plus `latest.yml` for electron-updater. Maintainers may still request a manual AppX packaging-validation job for the deferred Microsoft Store path, but AppX files are not published as workflow artifacts or release assets. (The original v0.4.4-era pipeline used a DigiCert KeyLocker OV certificate, order #1504899298, valid to Aug 2027; it worked end to end and was replaced by Trusted Signing for faster SmartScreen reputation. It remains restorable from git history as a fallback.)
- **macOS:** Apple Developer Program ($99/yr), a Developer ID Application certificate for the app/DMG/ZIP, a Developer ID Installer certificate for the PKG, and notarization. Without notarization, Gatekeeper blocks the app.
- **Linux:** Release tags publish unsigned x64 artifacts as AppImage, `.deb`, and `.rpm`, plus `SHA256SUMS.txt` and a checksum section in the GitHub Release notes. Treat Linux support as current Ubuntu and other Debian-family systems, plus RHEL/Fedora-compatible desktop coverage, not "any distro" support. The `.deb` is also published into a signed static apt repository on GitHub Pages at `https://repo.openadminos.com/debian`; apt trust is repository-metadata signing, not per-file executable signing. The apt repository script validates `.deb` architecture from control metadata rather than Debian filename suffixes because Electron Builder release assets use `*-linux-amd64.deb` names. RPM repository/package signing remains deferred until OpenAdminOS operates an RPM repository. The v0.2.1 Linux backfill workflow checks out the v0.2.1 tag and patches only CI-local Linux package metadata before uploading artifacts to the existing release.
- Linux packages use `openadminos` as the executable and `com.openadminos.desktop.desktop` as the desktop-entry filename, with Electron Builder desktop-name synchronization enabled so GNOME/KDE window association matches the application ID.
- Packaged Linux desktop builds use Chromium software rendering by default and avoid VAAPI/GPU initialization. AppImages must tolerate Debian/Ubuntu VMs and desktops without working 3D acceleration; the main window also has a load/timeout reveal fallback so a missing `ready-to-show` event cannot leave the app invisible.
- Stable and nightly releases require the complete channel-specific asset set for every platform. Publish checks updater sizes and SHA-512 hashes against the update manifests, checks build-time SHA-256 hashes for the manifests, Linux packages, and stable macOS PKG, and uses `dpkg-deb` to read the `.deb` data archive. The stable apt job checks its copy of the `.deb` against the verified release checksum before signing repository metadata. Manual apt backfills check the downloaded stable `.deb` size and SHA-512 against that release's `latest-linux.yml` before building the repository.
- Total: ~$500-700/yr, owned by the OpenAdminOS UG entity.

#### Windows signing and distribution decisions

- The shipped Windows artifact is an NSIS `.exe` installer, not an AppX. An
  `.exe` installs from a downloaded file without Store enrollment or sideloading
  policy, and it is the only Windows target electron-updater can auto-update.
- The installer is per-user (`nsis.perMachine` false), so neither installing nor
  auto-updating prompts for elevation. Requiring local admin rights to update an
  admin tool is a bad trade.
- `win.signtoolOptions.signingHashAlgorithms` is pinned to `["sha256"]`.
  electron-builder's default of `["sha1", "sha256"]` invokes the sign hook once
  per algorithm, doubling signing operations, and a SHA-1 pass fails against a
  modern certificate.
- `win.signtoolOptions.publisherName` must equal the certificate subject
  common name exactly. electron-builder writes it into the packaged app's
  `app-update.yml`, and electron-updater verifies downloaded updates against
  it; when it is absent, verification is skipped silently. The release job
  asserts the Authenticode status and the signer common name after every build
  and fails with the actual subject on mismatch, so this can never degrade
  quietly.
- Bundled third-party Microsoft binaries (MXC SDK) keep their vendor
  Authenticode signature instead of being re-signed; the release job verifies
  those vendor signatures after every build.
- Trusted Signing is Microsoft's own public-trust program and establishes
  SmartScreen reputation faster than a conventional OV certificate, but a
  brand-new file hash can still prompt briefly. User-facing copy stays honest
  about that rather than implying a guaranteed clean first run.

The build pipeline treats signing as a first-class release step. Manual packaging validation may run without release secrets, but a tagged release fails closed before publishing when any Windows Trusted Signing credential, macOS signing/notarization secret, or Linux apt-repository private-key secret is absent. The Linux apt passphrase remains optional because the repository signing key may be unencrypted.
`auto-tag.yml` creates a new `vX.Y.Z` stable tag only on the current green `main` commit and only when `STABLE_RELEASE_APPROVED` exactly matches the root `package.json` version. It runs after successful push CI or by manual dispatch on `main` with successful CI for that commit. It dispatches `release.yml` with the Actions token using the tag name. If the approved tag already points to that commit and has no published release, Auto-tag dispatches Release again using the existing tag. Release checks the tag version, approval and dispatch actor before starting stable jobs. Tag pushes do not trigger Release. See [the release runbook](RELEASING.md) for approval and recovery.
Tagged releases build and publish the supported Windows x64 installer, macOS Apple Silicon, and Linux x64 packages. Windows AppX validation is an opt-in manual workflow job and is not a dependency of release publication.
Release prep must bump every OpenAdminOS-owned package manifest and matching lockfile metadata that carries the product release version, including desktop, runtime, connector packages, QA packages, and the marketing website package.
Release publishing must use the matching `CHANGELOG.md` section as the GitHub Release body and fail if that section is missing; generated PR summaries are not an acceptable fallback for release notes.
Release gates preserve upgrade identities from v0.3: `com.openadminos.desktop` and the GitHub update publisher for macOS, plus the `openadminos` package/executable and stable desktop identity for Linux. Automated compatibility coverage must also open legacy JSON and SQLite state, apply additive migrations, and prove tenant, run, agent, chat, and cache records survive before packaging.
When deliberately backfilling an existing release tag, release publishing may overwrite same-name GitHub Release assets so installers, updater metadata, and checksums can be replaced without inventing a new product version.

The macOS menu bar companion must be created during any interactive app launch, including the case where a hidden background scheduler process already owns the Electron single-instance lock and receives the visible launch through the `second-instance` path.

**Continue in app** moves a typed question into an empty new Chat draft.
When a hosted provider needs confirmation, **Review in app** offers the same
handoff. The host holds the question in memory and passes a single-use
reference in the route. Both windows must agree on the organization, tenant
connection, provider and model. Chat removes the reference, focuses the draft
and waits for Send and any required consent. The companion clears its input
only after Chat accepts the draft. Existing text, attachments and typing
during the transfer take priority.

---

### EU AI Act position (2026-10-31)

Public page: `docs/gitbook/trust/eu-ai-act.md` (docs.openadminos.com, Trust model section). The page is the project's assessment, not legal advice. Never market OpenAdminOS as "AI Act compliant", "AI Act ready", or certified.

- **Classification.** The desktop app is an AI system under Regulation (EU) 2024/1689, released under MIT. The Article 2(12) open-source exclusion does not apply to systems that fall under Article 50, and the app does (it interacts with people and generates text), so the project does not rely on the exclusion. Its stated intended purpose (IT administration of the admin's own Microsoft 365 tenants) is not an Annex III use. As a non-high-risk system, the project works to Article 50 transparency and Article 4 AI literacy.
- **Intended purpose is a product boundary.** The nearest high-risk category is Annex III point 4 (employment: monitoring or evaluating workers' performance or behaviour, or preparing hiring, promotion, termination, or task-allocation decisions). The public registry does not accept agents with that purpose, nor emotion recognition, biometric categorisation, or social scoring. Account-security and configuration work (for example Entra risky users, directory change audits, sign-in failure analysis) stays in scope, and the docs say its outputs must not be used to evaluate individual workers. The public page also tells deployers that repurposing the app for an Annex III use can make them the provider under Article 25. The rule lives in `CONTRIBUTING.md` and the Registry trust page, and maintainers apply it in review.
- **Transparency mapping.** The top bar data boundary (provider, model, local or hosted) is intended to meet Article 50(1) AI-interaction disclosure. Run reports from **Copy report** record provider and model. Article 50(2) marking (decided 2026-10-31: a small note is enough): plaintext and Markdown run reports end with "This report includes AI-generated text, produced in OpenAdminOS with <provider> (<model>)." Runs without a provider (deterministic baseline rollbacks) get no note. JSON export is unchanged because it already carries `providerId` and `model`. Single Chat answers copied to the clipboard carry no note.
- **OpenAdmin models.** The Commission's GPAI guidelines treat modification compute above one third of the original training compute as an indicative criterion for a modifier becoming a model provider. Fine-tunes stay several orders of magnitude below it, so the project does not expect to be the general-purpose model provider. Model cards and the public SFT dataset are kept anyway.
- **Model developers** (Anthropic, OpenAI, Google, or the publisher of a local model) are the general-purpose model providers. Hosting or relay services such as GitHub Copilot and Azure OpenAI carry their own terms. **Deployers** (organisations using the app) keep their own obligations, such as Article 4 AI literacy.
- **Re-assess when:** the Act or its guidance changes, the app is distributed on different terms, the registry accepts a new category of agent that evaluates people, or model training changes materially. Timeline note: the Digital Omnibus on AI (reported as Regulation (EU) 2026/1744, in force 27 July 2026, per secondary sources) moved stand-alone high-risk obligations to 2 December 2027 and left Article 50 at 2 August 2026, with a reported grace period for Article 50(2) marking to 2 December 2026. Verify against EUR-Lex before relying on these dates.

## 2a. Services

Decided 2026-11-04. OpenAdminOS connects Microsoft 365 by service, starting with Intune, Entra and Defender, all read through Microsoft Graph. Exchange, Teams and SharePoint are planned and documented only.

- **Registry.** `packages/agent-sdk/src/services.ts` is the only source for services, parts, scopes, the reason for each scope, its audience and delegated permission ID, the cache resources each part feeds, Chat example questions, least-privilege roles and licences. The connect dialog, Settings, the setup scripts, the `requiredResourceAccess` snippet, Chat and cache gating, agent gating, registry QA and the generated docs (`docs/gitbook/generated/reference/permissions-by-service.md`, `generated/services/*.md`) all read it. Permission IDs are the ones verified with Lokka on 2026-11-04 (`tasks/todo.md`, "Lokka verification") and pinned by a test.
- **Parts.** A service is split into parts; a part is the smallest set of scopes granted or added on its own (`intune.people`, `intune.devices`, `intune.apps`, `entra.people`, `entra.devices`, `entra.apps`, `entra.access`, `entra.policies`, `entra.signins`, `defender.incidents`, `defender.score`). Parts may share scopes, such as `User.Read.All` in `intune.people` and `entra.people`; requests deduplicate them, and the picker shows a part whose scopes another selected part already requests as included. A part is on only when every one of its scopes is granted. A service is connected when all of its parts are on, partial when some are, and not connected when none are. Planned parts (`defender.hunting`, `ThreatHunting.Read.All`) are never requested.
- **Baseline.** Sign-in requests exactly `openid`, `profile`, `offline_access` and `User.Read`. Each service adds its own scopes. `Directory.Read.All` is in no service and is requested only when an agent that declares it runs. Write scopes are run-time only, listed per service as agent-only scopes.
- **Qualified scopes.** Stored grants carry their audience, for example `graph:User.Read.All`, so services on other audiences can be added later. Bare entries from earlier versions are migrated on read. `TenantRecord.grantedScopes` holds only scopes Microsoft returned in a token; declared scopes are never merged in after a run. A tenant without recorded grants keeps the all-defaults behaviour until its next sign-in.
- **Shared app.** The connect dialog requires at least one service and preselects none, except when Chat's not-connected card opens it with the parts the question needs (2026-11-09). Intune-only consent requests the baseline plus the Intune part scopes and nothing else. Add access in Settings, Tenants, or from a not-connected state, consents one service's scopes and merges them with the existing grants.
- **Own registration.** Sign-in requests `https://graph.microsoft.com/.default` plus `offline_access`, and the granted set comes from the token (MSAL's returned scopes, or the access token's `scp` claim when only `.default` is listed). There is no picker; the services follow the grants. A missing part shows its exact permissions, a script that adds them to the existing app ID (keeping every existing entry and extending the tenant-wide grant), a `requiredResourceAccess` snippet to merge, and Check again, which forces a new token and reports when nothing changed. The create script works per service.
- **Tenant checks.** Add access, Check again, Retry license check and every background license probe run as one operation per tenant, with a cancel and a five minute deadline that also bound token cache reads. Connect is not one of them: it has its own sign-in controller and cancel, and after it saves the new connection it stops any operation still running for the tenant's previous connection, then starts the background license probe as an operation on the new one. A token that arrives after a cancel or the deadline is not used. Grants are saved as soon as the token is verified, and a cancel never rolls them back. The license check is a separate step that only changes the Entra tier, licenses and `tierProbeWarning`; a failed, cancelled or expired check keeps the stored tier and licenses and saves the warning. Its commit point is inside the write queue, after the read and right before the write: a cancel before it saves nothing new, and a cancel after it is ignored so the check reports what it saved. `TenantRecord.connectionId` changes on every connect; a save from another connection fails with "This tenant was reconnected while the check ran. Run the check again.", and a stopped operation or an older license check saves nothing. Progress and Cancel come from the host, so every view that shows the tenant shows them.
- **Gating.** Chat names a missing service or part ("Defender is not connected for this tenant. Add it in Settings, Tenants.") without a Graph call. Cache refresh skips resources of services that are not connected. Agents declare `services` in the manifest (schema, SDK types and the `services-cover-scopes` QA check); an agent cannot run while one of its services is not connected, and a missing part of a connected service is consented when a manual run starts. Agents and the Marketplace show service chips and filter by service. Routes that need a service show a designed not-connected panel with an Add action.
- **Vendor services.** Services outside Microsoft 365 are not in this registry: they have no Graph scopes and connect per organization with their own credentials. Splashtop is the first built (2026-11-09, see "Splashtop: support assistant and Open API connection"); its module is `packages/agent-sdk/src/splashtop.ts`.
- **Planned services.** Exchange, Teams and SharePoint are documented on `docs/gitbook/services/planned.md` with no dates. Parts of their admin surface need service-specific APIs with their own token audience, which the qualified scope model allows.


**Decisions (owner, 2026-11-04).** These were open questions during the build and are now settled:
- The connect dialog preselects no service. Exception (2026-11-09): Chat's not-connected card preselects the parts its question needs, with the app choice still open.
- `Organization.Read.All` sits in the people parts of both Intune and Entra.
- `Device.Read.All` is listed in both `intune.devices` and `entra.devices`.
- Secure Score sits under Defender.
- Planned services appear only in the docs.
- `offboarding-agent` declares Intune only.
- `tenant-change-audit` declares Entra only.

## 3. Design system

### Calm identity foundation (2026-10-23)

The approved identity uses the lowercase `oa` ligature in ink `#1F1D1A` and
paper `#FAF9F6` across every desktop surface, packaged icon, installer artwork,
and public website brand asset. `docs/brand/oa-mark.svg` is the vector reference;
`docs/mockups/28-logo-explorations.html` records the approved concept A study.

Desktop appearance defaults to the System preference for new installs. Settings
> Appearance offers System, Light, Dark, and Midnight. System resolves to Light
or Dark from the operating system and updates the renderer and native window
chrome when that preference changes. Midnight remains an explicit dark theme.
The preference stays on the device, is synchronized across renderer windows,
and emits no telemetry. Saved `graphite` and `dark` values map to Dark;
`off-white`, `sand`, and `light` map to Light; `midnight` remains Midnight.
Unknown old values safely fall back to System. The public website offers a
header theme toggle that switches between Light and Dark, so every click
changes what is shown; choosing the theme the operating system already uses
clears the stored choice and the site follows the system again. All toggle
instances read `data-theme` on `<html>`, so they stay in sync (other tabs via
the storage event). The choice is stored in `localStorage` on the device (no
cookie) and applied by an inline script before first paint, and without
JavaScript the site follows `prefers-color-scheme`. Colors are `light-dark()`
tokens keyed off `data-theme` on `<html>`; Lightning CSS (inside Tailwind v4)
compiles them to plain-color variable toggles, so browsers without native
`light-dark()` support still get the palette. It uses the same warm paper Light and graphite
Dark palettes, ink-colored primary actions, Newsreader for headlines and Geist
for the interface (self-hosted through `@fontsource-variable`, no runtime font
requests), sentence case, and the `oa` mark with a Newsreader "OpenAdminOS"
wordmark. Inverted ink bands re-scope the same tokens. Color is reserved for
meaning: focus, local (success) versus hosted (warning), read versus write, and
destructive red in the write-confirmation illustration.
Semantic success, warning, danger, information, and reasoning colors remain
separate from the brand accent. Destructive approval uses danger; typed
confirmation and tenant/provider trust behavior are unchanged.

### Colour meaning, DeviceTile and motion (2026-11-09, PR #174)

Colour means one thing each. Green means it stays on this device. Amber means
it leaves this device: a hosted provider's prompts line and where line, words
sent to a reference host, hosted voice. Missing access is neutral and dashed,
never amber: a service that is not connected is a dashed `ServiceMark`
(`data-off`), a missing service or part is a dashed chip ("Defender, not
connected", "Sign-in logs, not granted"), and "Partial" reads "4 of 6 parts"
with a hollow dot. The one other amber use is an operational warning with its
fix (background runs off). A view has one filled button, and it is the next
step: in the run review that is the blocker's fix, and Start run stays a
disabled secondary while blocked.

`DeviceTile` (`apps/desktop/src/components/DeviceTile.tsx`) draws this device in
every reach figure: the accent fill with the `oa` mark in `--color-on-accent`,
at 104 px (`xl`, radius 28, the first launch scan), 72 px (`lg`, radius 20, the
Connections reach map) and 40 px (`sm`, radius 12, rows and the stacked map).
Reach lines are 1.25 px `--color-text-faint`, incoming solid and outgoing
dashed 3/4; a missing service uses `--color-border`; only the line carrying
prompts to a hosted provider is `--color-warning`.

Motion tokens name the values the app already uses: `--ease-out`
(0.2, 0.8, 0.2, 1), `--ease-in-out` (0.65, 0, 0.35, 1), `--ease-spring`
(0.34, 1.36, 0.64, 1), and `--dur-fast` 140 ms, `--dur-state` 240 ms,
`--dur-enter` 420 ms. Reduced motion keeps the global 0.01 ms rule, and every
orchestrated sequence renders its final state directly.

### Tokens

`apps/desktop/src/styles/globals.css` is the production source of truth for the
three resolved themes. All shared controls, navigation, dialogs, page layouts, and custom voice
and companion surfaces consume these tokens. The Agent Team illustration is
neutral, while activity and attention indicators retain semantic color.

`web/src/styles/globals.css` is the production source of truth for the public
website palette. Its `brand-*` tokens mirror the desktop Light values
(`#FAF9F6` page, `#1F1D1A` ink, `#5C5852` and `#6F6A63` muted text) and switch
to the desktop Dark values (`#17191D` page, `#F4F5F7` ink) under
`prefers-color-scheme: dark`. Focus rings use the desktop focus blue. Shared
class strings for buttons, eyebrows, and section titles live in `web/src/app/ui.ts`.

- Light: warm paper surfaces with ink actions.
- Dark: neutral graphite surfaces with paper actions.
- Midnight: cool navy surfaces with a pale blue action color.
- System is the new-install preference and resolves live to Light or Dark.
- Body, metadata, placeholder, and semantic text meet 4.5:1 contrast against
  their supported surfaces in every theme, verified by automated tests.
- The light accessibility tokens use `#6F6A63` for readable muted text,
  `#3A7246` for success, and `#895A05` for warning. These are the minimum
  corrections from the visual reference needed to preserve 4.5:1 contrast.
- Radii are 8px small, 10px medium, 14px large, and 18px for dialogs. Quiet
  status badges are 22px high with a 6px radius.
- The sidebar is 268px wide and collapses fully to zero. Its 52px top row owns
  the sidebar toggle, while the persistent 52px top bar exposes the toggle and
  New chat whenever the sidebar is collapsed. Shared page padding is 24px
  vertically and 32px horizontally.
- The top bar always keeps the organization switcher (the active organization or "No organization") and data boundary visible.
  Page titles occupy its center and route-specific actions sit before the
  boundary chip on the right. Dialog and drawer scrims begin below this bar,
  except for Office fullscreen and presentation modes.
- On macOS, the sidebar top row and top bar are the title-bar drag surfaces and
  the traffic lights sit inside the 52px row. On Windows, the 52px title-bar
  overlay reserves the rightmost 140px for system buttons. Linux keeps its
  native frame and does not add drag regions.

Regenerate raster brand assets with `node scripts/generate-brand-assets.mjs`.
The macOS multi-resolution installer TIFF additionally uses `tiffutil`, as
explained in `apps/desktop/build/README.md`.

### Typography

- **UI:** locally bundled Geist Variable with system UI fallbacks
- **Reading:** locally bundled Newsreader Variable with Iowan Old Style,
  Charter, Georgia, and serif fallbacks
- **Code:** locally bundled Geist Mono Variable with system monospace fallbacks
- Scale: `text-xs` 12/18px, `text-sm` 13/19.5px, `text-base` 14/21px,
  `text-md` 16/24px, `text-lg` 24/32px, `text-answer` 17.5px at 1.65 line
  height, and `text-display` 34/42px. Arbitrary small UI sizes are not used.
- Base size: 14px at 1.5 line height
- Weights are limited to 400, 500, and 600.
- Monospace is limited to code, Graph paths, identifiers, device names in
  tables, model IDs, request or JSON previews, and typed confirmation phrases.
- Uppercase is limited to data such as typed confirmation phrases and Entra
  tier codes. Table headers, eyebrows, and section labels use sentence case
  without wide tracking.
- Letter-spacing: 0

### Interaction and information hierarchy

- A view has at most one filled primary action. Secondary actions use neutral or
  ghost buttons, icon buttons with tooltips, or an overflow menu.
- Repeated collections of more than three similar records use `DataTable` or
  divided row lists, not card grids.
- URL-addressable record details open in the shared right-side `Drawer`. Runs are
  the exception: every run opens on a full run page, and write confirmation
  remains a focused page.
- Sections use one surface with hairline dividers. Nested bordered or ringed cards
  are avoided.

### Density principle

Closer to portal/IDE density than to consumer-app density. Compare to:
- ✓ Linear, Vercel dashboard, GitHub
- ✗ Notion, Stripe (too airy for this audience)

### Components used across screens

These are visible in the mockups and need to be built as proper React components:

- **Sidebar nav** with a collapsible icon rail
- **Status strip** fixed at the bottom of every main screen, with three compact
  cells for tenant, provider and data boundary, and active runs
- **Data tables and divided row lists** for agent libraries, runs, changes, and other repeated records
- **Drawer** for URL-addressable agent, connector, and change details
- **Run timeline** (stepped pipeline visualization)
- **Run status card** (run page): status headline, segmented step progress, tenant / provider / model / tokens / cost facts, and the data-location line
- **Activity feed** with two modes: plain language / raw logs
- **Reasoning block** (purple-accented, for streaming LLM thoughts)
- **Tabs** (Activity / Logs / Reasoning pattern)
- **Badge and StatusDot** for status, mode, and compatibility indicators
- **SegmentedControl** for compact modes and filters; underline Tabs remain for in-page views
- **Toggle switches**
- **Modal overlay** for focused transient tasks such as active runs and setup
- **Mac-style traffic light titlebar** (Windows controls equivalent on Win)

### Trust messaging consistency

The status strip and Chat composer explain where model processing happens. With a local model and no enabled public reference, the strip says "tenant data and prompts stay here" on wide windows. The note remains in the accessible name at narrower widths. With No organization and no public references, Chat privacy details say "Local model. No organization. Questions and answers stay on this device." The first-run model scan describes local prompts and responses. When a hosted model is selected, the derived trust state names its destination everywhere. When public references are enabled, show their query destinations even with a local model. Connections lists update checks, registry refresh, docs index and install counts under App traffic and links to the network calls reference.

Text requests to hosted models redact tenant identifiers by default. Settings >
Privacy > Redaction controls application-wide categories and an organization-level
hosted switch. On-device text models use the same categories only when the
local-model setting is enabled. Hosted requests always remove recognized
secrets, including when organization redaction is off. Write confirmation
continues to show the values that the admin will approve. Model output is
restored before a template uses it to build the write plan.

Detection uses structured fields, the local tenant cache, and patterns for
common identifier formats. Pseudonyms stay stable in a Chat thread and are
stored locally. Answers restore known values on this device. Chat can show
the prompt and system text handed to the adapter and the local pseudonym key.
The inspector keeps up to 256,000 characters and 50 calls per answer.
Enabled categories are checked again before dispatch. If the check finds a
known sensitive value or matching pattern, the model request is blocked. Chat
marks the answer as failed. The error names the provider when known and explains
how to rephrase the request, use a local model, or review the redaction category.
With Users enabled, the device also looks for uncached full names in prompt
and system text. It uses capitalization, nearby words, punctuation and a list
of common admin terms. It recognizes some multi-part names, initials, accents,
apostrophes and hyphens. It maps matched names back to the original text
when pasting Unicode spaces, invisible marks, tabs, HTML entities or URL
query values. Learning a name respects line boundaries. Tab-separated cells
that each contain a full name get separate pseudonyms. A given name and
surname in adjacent cells can still match as a pair, including compound
names and tab-separated rows in typed Nova requests. The detector checks
individual cells, adjacent pairs and longer sequences, including a display
name beside its given name and surname. It reads complete quoted JSON
exports and follows up to two nested JSON fields when learning names.
Ambiguous columns can be grouped into one name or leave parts unmatched.
Known full names and group names can span a line break or contain extra
whitespace.
Only the matching span is replaced. Matches use the same local USER pseudonyms
as cached names. This heuristic can mistake labels for people and miss names,
especially in incomplete JSON pasted by the user, single names, lowercase text
and scripts without case. The final check cannot catch names that no rule
recognizes.

Posture is visible by default. Enabling posture redaction withholds covered
structured values, including individual `isMfaRegistered` and `isMfaCapable`
flags, passwordless capability, self-service password reset registration,
enablement and capability, and registered, enabled, targeted, ready, active
and preferred authentication methods. Boolean registration counts grouped
by true, false or null stay visible. A complete report pasted as a JSON
string receives the same field checks through up to two layers of quoting.
Generic flags such as `isRegistered` and `isCapable` require registration report
context. Withheld values stay out of the restoration map. Aggregate counts and
plain-language descriptions of a person's status can still reach the model.
Withholding these fields limits questions the model can answer about posture.
The scripts category replaces recognized script bodies with a hash, byte
count and line count.

IT can force organization redaction on with `redaction.forceOn`, set individual
`redaction.categories` switches, and force `redaction.localModels` on or off.

Ollama can list local and cloud models from the same on-device server. Cloud
tags ending in `-cloud` or `:cloud`, and aliases with remote metadata in
`/api/tags`, are hosted. The status strip, Chat, and run review name Ollama
Cloud and disclose that prompts are processed on ollama.com. Chat uses the
same confirmation rules as other hosted models. Chat remembers consent for
Ollama Cloud and an off-device Ollama server separately. The host checks the
destination on each hosted Chat send, and decisions saved before this
distinction require confirmation again. A mixed Ollama installation
defaults to a local model when no model is pinned. An on-device rerun can
use only a listed model that runs on this device, and setup and review show
a recovery message when none is available.

When an agent schedule is enabled or its model is reviewed, the host records
the provider, model, endpoint fingerprint and Ollama Cloud status. Existing
schedules record their current destination on first load and keep their
enabled state. If the destination is hosted or cannot be identified, the
schedule waits for someone to review it before the first automatic run.
The scheduler checks the saved destination at admission and
reads Ollama model aliases again before an automatic run. A changed or
unverifiable local destination pauses the schedule and records why on its
card and in run history. Reviewing the current model on the schedule card
resumes interval schedules after one full interval and calendar schedules at their next future slot. A past one-time date must be changed before resuming.

The cost cell follows the same pattern: green `$0.00 local` for local providers, real cost numbers for hosted.

---

## 4. UX decisions (locked)

These were debated and decided. Don't relitigate without explicit reason.

| Decision | Choice | Rationale |
|---|---|---|
| Live run view | Full run page at `/runs/:id`, shared with finished runs | Progress, the streaming report, and the result read in one place without a modal or side drawer narrowing them; changed on 2026-11-03 from a modal overlay at the maintainer's request |
| Write-mode agent confirmation | Always pause for diff, every time | Trust requires no exceptions |
| Activity stream default | Plain language with raw-log toggle | Admins want comprehension first, debug detail on demand |
| Default LLM provider | Ollama (local) | Trust positioning starts with the default |
| Registry install counts | On | Settings > Privacy can disable them individually or with Automatic network requests |
| Update model for agents | Pin by default, explicit upgrade | Avoids surprise behavior changes mid-shift |
| Tenant scope expiry behavior | Block all agent runs until re-auth | No partial-trust states |
| Multi-tenant switcher | Color-coded, search-first, scope-guarded | MSPs may manage 100+ tenants |
| Failed write agent recovery | Show diff of partial state, suggest manual review | Never auto-rollback |
| Scheduled background runs | Per-user OS scheduler after tenant sign-in | Agents never run without a tenant; macOS uses LaunchAgent, Windows uses Task Scheduler |
| Run notifications | Manual runs notify only when app is not focused; scheduled runs follow per-agent notification preferences | Admins get background completion/failure visibility without duplicating visible manual-run state |

**Intune RBAC audit.** The read-only auditor and Intune Chat share a deterministic engine for destructive device action access and indirect administrative paths. The report supports server and Tier-0 targets, distinguishes MDE-only devices, and shows possible permission merging, activity and Multi Admin Approval coverage. PIM uses separately selected read consent and the report lists missing or capped evidence. Graph skills require at least one scope. Only script agents can declare a skill with optional scopes alone. The collector reads individual role assignments to resolve their role definitions and caps relationship reads at 600 with four concurrent requests. It reads auto-assignments for each custom scope tag, includes their target groups in the audit, and reports failed assignment reads as coverage gaps. It reads device scope tags separately for up to 1,000 devices, prioritizing an explicitly selected device, Tier-0 candidates and known server candidates. Unread tags make tag-scoped access an upper bound and leave tag-based server classification unevaluated. The audit reports possible deployment reach when an assignment filter is present and only applies definite exclusions. The model summarizes counts. Hardening recommendations carry stable IDs and open the hardener settings with the selected step prefilled.

**Intune RBAC hardening.** The verified bundled MXC hardener creates custom roles, scoped role assignments, scope tags with device-group auto-assignment, and Multi Admin Approval policies. The beta scope-tag assign action targets direct security group membership using `groupAssignmentTarget` with `groupId`. It uses the auditor's blueprints and collector. The host independently rebuilds the plan using current tenant reads and explicit settings, checks manifest operations and write limits, requires typed confirmation and separate RBAC write consent, and verifies the plan again before apply. Device actions and Scripts approval policies need two distinct enabled human approvers across the selected groups because requesters cannot approve their own requests. Every Roles policy group needs two enabled direct human members who are tenant-wide Intune Administrators or whose approver group is assigned an Intune role that grants Approval for Multi Admin Approval with Default scope tag access. Global Administrators and break-glass principals are protected. Existing names are skipped, and each attempted change has its own outcome. Scoped permissions, Allow unlicensed admins, and approval requests remain manual. The hardener's confirmation is deterministic. The model summarizes only counts in the run log. Only scripts with an explicit bundled host policy can submit a write plan.

The hardener manifest defaults to planning the unassigned Server Operations (No Wipe) role only. The runtime keeps saved empty settings when it overlays saved settings on manifest defaults. The hardener treats a blank `steps` value as its default step.

Agent settings may declare labeled `options` or a directory `picker` for Entra groups, Entra users, or Intune scope tags. Multiple selections remain comma-separated strings. Fields may declare `showWhen` or `requiredWhen` to match one or more values of another setting. A hidden field retains its saved value. Directory results stay local to the settings surface, with reads limited to permissions already declared by the agent and consented in the active organization.

Verified host agents can register a read-only settings check. Configure runs it on Save, and the run review runs it automatically before Start. A settings refusal points to the relevant field. Saving remains available with a visible warning when tenant reads cannot complete. Suggestions require an explicit selection. The hardener defaults approval policies to Windows 10 and later, including previously saved blank platforms. Write agents use **Prepare changes** as the primary action and **Dry run** as the secondary action. The write confirmation rules still govern every applied plan.

**Intune RBAC hardener undo.** Live applies record each created object's Graph ID, kind (`role`, `assignment`, `scopeTag`, `scopeTagAssignment`, or `approvalPolicy`), `displayName`, and created properties in the run result. Older runs without IDs cannot be undone and direct admins to **Tenant administration** in Intune for manual removal.
**Undo changes** opens the standard run review before starting a new hardener run in the original organization. The host supplies `undoRunId`, which is unavailable in Configure. The run rereads objects from Microsoft Graph and plans DELETE actions in reverse dependency order, starting with approval policies, then role assignments, then custom roles. Scope tags and their auto-assignments are left in place for manual review because profiles, apps, and scripts can use them.
It lists why each missing, changed, or in-use object was skipped and pauses for destructive review with `DELETE N RBAC OBJECTS`. The host revalidates the plan before any deletion.
If a removal returns HTTP 202 Accepted or an approval request, the run records **Pending approval in Intune**. If the object is already gone when the removal runs, the outcome is **Already removed**. Undo stops before confirmation when no objects qualify for removal.

An interactive launch, including Finder activation during a scheduler wake,
waits for startup recovery and IPC registration. Concurrent launches share a
single main window. On a storage failure, the app identifies
the affected file, gives recovery steps and exits without resetting the profile.
An unattended scheduler wake logs the failure and exits without a dialog.
Clicking a notification opens the saved run, including after a window closes or
reloads. A deleted run shows the missing-run state.

macOS notification caveat: Electron 42 uses Apple's `UNNotification` framework. Native notifications require a code-signed app bundle on macOS; unsigned `electron .` dev runs can fail to deliver notifications even when `launchd` successfully runs the scheduler. The app must listen for native notification `failed` events so this is visible during development. Production verification must be done from the signed/notarized DMG.

---

## 4a. UX simplification (v0.4)

v0.3 shipped with ten sidebar destinations and two equally-weighted primary paradigms (Agents and Chat). A fresh install presented the surface area of a mature product with no guided path. These decisions reduce day-one complexity without removing capability.

### Front door: Chat

Chat is the primary paradigm. "Ask a question about your tenant in plain language" requires zero new vocabulary from a Microsoft admin. Agents are the packaged, repeatable form of the same work and get suggested *from* chat when a question matches an installed agent's domain. Agents remain a first-class nav item; they are no longer the default landing surface.

Agent suggestions are computed once, by the host matcher, and persist on the
assistant message. The matcher scores stemmed question terms against installed
agent name/slug (weighted double) and description/category, adds category and
write-intent signals, and requires real lexical evidence: a name/slug term or
at least two matched terms. Write agents are suggested only when the question
carries write intent, and their category must match the inferred question
category. Cards render from the persisted suggestions only (the renderer runs
no second matcher), show a read/write badge and the required scopes while
collapsed, and can be dismissed per message. The probe table from the Chat
audit runs as a maintained test against the shipped agent registry.

### Navigation (locked for the enterprise redesign)

The shell sidebar presents these primary actions and destinations in this order:

| Item | Route or action | Contains |
|---|---|---|
| New chat | `/chat` | Starts a new tenant Q&A conversation |
| Search | Command palette | Commands, conversations, agents, and Settings targets |
| Agent Team | `/office` | Persistent teammates, assignments, evidence review, conversations, and the Office and List views |
| Agents | `/agents` | Installed agents, schedules, and agent details |
| Marketplace | `/marketplace` | Registry agents and MCP servers to install (added 2026-11-03, replaces the Hub tab) |
| Connections | `/connections` | The active organization's reach map, services, public references, result connectors, organizations and saved app registrations (added 2026-11-08, replaces Settings, Tenants and Settings, Connectors) |
| Runs | `/runs` | Run history, approvals, and external proposals |
| Changes | `/changes` | Tenant timeline, baselines, comparison, all-tenant drift status (formerly Fleet), and data freshness |

Pinned conversations, Workspaces, and grouped recent conversations follow the
primary navigation. Settings, Connections, Voice, Keyboard shortcuts, and About and
updates live in the tenant-aware account menu at the bottom of the sidebar.
Every actionable item in this menu has a matching 12px decorative icon, with
consistent spacing before its label.
Conversation and workspace state is shared by the shell and Chat so first-send
pending insertion, search, reload reconciliation, rename, pin, export, move,
and delete behavior is identical from either surface.

**Organization ownership in Chat and Runs.** An unassigned conversation can
join the first organization it is continued in only if it has no recorded
tenant evidence. Check the full history on read and again when binding it
inside the database transaction, including legacy source rows, tool results
and linked runs. If ownership is uncertain, keep the original history in
place and ask the admin to start a new conversation. Show a neutral title,
omit the transcript from search, and disable its composer. Check completed
tool calls in storage even when they have no visible trace. Refuse both
workspace linking and workspace creation from an unverified conversation.
Mask its title on existing links, in exports and on a workspace that still
uses the copied title. Leave separately edited workspace titles intact.
When deleting a chat or clearing history, save any necessary masking in the
same transaction, before the evidence disappears. Keep titles for verified
and documentation-only chats. Links whose original chats were already deleted
retain their saved titles because their ownership can no longer be checked.

Runs opens on the active organization. With no organization selected it
shows unassigned runs. The header names the displayed scope. The Filter menu
can explicitly include all organizations or select one without switching
the active organization. Keep the global review count and offer a way to
open all outstanding reviews. Links from the cross-organization recent runs
list and failure shortcuts explicitly select all organizations. A broader
view never grants approval rights.

Marketplace shows listing filters above an expandable Spotlight. Connections
starts with a summary of data destinations in short or narrow windows, with
the full map available on demand. Agents keeps batch actions in Schedules
when schedules exist. In the Team briefing, arrow keys switch between Needs
review and Finding history. The decision filter applies only to Needs review,
and search applies only to findings. A dialog handles Escape as soon as it
appears. If a menu opened it, keyboard focus settles inside the dialog.

**Conversation search (2026-12-31).** The shell and command palette reload
on active organization changes. Local SQLite search returns the latest
matching message per verified single-organization conversation, with its
date, a redacted excerpt and an anchor. One-use evidence and other
protected messages use a generic preview. Opening a match rechecks
ownership and focuses the exact message. Search results stay out of model
history. Multi-organization chats have title lookup only.

**Updated 2026-10-24:** Pin, rename, export, and move
refresh the sidebar in place. Deleting a non-active conversation also stays on
the current route; deleting the open conversation returns to `/chat`. Workspace
create requests are one-shot events and cannot reopen the dialog on a later
visit. If connected tenants remain but none is active, the top-bar tenant
control opens the tenant menu so the admin can select one or connect another.

**Updated 2026-10-23:** Agent Team stays a top-level destination; Runs stays a
daily page; Workspaces live in the sidebar and Chat; Connectors and Data stay in
Settings; Nova moves to the account menu; the top-bar boundary chip is always
present for local, hosted, and unconfigured states.

Workspaces live in the Chat left panel and remain reachable from the command
palette. Legacy `/workspaces` and `/workspaces/:workspaceId` URLs redirect to
the corresponding Chat panel and detail routes. Agent Team is the `/office`
destination, and persona selection remains addressable with `?persona=<id>`.
Installed agents and Hub share the Agents Library section;
schedule filtering and controls live there and in each agent drawer. Legacy
`/agents/office` and `/agents/team/:personaId` URLs redirect to `/office`, while
`/hub`, `/agents/hub`, and `/agents/schedules` redirect into Agents query filters.
Cache lives in Settings and Connectors live in Connections (2026-11-08);
legacy `/cache` and `/connectors` URLs redirect there,
including connector drawer deep links. `/fleet` redirects to the all-tenant
Changes scope at `/changes?scope=all`, and `/activity` redirects to `/runs`.

| Legacy route | Current location |
|---|---|
| `/activity` | `/runs` |
| `/agents/office` | `/office`, preserving query and hash state |
| `/agents/team/:personaId` | `/office?persona=:personaId` |
| `/hub`, `/agents/hub` | `/agents?source=hub` |
| `/agents/schedules` | `/agents?filter=scheduled` |
| `/cache` | `/settings/data` |
| `/connectors`, `/connectors/:connectorId` | `/connections`, with the connector drawer preserved |
| `/settings/tenants`, `/settings/connectors`, `/settings?section=tenants` or `connectors` | `/connections`, keeping `?connector=` (2026-11-08) |
| `/fleet` | `/changes?scope=all` |
| `/workspaces`, `/workspaces/:workspaceId` | Chat's Workspaces panel or `/chat/workspaces/:workspaceId` |

Runs contains conditional Needs review and Running sections followed by a
filterable History table. `/runs/:id` opens awaiting-confirmation and dry-run
work on a focused confirmation page, and every other run (queued, running, and
terminal) on a full run page in one centered column: a status card with a live
headline, segmented step progress, run facts and the data-location line, then
failure recovery, the live step timeline, the report, result data, and
collapsible run details. Each new confirmation starts at the heading so the
organization, write warning and risk assessment precede the actions and typed
phrase. The confirmation controls wrap to the available content width.
The Runs breadcrumb restores the History filters and carries free-text search
in local navigation state, keeping it out of the URL. History links can prefilter by
`?agent=<slug>`, `?status=failed|review`, and `?tenant=<id>`.

Removed from navigation:
- **Home**: its checklist duplicated Chat onboarding, its recent work duplicated run history, and its trust card duplicated the persistent shell boundary. `/` redirects to `/chat`.
- **Report issue**: available in Settings → About and contextual failure recovery, not as permanent primary navigation.

### First run and contextual activation (updated 2026-10-26)

**Decided 2026-11-08: model first, services as connections. Organizations, Connections, agent service needs, schedule ownership and the manual-run preflight are built (PR #174, merged 2026-11-09); the first run with Connect Microsoft 365, Chat without an organization, reference suggestions and the hosted no-organization confirmation are built in PR #175, which also removes pilot mode.** Design reference: `docs/mockups/32-connections-first-run.html`. Where this block disagrees with other rules in this SPEC, this block is the target and those rules describe the shipped app until the implementation lands. Known conflicts: §2a (the connect dialog preselects no service), the Chat rules in §2 that Chat does not run without an active tenant and that the hosted-send acknowledgement is bound to a tenant and provider pair, the first-launch welcome and automatic setup dialog below, and the guided first run in §5. Resolved by the built part: the navigation table in §4a (Connections is in the sidebar), the manual-run preflight in §5, the schedule rules under pilot mode below, and hard constraint 3 in `CLAUDE.md` and `AGENTS.md`.

A fresh install offered three ways forward: sign in to Microsoft, use sample data, or skip into an app that could not answer anything. Since the Marketplace, Chat can answer from public reference servers that need no sign-in, and Microsoft 365 is one service among several an admin runs (SPEC §1 already calls the product service-agnostic). The first run follows that.

- **First launch (built 2026-11-09, scope change from the maintainer the same day).** No welcome screen and no setup dialog that opens on its own. A fresh install (the state file did not exist at launch, recorded as `firstRunScan: "pending"`) first shows one full-window model scan, before anything else and once: every provider check runs in parallel in the main process (`electron/model-scan.ts`, built on the existing provider checks) with a 2.5 second timeout each, and each result streams to the window over IPC as it resolves: found with detail, not found, or could not check with Retry (10 seconds, or 45 seconds for Windows AI), never a gap. Checks are Ollama (installed from local files, running on its loopback port, models, OpenAdmin 8B pulled), LM Studio (installed, server, loaded models; ready only with a loaded model), Apple Intelligence on macOS, Windows AI package and local model readiness on Windows, Claude Code and Codex (installed, signed in), GitHub Copilot CLI (installed only: its full probe starts an RPC server and lists models from GitHub, so the scan reads `copilot --version` and the sign-in is checked when the admin selects it), Gemini CLI (installed; it shows "sign-in not confirmed" until a Test, because its sign-in is only known after a request) and Azure OpenAI (saved configuration). What runs is pinned by a test: `--version` for every CLI, plus `claude auth status --text` and `codex login status`. Those status commands may check the sign-in with the vendor, and the screen says so; no prompt and no model call is ever sent. An Ollama or LM Studio endpoint off the device is not contacted ("Endpoint outside this device"). The 2.5 second timeout covers a whole check and aborts it, which stops its requests and kills its CLI process with everything a wrapper script started: its own process group on macOS and Linux, also after the wrapper exited; on Windows `taskkill /T` ends the tree while the wrapper runs, but a child left behind by a wrapper that already exited is not reached (a Job Object would close that; not used yet). A check that fails (an HTTP error, unreadable model capabilities, a CLI that errors) is could not check, not a negative result. One scan runs at a time: a second request shares the running one, and progress carries a scan id so the window ignores an older run. While the scan is pending, app state loads without provider detection, so the first screen never waits for, or contacts, anything outside the bounded scan, and no provider test prompt is sent. Leaving the scan (Continue, Open chat) runs no discovery: from the moment any scan, Retry or Start is asked for, Scan again in a completed profile included, provider listing serves the scan results for the rest of the session (a read that overlaps the scan detects nothing; a check that timed out or was refused is served as could not check with its reason), a provider is checked in full only when the admin selects or tests it or saves its settings (a Gemini Test checks Gemini again afterwards, because its sign-in is only known from a request), and Refresh providers in Settings checks all of them again (round 3 review, 2026-11-09). A failed check (an HTTP failure, a failed Apple helper, Azure settings that cannot be read) is could not check with its reason for every provider. Retry gives the HTTP checks its longer budget. A local server stopped after an earlier check reads as not running: a reused keep-alive socket that was closed is retried once on a new connection. The outcome names the model Chat will use: the saved model when it is installed, otherwise the provider default, and OpenAdmin 8B only when no model was chosen. The closing line lists what ran and names a refused off-device endpoint as not contacted. The scan is one orchestrated sequence of about two and a half seconds (redesigned 2026-11-09): this device in the centre and each tool a node on an orbit; rings radiate and a sweep turns while checks run; nodes resolve one by one, found ones draw a link to the device (green when prompts stay local, amber when they would leave it) and not-found ones recede; at the settle the result rises in as one choice of what answers in Chat (design round below). Escape, Skip scan or a click settles at once; reduced motion shows the settled state; the check list beside it is the screen reader source and announces each result. Ollama or LM Studio installed but not running gets Start (the Ollama app on macOS or `ollama serve`, or `lms server start`, detached, only for an endpoint on this device), which waits up to 12 seconds and then runs a fresh scan (Start runs in the scan queue, so it never returns a scan from before the runtime answered, and a second window's Start finds the runtime up and spawns nothing); it spawns through the shared CLI launcher (no console window on Windows, `.exe` before a `.cmd` launcher), and a failure names the command to run by hand, or, when LM Studio is installed without its `lms` command, says to start the server in LM Studio. The outcome follows the provider rules: a ready local provider is selected for an admin who never chose one, preferring OpenAdmin 8B when it is pulled and no model was chosen; when the admin chose another provider, a ready local model is only offered ("ready on this device, not selected") and nothing local is promised until they switch; Retry returns the whole scan, so a check that now succeeds changes the result; a signed-in hosted tool is offered with its residency line and needs one click if its model is usable. When the scan already knows the signed-in tool cannot use the IT-locked model, its choice says Unavailable with the policy reason and no Retry. When the first-run scan finds no usable model, the model step shows Ollama and LM Studio setup instructions using their existing download links. The Ollama instructions include the command to get OpenAdmin 8B, and the LM Studio instructions explain how to load a model and start its local server. Check again reruns the scan in place, and Continue without a model moves to the Microsoft 365 step. Opening the scan from Settings offers the provider settings shortcut when nothing is found. Settings, Providers has Scan again. After the scan the admin goes to Connect Microsoft 365 (below), then lands in Chat, where an inline model choice stays for anyone who continued without a model. That choice shows a provider whose check failed the way the scan does, local or hosted (a hosted CLI whose status request failed included): the state Could not check next to its reason and Retry, which checks only that provider again, the check selecting it runs but local only for Ollama, LM Studio and Lemonade while the scan's results are served, and keeps the other providers' results (Retry and Scan again in Chat never refresh every provider, so an endpoint outside this device that the scan did not contact is refused rather than contacted, and one set outside this device since is served as not contacted; Refresh providers in Settings still checks everything in full; a local model that is ready after a Retry follows the provider rules, so it is selected with the notice for an admin who never chose one; a failed Gemini request clears only after a Test, which the row says), writes a failed check under the row and announces the outcome, also when the provider is no longer offered. If a Retry, Scan again, Start or Use makes the active model ready and closes the choice, Chat announces readiness and focuses the composer, unless the admin already moved focus elsewhere. The row cannot be chosen until a check succeeds. An endpoint outside this device that the scan did not contact is served as off the device and not contacted, and Chat shows it as Not checked with its reason and no Retry, because Retry would contact it (added 2026-11-18, PR #204). A signed-in tool that a finished check rules out, such as a GitHub Copilot model set by IT that the account cannot use, shows as Unavailable with that reason and no Retry, never as Signed in, because the send path refuses it (PR #204 review round 9). Design reference: mockup 32, section B.
- Ollama, LM Studio and Lemonade model checks name the endpoint and give recovery for a refused connection, blocked port, DNS failure, unreachable network, interrupted connection, TLS failure, proxy failure, timeout or unreadable model list. A refusal on this device can show the runtime as not running. Other failures show Could not check with Retry in the model choice. For a blocked port, the message names the port and the runtime’s default. It names an environment override only when that override supplied the address. An unreadable model list includes the HTTP status.
- In both the first-run scan and Chat's model choice, an installed hosted CLI confirmed to be signed out stays visible and cannot be selected. The row shows terminal sign-in instructions, offers Copy sign-in command when a command is known, and checks again in place where a recheck can verify sign-in. Gemini CLI directs the admin to Test in Settings, Providers, after terminal sign-in. Copy feedback appears below the actions. If copying fails, the command stays selectable.

- **Design and enterprise round (decided by the maintainer, 2026-11-09; mockup 32 revision 2, sections A to E and L).** The scan runs as one 2.4 second sequence (device tile springs in, two rings, a conic sweep, nodes enter staggered and pop on resolve; reduced motion renders the end state) with a check list of one 32 px line per check and no buttons or technical targets while it runs. The result is one radio group of found options, local runtimes first and the first one that can answer or be started preselected; a hosted tool is never preselected and always says where prompts go; with only hosted tools found nothing is preselected and the button reads "Choose a model". One primary button follows the choice ("Continue" or "Start Ollama and continue" in guided setup, "Open Chat" or "Start Ollama and open Chat" on a standalone scan, "Use Claude Code", "Get OpenAdmin 8B" when Ollama has no model, whose row says "No model yet"), with a 12 px note under it; a failed start writes its reason under its row. The choice is mirrored in the orbit, and a found node selects its row. Continue without a model is a quiet link. The targets, commands and ledger sit in a "What ran" disclosure. On first run, Start stays primary for an installed, stopped runtime. A running Ollama or LM Studio without a model shows device recommendations and downloads in place. Setup choices without a local runtime show installation instructions. Both setup panels provide Check again in place of the Scan again link. Chat's model choice uses the same choice list (in Chat the start button reads "Start Ollama"). Settings, Providers and the scan read one installed answer for Ollama and LM Studio (`ProviderSummary.installed`, from local files), so both say "Installed, not running". The empty Chat states the destination once, in a 12 px line under the composer ("Prompts leave this device through Claude Code; location set by your account. Nothing is connected, so no tenant data is sent."; with a tenant "Prompts and tenant data leave this device through ..."), drops the "Answering with" line, and shows starters as two columns of plain rows ("Works now" and "Needs Intune" with a dashed service mark) and references as a divided list of two with a Marketplace link. The hosted send confirmation is inline above the composer: "Send this question through Claude Code?" (for a hosted API such as Azure OpenAI, "Send this question to Azure OpenAI?"), one sentence, Goes to (amber, with the location detail under it), What is sent, Stays here, a checkbox that names the model, "Send through Claude Code", Cancel and "Use a model on this device"; focus starts on the send button, Escape cancels and returns to the composer. The not-connected card leads with the dashed service mark, folds its permissions into "N read-only Microsoft Graph permissions", and orders its actions Connect, own registration, Ask an admin. Hosted data locations (second decision, 2026-11-09, replacing "Anthropic API · US" and "OpenAI API · US", which were wrong: Anthropic API inference defaults to global unless the workspace restricts it to the US, Azure OpenAI depends on the deployment type, and a CLI decides its own channel). `providerDataLocation` is the one source, with a short label for the scan rows, the status strip and the composer, and `providerDataLocationDetail` for tooltips, the hosted send confirmation and What ran: Claude Code "Claude Code · location set by your account" (detail: it sends prompts to Anthropic, or to Amazon Bedrock or Google Vertex if its settings select them; on Anthropic's API inference can run in any region by default, data at rest stays in the US, and a workspace can restrict inference to the US); Codex "Codex · location set by your account" (detail: OpenAI or the endpoint its configuration selects; processing follows the workspace's data residency setting); Azure OpenAI "Azure OpenAI · location set by your deployment type" (detail: Global in any Azure region, Data Zone within the US, EU or Asia Pacific, Standard within the resource's geography); "GitHub Copilot CLI · location not stated" and "Gemini CLI · location not stated" with no detail (labels name the tool, not the vendor API). For a CLI (Claude Code, Codex, GitHub Copilot CLI, Gemini CLI) the sentence names the way prompts leave ("Prompts leave this device through Claude Code; location set by your account"); for an API it names the place ("Prompts go to Azure OpenAI · location set by your deployment type"). Nova voice says its audio and prompts go to OpenAI and that processing follows the OpenAI workspace's data residency. PR #174 uses the same values. Since PR #174 merged, the scan and Connect Microsoft 365 use its `DeviceTile` and motion tokens, the active scope says organization ("No organization", "No organization is active, so no tenant data is sent"), the no-scope hosted acknowledgement is bound to no organization, provider names follow the scan (Claude Code, Codex, Apple Intelligence, GitHub Copilot CLI, Gemini CLI), and provider and model changes from the scan, Chat's model choice and Settings are recorded by #174's configuration audit (every state write is diffed, so these flows need no event code of their own).
- **Provider and service logos (maintainer decision, 2026-11-09, superseding the guideline-based limits of the same day).** Every provider and every Microsoft 365 service shows its real logo, taken unmodified from the vendor's official brand, press or icon files, with the vendor's light and dark variants where it publishes both; the maintainer accepts that a vendor may ask for removal. One `ProviderLogo` shows a provider in the scan orbit, the choice list (scan result and Chat) and Settings, Providers: Ollama, LM Studio, GitHub Copilot CLI and the OpenAI Blossom for Codex switch light and dark variants; the Claude spark, the Gemini mark (Google publishes it as PNG only), the Azure OpenAI service icon and Apple's Apple Intelligence icon (from developer.apple.com, which offers no separate download) are single files on both appearances. A file whose artwork carries its own clear space (the Blossom fills about half its canvas) is rendered larger so marks read at one optical size; no file is cropped. `ServiceMark` and `ServiceLogo` show Microsoft's Intune, Entra ID and Defender icons on the not-connected card, the Chat starters, the Connect Microsoft 365 step (rows, result and stage); a service that is not connected keeps its dashed tile with the icon unchanged inside. Microsoft publishes no Defender XDR icon in its downloads, so Defender shows the Defender for Cloud icon until one exists. Intune shows the icon Microsoft introduced in 2025 (maintainer request, 2026-11-10): Microsoft's Azure icon archive still holds the earlier design, so the file is the 256 px frame of the icon the Intune admin center serves at intune.microsoft.com, copied byte for byte. The neutral two-letter mark remains only for a provider or service OpenAdminOS does not know. A not-found node fades through its ring, surface and name, never by dimming a logo. Settings, About, the README License section and both NOTICE files carry: "Product names and logos are trademarks or registered trademarks of their respective owners. OpenAdminOS is not affiliated with, endorsed by, or sponsored by any of them." Owners, source URLs and retrieval dates are in `apps/desktop/src/assets/provider-logos/NOTICE.md` and `apps/desktop/src/assets/service-logos/NOTICE.md`, with how to request removal; the logos are not covered by the MIT license. The same logos are on PR #174's surfaces: the Connections reach map and service rows (`ProviderMark` for the model and voice rows), the organization switcher's services line, Agents need chips and the run review (provider logo by the model, service marks by Reads).
- **Reference and connector logos, and the reach map layout (2026-11-10, extends the logo decision above).** Every public reference host and every result connector shows its real logo in place of the two-letter mark: on the Connections reach map, the Public references rows, the suggested references in the empty Chat, and each connector's row and card under Results go to (the rows since 2026-11-10; a connector OpenAdminOS has no logo for shows two letters there too). `ReferenceMark` picks the file from the host or the connector name; a listing that names its own logo (the Splashtop references, 2026-11-10) is drawn by `ListingMark` from the listing and falls back to `ReferenceMark` otherwise. A host shows the icon of whoever runs its domain (microsoft.com, kqlsearch.com, intuneautomation.com, windowsforum.com, endoflife.ai) only when it is that domain or one of its subdomains, so a lookalike domain keeps its letters (a trailing dot on a fully qualified host is ignored); a host or connector OpenAdminOS does not know keeps its two letters. Result connectors (Microsoft Teams, Outlook, Slack, Discord, Signal, WhatsApp) use the owner's logo download where one exists (Slack, Discord, Signal, WhatsApp); Microsoft publishes no download of the current Teams and Outlook icons, so those are the icons in each product's web app manifest. Reference hosts publish no logo download, so each shows the icon its owner serves on its own site. Signal switches to its white file on dark surfaces; KQL Search and Splashtop keep a white tile in both themes. Known deviations, accepted under the decision above and confirmed by the maintainer on 2026-11-10: Signal asks for a 26 px minimum and the tiles show it at 13 to 20 px, Microsoft's trademark guidelines ask for a licence for product icons, and Meta offers the WhatsApp logo pack under its brand guidelines. The KQL Search icon stays at 48 px, the largest file its site serves. The redrawn connector icons from the Iconify set are removed. Reach map layout: the wide map is one centred block (services, a 128 px tile column, a column of at most 440 px for what leaves, 76 px gaps); the services sit next to the tile with names and states in columns; the model name follows its destination instead of sitting at the far edge; each line meets its row at the row's mark, runs level from the tile until it is past the caption under the tile and bends 35 percent of the way from the row, so no line crosses the caption however many rows there are; with many rows the fan tightens so the line ends stay on the tile edge. The stacked layout below 760 px is unchanged. Sources and owners are in `apps/desktop/src/assets/service-logos/NOTICE.md`.
- **Proxy and offline failures (enterprise, 2026-11-09).** A network failure on Microsoft sign-in, the Marketplace index, install and update checks, the local index model download and the scan's Start names the host that could not be reached and why (name not resolved, refused, timed out, closed, unreachable, an untrusted certificate that a proxy inspecting HTTPS can cause, proxy credentials), whether a proxy was in the path and the one step that fixes it (`electron/network-failure.ts`). OpenAdminOS's own requests connect directly; the device's system proxy, read through Electron, is named so an admin behind one knows the request did not use it. Ollama downloads models itself and uses the proxy in its own environment (`HTTPS_PROXY`). A runtime on this device is reached over loopback, with no proxy. The local index model download is no longer silent: its failure shows in Settings, Privacy until a download succeeds.
- **Chat without an organization (built 2026-11-09 as "no tenant").** Chat sends with a model and no organization. Docs questions are answered from the model, the local docs index and enabled public references. A tenant or mixed question gets the not-connected card instead of a setup dialog: the service and part it needs, the exact read permissions including the sign-in scopes, a Connect action named for the service (the connect dialog with that service and part preselected, app choice still open; a new exception to the no-preselection rule in §2a), Use our own app registration, and Ask an admin to approve (a message with the admin consent link; at least Cloud Application Administrator can grant delegated Graph consent). No Graph call is made, the question is kept, and after connecting the admin resumes explicitly. Empty-state starters are labeled Works now or Needs plus the service name. Service starters come from the service registry's `chatExamples`; Works now starters are a fixed list in the Chat copy until the reference catalog carries examples, and each is a request the keyword rules route as docs. Implementation notes (2026-11-09): the not-connected result is a structured `notConnected` field on the answer (reason, part ids, tenant) and the renderer builds the card from the registry; with a connected tenant missing a service the card offers Add with the existing access dialog. The admin consent link is the Microsoft identity platform admin consent endpoint (`/organizations/v2.0/adminconsent`, or the tenant ID when one is known) with the OpenAdminOS client ID and its only registered reply URL, `http://localhost` (checked with Graph on 2026-11-09). With nothing connected an explicit docs request (any request to write a query or script, also one that says "our" or "which", or one naming documentation with no tenant reference) stays docs without the model's classification, because a model tuned for tenant work labelled such requests tenant in a live check; a tenant tool call still upgrades it and meets the access block before any Graph request, and the loop prompt says that no tenant is connected. A conversation started without a tenant can be bound to the first tenant it is continued in only when its history has no recorded tenant evidence; one that belongs to a tenant, or whose answers used tenant data, cannot be continued without one.
- **Hosted model without an organization (built 2026-11-09).** A question blocked on the device before any model call (a tenant question decided by the keyword rules without the tool loop, a write request, a named agent) sends nothing and needs no confirmation; the renderer asks the host through a preview. A remembered no-organization decision is kept per provider and model, and the remember label names both. The acknowledgement carries the model the admin saw: the host refuses a no-organization acknowledgement for another model, and a tenant-bound one that names another model (round 2 review, 2026-11-09). The first hosted send with no organization pauses for confirmation like today's tenant-bound one. It names the provider, model and region, says that the question, the conversation and reference results leave the device, and that no tenant data is included. The acknowledgement is bound to "no organization" and the provider, and the host never accepts it for a send that includes tenant context; the first send in an organization asks again with today's tenant-bound confirmation.
- **Public references (built 2026-11-09).** The status strip names a hosted provider with who sets where it processes prompts ("Hosted · Claude Code · location set by your account", see the design round above); Copilot and Gemini say "location not stated". The same label appears in the with-tenant strip, boundary and send confirmation, and a provider without a known entry says "location not stated". With a local model and no reference the strip adds "tenant data and prompts stay here" on wide windows and in its accessible name. Empty Chat suggests no-sign-in MCP servers and names the hosts that can receive question words if enabled. The app installs each reference only when the admin chooses it. A hosted model sends prompts to its provider, and the strip names the destination. The install review and trust copy are unchanged. References are global, not per organization, because they receive no Graph or cache data; private details an admin types into a question can still reach them, which the existing disclosure states.
- **No sample data and Connect Microsoft 365 (maintainer decisions, 2026-11-09; they supersede parts of the 2026-11-01 pilot decision and the 2026-11-08 block).** First launch starts with the model scan and Connect Microsoft 365. The guided first agent and Result follow when the admin chooses to continue. There is no sample data: no entry point opens pilot mode (the scan link, Chat's model choice, the tenant switcher and Settings, Tenants no longer offer it), and pilot mode is removed entirely, with a one-time upgrade step (see the pilot mode block below, removed 2026-11-09). Connect Microsoft 365 uses the scan's stage: this device in the centre, Intune, Entra and Defender on the orbit, dashed until connected; a selected service gets a dashed link, a connected one turns solid and its link draws in. The admin picks services (none preselected; the checkboxes are the accessible source, a node also toggles) and sees the read-only Microsoft Graph permissions for the picked services, a permission two services share listed once, plus the four sign-in scopes when no tenant is connected. **Sign in with Microsoft** opens the existing connect dialog with the picked parts and the **OpenAdminOS app** preselected. This button is the only entry point that preselects the OpenAdminOS app. The separate **Use your own app registration** button beside it opens the dialog with the own registration chosen. Ask an admin to approve copies the consent request message with the admin consent link, and shows it to copy by hand when the clipboard refuses. Not now is a quiet link to Chat, where the not-connected card stays for tenant questions. The dialog closes after a successful connect from the step (`SetupOpenOptions.onConnected`), and the step shows the organization name, each connected service with its granted parts (a service granted only through shared scopes reads "partly"), the signed-in account and the enterprise application line, then Choose a first agent or Open Chat. Chat's starters then come from the connected services' examples, one "Ask about Intune" line per service. Proxy and offline failures on sign-in show the designed network message in the dialog and the step stays. The step is skipped when a tenant is already connected; it reopens from Connections (Connect Microsoft 365 with no organization, Set up Microsoft 365 in the page header with one) without the step indicator. Opened again with a tenant, it never starts a new sign-in: it adds the missing parts of the picked services to that tenant with its own account and app registration (Add access for the shared app, the extend script and Check again for an own registration, through the same dialog as Settings), lists only those parts' scopes, and builds Ask an admin to approve for that tenant and that client ID. A partly connected service (Entra after an Intune-only connect, through shared scopes) reads "Partly connected" and stays selectable for its missing parts. Finish later saves the current step. The step also stays reachable from Connections. Earlier versions could leave the scan for provider setup and record `firstRunMicrosoftStep: "pending"`. For those profiles, the step still shows once the active model is ready and the admin is outside Settings. The flag clears when the step is left or a tenant is connected another way. Chat's model choice uses the send path's readiness (`isProviderReady`): a runtime running without a model is offered with the scan's recovery (Get OpenAdmin 8B for Ollama; "Load a model in LM Studio, then scan again" with Scan again, which checks providers again in place). The hosted send confirmation shows the model in both variants, and the tenant-bound remember line names it ("Do not ask again for Contoso IT with Codex on gpt-5").
- **Guided first run (2026-12-14).** The indicator shows Model, Microsoft 365, First agent and Result at every width, with the active organization shown throughout. At the minimum desktop window size, the model choices scroll independently to keep the primary action visible. Connect Microsoft 365 keeps Finish later in the header, explains that an agent may ask for one more read permission and keeps Wrong organization and Open Chat. Not now goes to Chat and defers the first agent. The recommendation comes from the registry. Compliance overview is the default with Intune connected and User license overview with only Entra connected (§5b). A registry error offers Try again and Finish later. A report missing from the catalog is explicitly unavailable. If a saved selection is unavailable, the step selects another available report. Hosted model copy names the destination.
  - Install and review opens the normal run review. If scopes are missing, the Permissions dialog names the agent's required scopes and lists the full Microsoft request for their service parts together. It returns to the review after consent, where the admin explicitly chooses Start run. Hosted models require a separate send confirmation. A refused start keeps the review open with recovery. The result gives the available device or user count and offers Open Chat, Schedule this agent and Sign-in failure explainer when available. Model context limits, Graph access denial and throttling have distinct recovery actions.
  - Finish later stores the step and any selected report or run ID in the local state file. First agent, review and result checkpoints also store the organization ID. Empty Chat offers Resume first run for a checkpoint without an organization ID or one that matches the active organization. Resume reopens the step or the result without issuing another run. Continuing from a resumed Model step with No organization active opens Connect Microsoft 365, even if a tenant is already connected. Dismiss, organization removal and successful run completion clear the checkpoint. A completed result offers next actions and clears any remaining checkpoint on exit.
- **Organization.** The shell scope becomes an organization: the company the admin manages. It holds at most one Microsoft 365 tenant and one instance per other vendor service, is created by its first connection (named after the tenant display name or vendor instance, renamable), and keeps runs, conversations, cache, drift and vendor credentials separate, as tenants do today. Schedules are different today: they belong to the installed agent and run against whichever tenant is active. With organizations, each schedule belongs to one organization and never runs against another; at migration a schedule moves to the organization of the real tenant that was active, and the schedules surface says so. When no real tenant is active at migration (no tenant, or pilot mode alongside real tenants), schedules stay paused and unassigned until the admin assigns each one to an organization; they are never assigned to the sample organization. A manual run without an organization opens the same preflight, which names the services the agent needs instead of blocking on a tenant. The sample tenant becomes a labeled sample organization and is still removed after the first real connect, as below. "No organization" is a valid, visible state.
- **Connections page.** Its own sidebar item after Marketplace (decided 2026-11-08) at `/connections`, also opened from the organization chip. One page per organization; it replaces Settings, Tenants and Settings, Connectors, whose routes and the legacy `/connectors` redirects point here. It merges Settings, Tenants (service rows with Connected, Partial and Not connected) and Settings, Connectors (where results go). A reach map at the top shows services read into this device and outbound destinations for Chat and runs, built from the same lists as the status strip. It also lists app traffic, including when no organization is connected. Planned services still appear only in the docs. Design round (2026-11-09, mockup 32 revision 2 and `docs/mockups/32-connections-first-run-spec.md`, frames F and G): the page has two tabs, the active organization's connections and "Organizations", which holds the organizations on this device and the saved app registrations; the header has no Add organization button. The reach map is one surface around `DeviceTile lg` with computed connector lines, and stacks below 760 px of content width with `DeviceTile sm` and no lines. The Microsoft 365 line has a Manage menu (Permissions, Rename organization, Disconnect). With No organization the page is an empty state with Connect Microsoft 365 above the fold, then what leaves the device now. Disconnecting first stops the organization's running agents, cache refresh and Agent Team, then lists and deletes its local data (sign-in tokens, Graph cache and change history, run history, chats and workspaces, Agent Team data, multi-tenant chats and jobs that include it, deleted whole with the other organizations' results; configuration audit entries are kept), says which app registration and admin consent stay in the tenant (the shared OpenAdminOS enterprise application, or the admin's own registration by name and client ID) with the matching revoke steps, and says when No organization will be active afterwards. Decided 2026-11-09: disconnecting always deletes the local data, after an explicit check in the dialog. Each row of the Organizations tab also offers Disconnect, and Permissions in the Manage menu shows what this organization granted. Planned connectors are no longer listed under Results go to.
- **Organization switcher (design round 2026-11-09).** A 320 px menu: the most recently used organization first, a capped list that scrolls, a filter on name and domain from six organizations, neutral two-letter avatars with the services in words, No organization as a dashed tile, then Add organization and Manage connections (Leave pilot mode instead of a way in while a sample organization from earlier is active). Rows have no Disconnect; removal lives on Connections.
- **Agents, run review and Schedules (design round 2026-11-09, frames I, J, K).** Agent rows have no icon tile; meta reads as a sentence, needs are neutral chips with dashed ones for what is missing, and the action is the fix or Run; the usage forecast stays on the agent page. The run review shows one blocker block whose fix is the only filled button and the facts as a hairline definition list (organization, reads, model with where prompts go, permissions, changes). Use the access fix to review all missing service parts in one dialog, with the required parts selected. Schedules lead with the background runs warning and Turn on, then the one-time move note as plain text, and each row says how often, its organization, the next run and where results can go.
- **Agents.** Each agent shows the services it reads. The action names what is missing (Connect Defender, Add sign-in logs). An agent that calls no service API at all (no Graph or vendor scopes, not even the sign-in scopes, so `services: []` alone is not enough) runs without an organization and is labeled so.
- **Hard constraint 3** becomes: no agent reads or writes a service unless that service is connected in the active organization; the active organization, or "No organization", is shown at all times; if its context is ambiguous or expired, agents that need it cannot start. `CLAUDE.md` and `AGENTS.md` change with the implementation.
- **Services outside Microsoft.** Jamf Pro is the first: an API client ID and secret exchanged for a short-lived access token with OAuth client credentials at the Jamf Pro token endpoint; the secret is stored in the OS keychain like the API key method of the vendor MCP authentication design in `tasks/todo.md` (2026-11-03), the token stays in memory, and both are sent only to the declared Jamf host, read privileges only, and each part on only when a check proves its privileges. Google Workspace (#129) follows the same pattern with the admin's own OAuth sign-in.
- **Data model (decided 2026-11-09).** `TenantRecord` is not renamed: it stays the Microsoft 365 connection. `OrganizationRecord` (`packages/agent-sdk/src/organizations.ts`) sits above it with an id, a name, an optional `kind: "sample"` and `connections.microsoft365.tenantId`; each other vendor service adds one optional key to `connections` later. The active organization is the one that holds `activeTenantId`, so `activeTenantId` stays the single source and every store keyed by tenant id (runs, conversations, cache, drift, Agent Team, app registrations) is unchanged. An organization created by a tenant has the id `org-<tenantId>` and the tenant's `addedAt`, so reconciling is deterministic: `read()` validates and reconciles organizations on every read without writing, and `write()` reconciles again, so a removed tenant's organization and its schedule assignments never outlive it. A stored record is kept only when it is well formed and its tenant exists; a tenant claimed twice keeps the first; names are trimmed, collapsed and cut at 80 characters; the sample kind always follows the tenant. Reconnecting the same tenant reuses its organization. Removing an organization's last connection removes the organization. Renaming the sample organization is refused. Chat and the data boundary name a tenant by its organization (heading, composer, scope, answer headers, boundary tooltip) through `tenantsNamedByOrganization`, so a rename shows there at once (2026-11-11).
- **Schedule ownership (built 2026-11-09).** `AgentSchedule.organizationId` names the schedule's organization; absent means unassigned and paused. A new schedule takes the active organization, edits keep it, and the renderer cannot set it except with `assignAgentSchedule`, which refuses the sample organization. `fireDueSchedules` starts only schedules of the active organization, and `startRun` refuses a scheduled start whose organization is not active, so a switch between the two cannot run it elsewhere. A state file without an `organizations` list is migrated on read: every schedule moves to the organization of the real tenant that was active, or stays unassigned when none or the pilot tenant was active, and `organizationMigration` records the counts and reason for a dismissible notice on the schedules surfaces. A schedule whose organization is removed becomes unassigned. Run due now and Run all scheduled run only the active organization's schedules. Agent Team persona schedules keep their own tenant binding and are not part of this change.
- **Where reports may go (2026-11-09, review round 4).** One function decides whether a saved delivery rule sends a report, and the host uses it before sending while the reach map, Results go to and the run review use it to list destinations. Only the host's own refusals count as nothing sent: the rule is off, Teams or Outlook for a run with no organization, or no destination set (no channel, recipient, or Teams team and channel on the rule, and none saved as the default; updated in Muse round 5 for Teams and Outlook defaults). Two cases always count as may send: Discord, whose webhook is a secret the renderer cannot see, and declared connector steps, which can set their target at run time. A connector's health status is never one of them, because the host sends with saved credentials whatever the last test said, so the copy says reports can go there.
- **Where a hosted provider sends prompts (decided 2026-11-09, revised in the design round review).** The app cannot see the account, workspace or deployment settings that decide where prompts are processed, and the CLI decides the channel (Claude Code can use Amazon Bedrock or Google Vertex, Codex a configured endpoint). So one function, `providerDataLocation` in `apps/desktop/src/copy/trust.ts`, gives a short label that says who sets the location, and `providerDataLocationDetail` gives the vendor's documented default: "Claude Code · location set by your account" (Anthropic, or Bedrock or Vertex if its settings select them; on Anthropic's API inference can run in any region by default and data at rest stays in the US, and a workspace can restrict inference to the US), "Codex · location set by your account" (OpenAI or the configured endpoint; processing follows the workspace's data residency setting), "Azure OpenAI · location set by your deployment type" (Global any Azure region, Data Zone within the US, EU or Asia Pacific, Standard within the resource's geography), and "GitHub Copilot CLI · location not stated" and "Gemini CLI · location not stated" with no detail; an unknown provider reads "<name> · location not stated". `promptsGoTo` gives the sentence: the four CLIs read "Prompts leave this device through <CLI>; <who sets it>", and only Azure OpenAI reads "Prompts go to <label>". The status strip and composer use the label; tooltips, the reach map, the run review and the hosted confirmation also show the detail. No surface names a fixed region. PR #175 adopts the same values.
- **Service-free runs (built 2026-11-09).** `agentCallsNoServiceApi` is true only for a read agent with no scopes at all, no services, no connectors and no Graph operations. Only such an agent starts with no organization: manually, never from a schedule, Agent Team or a retry, with no tenant session and a Graph client that refuses every call. Teams and Outlook delivery of its report is skipped with a logged reason, because they post with an organization's sign-in.

**Guided first run decisions (maintainer, 2026-12-14)**

- Only **Sign in with Microsoft** on Connect Microsoft 365 opens the connect dialog with the **OpenAdminOS app** preselected. **Use your own app registration** remains a separate button beside it and preselects the own registration. Generic connect entry points leave neither app preselected. Service-part preselection rules are unchanged.
- **Prepare changes** is the primary action for write agents. It plans and pauses at the diff confirmation. Apply requires confirmation and, for destructive changes, the typed phrase. **Dry run** is secondary because running it first adds a second planning pass.
- The guided first agent is **Compliance overview** when Intune is connected or **User license overview** when only Entra is connected. These reports require no extra consent, run well on small local models and finish quickly. The result screen offers an investigator next (see §5b).


Chat is the first-run surface, and the full shell remains browsable without a tenant. A fresh install opens `/chat`; `/onboarding` is a compatibility redirect to `/chat`.

**v0.5 decision (2026-08-29):** a launch with zero connected tenants opens the shared setup dialog automatically (permissions review, then Microsoft sign-in, then provider selection when no provider is connected), so a fresh install starts guided instead of presenting an inert chat screen. The dialog is dismissible and auto-opens at most once per launch; a restored pending intent takes precedence; the menu-bar companion window and renderer-only development never auto-open. Once at least one tenant exists, setup returns to being purely contextual. Users can still dismiss the dialog and inspect Chat, Agents, Changes, and Settings, select a suggested question, and edit a local draft before granting tenant access. The empty-state heading, explanation, and suggested questions stay centered as one block immediately above the composer rather than floating in the middle of the transcript area.

**Removed 2026-11-09: pilot mode (superseded the 2026-11-01 production and pilot mode decision).** There is no sample data and no pilot mode: the sample tenant and organization, the fake Graph backend, prepared Chat prompts and answers, the pilot agents' prepared text, the banner, pilot routes and hidden-route pages, pilot copy, docs and capture shots are removed (PR #175). A one-time upgrade step at launch (`removeLegacySampleData`) removes a sample tenant left by an earlier version (`kind: "sample"` or id `openadminos-sample-tenant`) through the same removal as Disconnect, which deletes its runs, conversations, cache and organization and removes nothing at Microsoft, then shows "Sample data was removed. OpenAdminOS works with your own Microsoft 365 organization." once; it does nothing when no sample tenant is left. Bundled agents that pilot mode installed stay installed. A migration notice saved with "pilot-active" reads as no organization active. The rest of this block is the historical record of the 2026-11-01 decision. Historical: The auto-opened permissions dialog asked every new user for admin consent before they had seen anything work, and many Intune admins cannot grant consent or create app registrations. Customer conversations confirmed that requiring a tenant connection to get started makes people give up. The app therefore has two modes:

- **Production**: a connected tenant, any question, every agent, normal provider rules.
- **Pilot mode**: a built-in fictional tenant ("Contoso (pilot)"), no Microsoft sign-in, no AI provider, and a deliberately reduced feature set that is stated plainly. It is a guided tour, not a full simulation, so future agents and features never need pilot data.

**First launch.** Superseded 2026-11-09 by the model scan in the 2026-11-08 block above; the full-window welcome with Start in pilot mode and Connect your tenant is removed. Pilot mode has no entry point since 2026-11-09 (no sample data, above), and the own-registration choice is a card inside the connect dialog.

**App registration choice (decided 2026-11-03, updated 2026-12-14).** The shared connect dialog offers two option cards, **OpenAdminOS app** and **Your own app registration**. Generic entry points, including the tenant switcher, Settings, Tenants, Connections and every `requireTenant` gate, open with neither app preselected. Only **Sign in with Microsoft** on the Connect Microsoft 365 step preselects the **OpenAdminOS app**. The separate **Use your own app registration** button on that step and the corresponding action on Chat's not-connected card preselect the own registration. Connect on Chat's not-connected card preselects the named service parts and leaves the app choice open. Approve stays disabled with a visible reason until an app is chosen and, for an own registration, a valid client ID is entered. Each card states which app appears in Enterprise applications and sign-in logs, that no client secret is used, and that tokens are stored on the device only. After a successful connect with an own registration, the host remembers its client ID, optional directory ID, and optional label in `state.json` (no secrets, validated on read, deduped by client ID and directory, at most 20, most recent first). The dialog preselects the most recent one once the admin chooses Your own app registration, and Settings, Tenants lists them with Remove, which never affects connected tenants. Settings, Tenants and the tenant switcher show the registration each tenant uses; the pilot tenant shows none. Try again and Change sign-in options after a failed sign-in keep the attempted registration. Sign-in errors name the registration used and give specific fixes for AADSTS50011, AADSTS7000218, AADSTS700016, AADSTS50194, and AADSTS65001. Every MSAL use for a tenant, including scheduled Teams and Outlook delivery, resolves the client that connected that tenant. Client IDs are stored and compared in lower case (decided 2026-11-04): the MSAL client, its token cache file (`tokens.bin` for the OpenAdminOS client ID, `tokens-<client id>.bin` otherwise), and account cleanup all resolve through one lower-case partition. Records saved with another letter case are normalized on read; a token file named with another case is moved onto the canonical name, or, when the canonical file already exists separately, kept, read together with it, and cleaned only by removing the account, never by deleting the file.

**Pilot tenant.** Internally `TenantRecord.kind = "sample"` with fixed id `openadminos-sample-tenant` and `.invalid` addresses only. It is a real tenant scope for hard constraint 3, so every surface keeps its normal tenant checks. A local fake Graph backend serves a curated, deterministic dataset in a realistic company convention, with planted findings. Timestamps are relative to the moment of each request, and simulated writes are kept as an overlay until the pilot tenant is removed. Rules:

- No MSAL client, token, or browser sign-in is ever created for the pilot tenant. Removing it deletes its runs, conversations, and cache like any tenant and skips Microsoft account removal.
- A slim banner on every screen states the mode and offers Connect. The tenant switcher, answer scope lines, exports, and shared results are labeled.
- Navigation is reduced to Chat, Agents, Runs, and Settings. Agent Team, Changes, Workspaces, Connectors, Schedules, and Browse are hidden; opening one directly shows "Available in production" with a Connect action.
- **Chat** accepts prepared prompts only: six starters (devices, compliance, Conditional Access, users, apps, security), each with two follow-ups and, where relevant, a link to the matching pilot agent. Free text is disabled with an explanation, and the host rejects any other prompt for the pilot tenant. Each prepared answer is a short narrative plus a table, generated from templates over facts computed from the current pilot data, so numbers cannot drift. Pilot Chat never calls a model, even when a provider is configured, so the tour behaves the same on every machine.
- **Agents**: three are runnable: Find inactive devices (read), Conditional Access explainer (read), and Stale guest cleanup (write). Their model steps return prepared text built from the same computed facts, labeled as prepared, and run reports say no model was used. Every other agent, including future ones, is listed as available in production and refused on the pilot tenant.
- Stale guest cleanup keeps the full diff review, typed confirmation, risk review, and dry run. Confirmed changes apply to the pilot data only and the result says the change was simulated.
- Connecting a real tenant from pilot mode removes the pilot tenant after a successful connect and says so. Pilot mode cannot be opened again (no sample data, 2026-11-09).
- Agent schedules belong to an organization (2026-11-09, see the organization block above) and never run in the sample organization, so scheduled runs wait while pilot mode is active. The schedules surface says so and offers to switch back.
- The same applies when no organization is active: due schedules wait instead of recording a "No tenant connected" failure, and the schedules surface says so. A scheduled run that fails to start records the tenant it fired against, so removing that tenant (including the pilot tenant) removes it. Tenant-less scheduled failures saved by earlier versions are dropped when the state is read.

**Provider detection (production).** When the user has not chosen a provider and the default is not ready, the app selects a ready local provider automatically. A detected hosted provider (a signed-in Claude Code, Codex, or similar CLI) is only pre-selected in the provider step with its data-residency line, and needs one explicit click: a silent hosted default would send tenant data off the device.

**Connect flow wording (2026-10-26).** The permissions stage states that permissions are delegated: OpenAdminOS reads only what both the consented scopes and the signed-in admin's role allow, so Intune RBAC roles and scope tags still apply. The own-registration form says no client secret is used, so there is nothing secret to store on the device. After sign-in, the connected stage reports what now exists in the customer tenant in Entra terms: the enterprise application name, its application (client) ID, and the delegated permission count (default read scopes plus openid, profile, and offline_access), computed from the scope list rather than hard-coded. A custom registration reports its own client ID.

**Services replace permission areas (2026-11-04).** Admin teams are often siloed, so the connect flow requests only what the admin chooses. The permission areas of 2026-10-27 (all selected by default, a required "Users, groups, and directory" area that included `Directory.Read.All`, and areas that mixed services) are replaced by services and parts; see §2a. Chat and cache refreshes may re-authenticate an expired session, but an interactive request from those paths is refused when it would add scopes. Scheduled runs never open a sign-in.

The own-registration form generates a deterministic PowerShell script (Microsoft Graph PowerShell SDK, no LLM) for an administrator who can create app registrations, plus a message to send with it. The script explains each change, refuses to run when a Graph PowerShell module it uses is missing or the display name already exists, creates a single-tenant public client with the loopback redirect, resolves delegated permission IDs at run time, creates the service principal, grants tenant-wide consent for the chosen services (deleting the registration it created if either of those steps fails), and never creates a secret or certificate. A second script extends an existing registration (§2a). Separate app registrations per team or agent remain a later architecture change.

Setup opens only when an action needs tenant context: sending Chat, starting or rerunning an agent, opening tenant Changes from its empty state, refreshing tenant cache data, or explicitly choosing Connect tenant. The shared setup dialog follows this order:

1. Choose the app that signs in (OpenAdminOS app or your own app registration), then review grouped read-only Microsoft Graph permissions and their exact rationales. Generic entry points leave both options open. Only **Sign in with Microsoft** on Connect Microsoft 365 preselects the OpenAdminOS app. Explicit own-registration actions preselect the own registration.
2. Complete Microsoft sign-in in the system browser.
3. Pick or repair an LLM provider when the pending action needs one.
4. Review an explicit resume action. Nothing sends or runs automatically after sign-in.

Pending setup intent is safe session metadata only: action kind, local return route, conversation id, agent slug, validated resource kind, optional run pinning or scheduled batch mode, and creation time. Chat text remains in its separately namespaced per-conversation session draft record and is never copied into the pending-intent record. Pending intents expire after 30 minutes. Cancel clears the intent but preserves the Chat draft. Sign-in exposes cancel, a three-minute soft waiting state, and a five-minute host timeout; the local loopback listener closes on cancel or timeout.

The persistent top-bar tenant switcher is the canonical Connect tenant entry
point. Disconnecting the last tenant leaves the shell available and never
destroys unrelated provider, registry, or local draft state. Agents still
cannot run, Graph cache refreshes still cannot start, and Changes still cannot
load tenant data without an active tenant.

Answered chat question means the local chat store contains at least one completed assistant message. Empty draft conversations, failed responses, and stopped responses do not count.

North-star metric: time from install to first successful result, target under 5 minutes. Measured locally only (no telemetry: consistent with constraint 1).

### Glossary (naming decisions)

| Term | Status | Meaning |
|---|---|---|
| Chat | Nav label (was "Intune Chat") | Plain-language tenant Q&A. Internal ids keep `intune-chat`. |
| Agent Team | Nav label | Persistent personas, assignments, and evidence-linked briefings at `/office` |
| Agents | Nav label | Installed agents and the entry point for Hub, Schedules, and agent details |
| Runs | Nav label (replaces "Run history" and "Activity") | Review inbox, active progress, and searchable run history |
| Changes | Nav label | Tenant drift timeline, retained baselines, comparison, and an all-tenant scope (formerly Fleet) |
| Settings | Nav label | Provider, tenant, data, connector, gateway, appearance, privacy, and application configuration |
| Data | Settings section (contains the former Cache page) | Cache freshness, preload coverage, refresh scheduling, and local retention |
| Agent | Unchanged | Installable module with declared scopes and read/write mode |
| Hub | Library source inside Agents (was "Agent Hub" nav item) | Community agent store, selected as a Library mode |
| Schedules | Filter and columns inside Agents, plus an agent drawer section | Recurring and one-time agent runs and their latest outcome |
| Workspace | Chat panel and palette destination | Tenant-scoped evidence, notes, linked chats, runs, and local instructions; Workspaces live in Chat |
| Connector | Settings section and detail drawer | External integration with setup, permissions, testing, linking, and default-target controls; Connectors live in Settings |
| Organization | Concept | One company you manage; it contains connections to services |
| Connection | Concept | An organization's link to one service, such as its Microsoft 365 tenant |
| Service | Concept | A product an organization connects, such as Intune, Entra or Defender |
| Part | Concept | A piece of a service with its own scopes, such as Intune devices, that is added on its own |
| Tenant | Unchanged | Only the Microsoft 365 connection of an organization |
| No organization | Organization switcher state | No organization is active; only agents that call no service API can run |
| Public reference | Marketplace item | A public MCP server that Chat can consult, installed, enabled, disabled and removed in the Marketplace |
| Result connector | Connections, Results go to | Where run results are sent, such as Teams, Outlook or Slack |
| Provider | Unchanged | The model runtime or tool, named as admins know it: Claude Code, Codex, Apple Intelligence, Windows AI, Ollama, LM Studio, Lemonade, GitHub Copilot CLI, Gemini CLI, Azure OpenAI |
| Data location | Status strip and provider rows | Where a hosted provider sends prompts, from `providerDataLocation`, for example "Claude Code · location set by your account", with the documented default from `providerDataLocationDetail` |
| Theme | Appearance setting | Device-local System, Light, Dark, or Midnight preference shared by renderer windows and native chrome |

The scan, Chat's model choice, Settings, provider pickers, and the status strip use these provider status labels. A check's reason and recovery, model names, and the hosted data destination appear separately.
Settings uses neutral badges for Not checked and No model yet, and a danger badge for Could not check.

| Provider status | Meaning |
|---|---|
| Ready | The provider can answer with its current configuration. |
| Checking | A provider check is in progress. |
| Not checked | The provider has yet to be checked, or the scan skipped an off-device endpoint. |
| Not installed | The local runtime or hosted CLI was not found. |
| Installed, not running | The local runtime is installed and its server is stopped. |
| Installed, not signed in | The hosted CLI is installed and the check confirmed it is signed out. |
| Installed, sign-in not confirmed | The hosted CLI is installed and needs an explicit check to confirm sign-in. |
| No model yet | The local runtime is running and needs a usable model. |
| Not configured | The hosted deployment needs configuration. |
| Could not check | The check failed or timed out. The reason is shown when known. |
| Unavailable | The provider cannot run on this device or with its current settings. |
| Access denied | The account lacks access to the provider. |
| Update required | The installed tool needs a newer version. |

### Quality implementation decisions (locked for v0.4)

- Stable wording introduced by the v0.4 pass lives in typed copy modules. Trust messaging, Settings search entries, recoverable Chat errors, and agent display names have one derivation or formatting path rather than per-surface variants.
- The top bar is the canonical persistent tenant/provider/data-boundary surface.
  The boundary resolves to the strictest active boundary, so a hosted Nova voice
  session wins over a local global provider. Local Chat does not need a second
  long trust explanation; hosted and attached-context sends retain explicit
  boundary confirmation. Provider settings do not currently store hosted
  region metadata, so the shell states "Region not provided" rather than
  inventing one.
- `Mod+K`, `Mod+N`, `Mod+,`, and `Mod+Shift+S` are defined once and shared by
  visible labels and renderer handling. The last shortcut toggles the sidebar.
  The sidebar follows the window width until the user chooses a state. Only
  an explicit choice is saved. The skip link moves focus without changing the route.
  Selecting a Settings section again scrolls back to it. Settings search and the
  Command Palette both find Redaction and its masking keywords.
- Dialogs and drawers keep the tenant and boundary visible by starting their
  scrims below the 52px top bar. The Command Palette uses the same top offset,
  topmost-Escape model, dialog/combobox semantics, initial focus, focus trapping,
  and focus return. Escape never confirms an action. In the Changes timeline
  the URL selects the open entry from the active tenant. Close, Escape or Back
  dismisses the drawer in one action and preserves the timeline filters.
- Chat send/stream/stop/fail/retry behavior is an explicit tested state machine. A failed question remains available to Retry, and retry re-enters the same tenant, hosted-provider, and workspace-context checks.
- Slash commands select the longest matching installed agent name, case-insensitively, and require the full name followed by whitespace or the end of the input. Agent runs do not accept free-form arguments, so trailing text remains in the composer with a recovery notice instead of being discarded or run silently. Write agents still open their confirmation route.
- A pending hosted Chat confirmation covers the submitted question and its
  current context. Editing or clearing the draft cancels the confirmation and
  resets the “Do not ask again” checkbox. Changing the conversation, organization,
  provider, model, scope or attachments does the same. A late preview cannot
  reopen the confirmation or send the previous question. This also applies
  to multi-tenant checks. The final batch confirmation shows the reviewed
  question alongside the destination and tenant list.
- When redaction blocks a request, Chat and failed runs retain the full
  explanation of what was withheld, the destination and the recovery steps.
  Failed runs point to logs only when logs exist.
- Chat records where a partial answer ends, the failure kind and any notices
  separately from the error on streamed failures. Older history can still
  use the formatted text. Offering another model replaces only the provider
  error. A failed public search, cache notices and partial answers remain
  visible. Chat scrolls the recovery details into view above any results table
  without moving keyboard focus.
- Conversation drafts use per-conversation `sessionStorage` for v0.4. Drafts remain on the device, survive route changes within the session, clear after a successful send, and are never sent without the user action.
- Persisted conversations use `/chat/:conversationId` and Settings sections use `/settings/:section`. Reload and browser history restore those selections; `/chat` remains a new draft, and deleted or unknown conversation links render an explicit local recovery state instead of silently selecting another conversation.
- User-visible error details pass through the typed copy sanitizer before rendering. Stack frames, local paths, multiline exceptions, and oversized implementation details stay out of Chat, Settings, and write confirmation surfaces while short actionable provider or tenant messages remain visible.
- Write confirmation summarizes the real request method and target, plus every body field and value. It never invents before/after state that the write plan did not provide, and request previews and typed destructive confirmation remain unchanged.
- Hosted multi-tenant consent is recorded as a one-response acknowledgement. The batch modal does not offer a remembered-consent choice, so its audit payload must not claim one; every later hosted batch prompts again.
- At 1100 px and below, the Chat and Workspaces panel closes into a full-text overlay drawer; it never becomes a numbered mini-rail. The primary navigation frame remains fixed. Production screenshot evidence covers seven states, including typed write confirmation, at 900, 1100, and 1600 px with long tenant/model fixtures, default and reduced-motion lanes, and page-level overflow failure.
- Informative metadata uses at least 11 px and a minimum 4.5:1 token contrast on production surfaces. Placeholder text uses `--color-text-placeholder` and holds 4.5:1 on every input surface; `--color-text-faint` is decorative-only. Accent-filled controls use `--color-on-accent` rather than hardcoded ink literals. Semantic foreground tokens hold 4.5:1 on their paired soft backgrounds over every production surface. Reduced-motion and forced-colors fallbacks are global.
- Newly enabled schedules anchor their first due time at the enable action; enabling an interval never creates an immediate surprise run.
- Installed read-only agents can also run on selected weekdays or once on a specific date. The Schedule section offers Interval, Weekdays and Once. Once includes a month picker and a date field. Both calendar modes use local HH:mm and an explicit IANA zone, initially the device zone. The calendar time stays in this zone when the device travels. Only a future one-time date is accepted. Clock changes skip nonexistent recurring times, reject nonexistent one-time times and take the first occurrence of a repeated local time.
- The desktop persists the next UTC calendar slot in `nextRunAt`. Timing edits and model review recalculate it. Notification changes preserve it. The scheduler, menu bar, Agents and daily brief use that slot. Automatic runs wait for the active organization, local placement, model approval and any active run of the same agent. Run all scheduled includes intervals and only due calendar slots. A manual run leaves calendar timing alone. Each queued run or failed start consumes one slot in the same write as its history entry. After sleep or missed checks, one attempt covers all overdue slots, records the original slot when at least one scheduler tick late, and advances to the next future date. A one-time attempt switches off automatic runs and retains its date and notification choices. An organization or model hold keeps the slot pending.
- If a saved UTC slot no longer matches the chosen calendar and time zone, pause it and show a warning with the next valid time. Save schedule repairs the slot. Notification changes cannot silently resume it. A past one-time date needs a new future date.
- A manual batch continues when an agent is busy or its slot has already run. Report how many starts were accepted and which agents were skipped, with their reasons. Unregister the background scheduler after the last one-time attempt if nothing else needs it. A macOS job must finish its work before unloading itself. On Windows, automatic cleanup outside the user profile requires the current account and a single scheduler action for the running executable. Reset keeps its profile-only rule.
- Calendar schedules run on this computer only. The sandbox protocol takes intervals, so moving a calendar schedule requires saving an eligible interval first. Linux and development builds require the app to stay open. Calendar schedules never authorize a write. Existing interval schedules and the normal confirmation flow for changes remain available.
- Schedule selection previews usage before enabling or saving. Forecasts use a 30-day month and the latest 20 completed runs for the same agent, active tenant, provider, and resolved requested model. Each known per-run metric is scaled by runs per 30 days, with linearly interpolated median to p90 bounds and the contributing sample count. Runs without complete usage for a metric are excluded from that metric's sample. One matching run produces equal bounds, not an invented uncertainty band. This is an estimate assuming the computer remains available and provider/model settings remain selected, not a spending cap or guarantee. The schedule drawer updates the estimate as timing changes. Weekday forecasts count actual slots in the next 30 days. Once estimates cover one run even if the date is further away. Selecting a preset or date only changes the draft. Use Automatic runs to enable it, Save interval to change an interval or Save schedule to apply calendar changes.
- Local provider forecasts say there are no API charges. Hosted per-token providers show tokens and a USD range only when past runs contain provider-reported cost, with no bundled price table. Current OpenAI and Anthropic integrations use subscription CLIs, as do Copilot and Gemini, so they show tokens and subscription-limit guidance without currency, even when a CLI reports a nominal cost. External Ollama/LM Studio endpoints refer admins to their server's billing instead of promising free local execution. Admin-entered per-token prices remain an open question. Forecasting reads local run history only and sends no telemetry.
- Destructive write plans require a count-bound uppercase phrase that names the operation and target. The same grammar is enforced for declarative manifests, sandboxed plans, and runtime plans before the confirmation UI can appear.
- Connector execution fails closed: undeclared capabilities are rejected, and side-effect capabilities cannot run when the confirmation bridge is absent.
- Desktop release metadata is `0.4.3`. CI and tag-release workflows run typecheck, unit/renderer tests, Graph/registry QA, generated-doc checks, upgrade-compatibility checks, build, and both Electron smoke flows before packaging. Automatic version tagging waits for the exact `main` commit to pass CI, including any generated-doc reconciliation required after a squash merge. Linux self-update is disabled while executable packages remain unsigned; apt repository trust or an explicit package install is required. The apt repository requires its private signing key; a passphrase is optional so existing unencrypted repository keys remain supported. Signed supported builds surface update failures in a retryable in-app banner.

### Deliberately not done in v0.4

- Connector setup stays componentized, but renders in the Settings section and URL-addressable drawer.
- No LLM-driven agent suggestions in chat: matching is deterministic, local keyword/category matching against installed manifests.
- No platform-specific screen-reader integration or release-evidence gate. Platform-neutral keyboard, focus, semantic, contrast, forced-colors, and reduced-motion support remains part of the production UI.
- Usability validation with 3–5 external Intune admins is still owed; these decisions are the best pre-validation guess and should be revisited against real hesitation points.

---

### Agent Team and persistent teammates (approved 2026-09-10; expanded 2026-09-11)

Agent Team is a top-level surface at `/office`. The same page provides its Office
and List views, roster, assignment panel, evidence review, and teammate setup.
Persona selection is addressable at `/office?persona=<id>`.
The room and list views use original robot, cat, fox, and owl icons, live attention
badges, search, and floor navigation. Selection and room/list view are addressable in
the route query. Human invitations, shared credentials, cloud coordination, and floating
desktop characters remain outside this scope.

The user approved the [15-item improvement plan](../tasks/agent-team-improvement-plan.md).
A persona owns one connected tenant, one provider, an optional model, one to eight
installed workflows, standing instructions, and bounded execution/scheduling policy.
Name, avatar, color, and responsibility are presentation fields. Standing instructions
are saved separately from evidence and are supplied only to evidence-aware workflows,
the bounded planner, and persona questions. They never grant execution permissions.

**Useful starting roles and coordination.** Policy Watcher selects the existing
compliance overview and proposes an hourly assessment with a noncompliant-count
threshold. Chief of Staff selects compliance plus evidence review and skips dependent
work when a scheduled assessment is unchanged. Research Bot selects an evidence-only
review; Script Bot selects a PowerShell draft that never executes its output. Missing
workflows are shown before activation. The 0.6.1 review fixes initial preset application,
retains missing workflows in the work order, and keeps permission review/installation
and tenant setup inside the open persona draft. Incomplete work orders cannot be saved;
renaming a persona does not hide missing prerequisites. Existing assignments retain their
assessment and planning settings when edited. Ollama model discovery verifies text-generation
capabilities rather than offering embedding-only models for persona execution.
The two new registry templates have no Graph
or connector steps; QA permits scope-free read workflows only when their entire
pipeline uses LLM/transforms and explicitly consumes host task evidence.

Ordered work remains deterministic. A watched local finding can trigger another
persona on a new finding, changed revision, or numeric threshold crossing. Watch
chains must be acyclic and bounded, same-tenant, with 5-minute to 7-day cooldowns,
revision deduplication, quiet hours, and a 24-hour evidence freshness limit. Incomplete
metrics produce a coverage warning, never a clean assessment. Remote subscriptions,
policy-cause diagnosis, and Defender-specific investigations are not introduced.

Handoffs atomically persist the finding/revision, source and destination persona,
question, source run references, reason, and parent mission. The host resolves at most
eight completed same-tenant evidence records into a 36 KB task context; oversized
results are omitted with an explicit gap. A source cannot be removed while a dependent
assignment is active. Standing instructions are not rewritten by source or model text.
A Chief using model selection gets one bounded request (600 output tokens, one-minute
timeout) and may select only a unique subset of its explicitly assigned capabilities.
The visible plan records its reason and skipped workflows. Work-order evidence is
matched by workflow identity inside the assignment; a planned skip cannot borrow the
next workflow's status or evidence link. Invalid or unavailable
planning falls back visibly to the approved ordered list. No capability discovery or
unbounded recursive model loop is available. Each child retains an accountable parent
and uses the existing runtime, connector confirmation, and write approval boundaries.

**Evidence, review, and conversation.** SQLite finding records hold tenant, assessment
identity, owner, entity references, severity, first/last seen, revision, fingerprint,
coverage, and source run IDs. Fingerprints hash normalized structured evidence;
object collections are order-independent and report-generation timestamps/LLM summary
prose are excluded. Run baselines are isolated by tenant and assessment configuration,
including workflow version/settings and persona assessment policy. Review supports
acknowledge, snooze (5 minutes to 7 days), resolve, and reopen. Unchanged findings keep
their review state; changed evidence reopens a resolved finding; snooze lasts until its
expiry. Up to 100 assessment definitions per persona are retained; older resolved
entries can be replaced. Findings retain 20 run references, with the latest two
unresolved sources protected from normal run pruning. Raw results are not copied into
the finding database. Handoff records keep at least the latest 1,000 per receiver plus
all records still inside the event-freshness window.

A compact attention summary precedes the room. Review inbox opens a dedicated modal
with approvals, findings, and operational issues. Its 24-hour briefing distinguishes completed checks from scheduled work and
personas without a completed assessment. Finding history and assignment search expose
more than the former 12-item feed. Questions use the selected persona's own completed
runs and handoff sources, at most six recent conversational messages, and its pinned
provider/tenant. Answers link to source runs. Questions cannot change configuration or
perform actions; model work does not hold the scheduler lock. Conversation retention
is 100 messages per persona. Editing or removing the scope during an answer prevents
that answer from being saved into the changed scope.

**Execution and recovery.** Missions distinguish queued, executing, awaiting review,
completed, failed, and cancelled states (legacy `running` records are reconciled).
One workflow compute slot is enforced inside the run-state lock. Human review releases
that slot, so independent work can proceed. The 5–120 minute execution allowance
excludes queue and human waiting; model planning counts toward it. Approval has a
separate configurable lease (10 minutes to 7 days, default one day). Expired proposals
require a new assignment. Immediately before applying an approved team write, the
runtime reruns its plan with Graph reads only and connector mutations denied, as it
does for every agent write run (see Agent contract). Changed actions or confirmation
text fail without applying, with counts of what changed; a fresh proposal needs fresh
approval. Every destructive operation retains typed confirmation.

Readiness checks cover the assigned tenant, model, provider, and installed workflows.
Consent hashes cover only the assigned provider destination and relevant workflows;
unrelated provider edits do not invalidate them. Review errors identify the changed
destination or workflow. Cosmetic edits remain possible offline, while explicit
review/save renews changed execution consent. Transient readiness failures before any
child starts use three bounded retries; failures after a child starts pause visibly
instead of replaying possible side effects. Stop & pause cancels active work; requests
already dispatched may have completed. Durable mission/step correlation prevents
replaying completed children after restart. Active handoff sources are protected from
pruning. Removing a tenant stops its assignments and purges its team memory.

**Local schedules.** Intervals start one full interval after saving. Calendar schedules
use a local HH:mm and selected weekdays. Agent Team accepts both IANA zones
and fixed UTC offsets for calendars and quiet hours. The UI states that calendar time
overrides the interval. Quiet hours gate scheduled and event-triggered starts, while
manual starts remain explicit. Wake-up coalesces missed checks into one run, records
the missed slot, and schedules the next future slot. DST gaps skip to the next valid
calendar day; repeated local slots run once. Background execution uses the existing
Windows/macOS scheduler and needs a running computer and signed-in session. Linux
requires the app open. Queue position, execution time, approval expiry, provider,
next/last check, and missed-check information are visible. Source runs expose tokens
where supplied; monetary cost is not inferred.

**The office.** The original SVG studio includes desks, lounge seating, and a TV game
corner. Six personas occupy each of up to four floors. Reserved per-persona locations,
aisle paths, interruptible directional walking, seated typing/controller poses, and
foreground furniture give the room depth. Idle timing is independent. Idle teammates cycle through their reserved workstation,
lounge seat, and game station. Decorative workstation visits do not mark a task as
working; actual work and approval states override the idle circuit. Movement uses
a slower distance-based walking pace and staggered 18–33 second destination
intervals, leaving time to settle at each stop. Actual run and
handoff events populate a stationary timestamped evidence strip and trigger a brief
visit to the shared table; games remain decorative.
Search and floor attention indicators route to distant teammates. Zoom/fit, expanded
office, an optional assignment panel, a static List view, persistent pause, reduced
motion, and hidden-window suspension keep the surface usable. No rendering dependency
or third-party artwork is added. Hide details anonymizes office names and conceals the
sidebar, tenant strip, task text, and detail panel; it is a team-view presentation
control, not a redaction guarantee for other apps or separately opened dialogs.

The approved 0.6.1 [visual review](../tasks/agent-team-061-visual-review.md) refinements
use **teammate** throughout the interface. Internal `OfficePersona` contracts, storage
and route IDs remain unchanged. Creation has four steps: Choose a role, Prepare
workspace, Choose schedule, Review and add. Required tenant/provider/workflow readiness
is shown inline; contextual setup and signed installation preserve the draft. Back and
Continue/Add remain in a persistent footer. Advanced policies stay available but
secondary. Creation selects the new teammate and offers Run first assignment; no
completed assessment is implied before evidence exists.

Full screen is an explicit native Electron action, separate from Hide details.
It retains the tenant/provider boundary and fits the room into both available dimensions.
Exit full screen, Escape, native OS exit, and leaving the route restore the previous
window mode and layout; nested dialogs consume Escape first. A window already fullscreen
remains fullscreen when office focus ends. Reload also releases office focus. Full names
and statuses remain in a toggleable roster; only the selected or focused room label is
shown to prevent collisions at high zoom. Controls reflow and remain scrollable at 200%.
Native fullscreen verification is opt-in in contributor tooling because bare Xvfb has
no window manager; CI still covers the controller lifecycle and renderer behavior.

The Electron rehearsal exercises real renderer/IPC/runtime paths with isolated local
Graph/model fixtures: assessment change → research → bounded Chief delegation → script
draft → evidence question → admin review. A loopback Ollama fixture lists the
rehearsal model in `/api/tags` so Agent Team checks its locality before each model
call. Captures identify rehearsal data. Quality
evidence covers responsive layouts, 24 personas, floor navigation, motion, reduced
motion, hidden-window behavior, high-contrast emulation, and 200% zoom. Linux
Xvfb memory measurement, attempted frame sampling, and a recording accompany the design reference; they do not
stand in for representative Windows/macOS hardware or native assistive-technology
validation. Lokka beta reads verified the compliance selection, next-link paging, and
invalid-field 400 behavior; the rehearsal performs no live tenant writes.

The [2026-09-15 installed-app review](../tasks/agent-team-063-live-review.md)
separately checks the admin's configured tenant and local providers. Its findings
distinguish completed execution and valid evidence links from report/script quality.
Compliance assessments preserve every observed state, including future values, and bucket
missing states as unknown so their counts reconcile with the complete retrieved inventory.
Successive Team handoffs retain up to eight host-resolved source records, including
ancestors of intermediate model reports, so structured assessments are available for
checking summary claims. Cross-tenant, missing or incomplete selected sources block
the handoff. Existing byte limits still apply and omitted payloads are labeled.
Read-only Team retries recover their original host-owned task and evidence references,
remain pinned to the source tenant, and do not replay the old mission or its handoffs.
Hosted-provider and write-assignment retries return to Agent Team for review. Streaming
snapshots are coalesced to avoid delaying final states behind token-by-token persistence.
Empty model drafts fail with a recovery action; nonempty generated scripts remain visibly
unexecuted and unvalidated until separately reviewed. Reopening
an unchanged finding for a rehearsal must not be presented as newly detected drift.

Codex app completions using OpenAI keep the existing authentication home and
explicitly selected credential backend. All completions ignore terminal-user
tools, instructions and execpolicy rules.
They disable project instructions, skill instructions, hooks, plugins, apps, shell,
browser/computer tools, web search and subagents. Unsupported isolation flags fail
with an instruction to update Codex CLI. This prevents a global terminal setup from
changing the app's evidence review or opening a separate action path.
Codex failures in Chat and Settings use the CLI's error events and recent process
output to explain how to recover. Chat shows a short sanitized reason and records
the bounded, sanitized diagnostics in the main process log. Failure diagnostics
keep hosted redaction identifiers masked.

## 5a. v0.1: Public preview foundation

The first public-preview milestone. Goal: a polished Electron app that visually represents the full product vision, runs one agent end-to-end against synthetic data, and is paired with a public landing page with download, GitHub, trust-model, registry, and write-confirmation proof points. Built to generate screenshots, demo videos, downloads, and GitHub interest while establishing the public preview path toward real-tenant deployment.

### What v0.1 includes

- Electron app shell (Win + Mac, Linux best-effort) with the full design system
- All 8 mockup screens implemented as real React routes (visual fidelity matching `docs/mockups/`)
- 2 new screens designed and built: registry browse (`09-registry.html`) and empty states (`10-empty-states.html`)
- LLM provider abstraction with Ollama and OpenAI Codex providers. Ollama streams locally; OpenAI Codex uses the local Codex CLI and returns the final assistant message.
- One sample read-only agent runnable end-to-end against synthetic Graph data
- Public marketing site at openadminos.com with download, GitHub, product screenshot, trust-model, registry, and write-confirmation sections
- Hero screenshots (in README + landing page) and a demo video

### What v0.1 deliberately defers

- Other LLM providers (LM Studio, Anthropic-via-Claude-Code, Azure OpenAI)
- Write agents and diff confirmation behavior (UI built for screenshots, no real writes)
- GitHub-backed registry (registry browse uses static JSON in v0.1)
- Persistent SQLite (in-memory + localStorage acceptable for v0.1)
- Code signing (build pipeline ready; certs deferred)
- Auto-update
- Audit log export and advanced notification routing: v1.0 territory

### v0.1 acceptance criteria

1. Fresh clone → `pnpm install && pnpm dev` opens the Electron app in under 30 seconds.
2. All 10 screens reachable from sidebar/keyboard, visually matching mockups within 95% fidelity.
3. With Ollama running locally and a model installed: clicking "Run" on the sample agent streams real LLM output into the live run page, completes successfully, displays structured results.
4. With Ollama not running: a designed error state appears with the correct recovery instruction (`ollama serve`).
5. Trust messaging flips correctly when toggling the LLM provider between local and (mocked) hosted in §07.
6. openadminos.com is publicly resolvable and presents a working download/GitHub CTA with the local-first trust model visible on the page.
7. README includes a hero screenshot taken from the running app.
8. A 60–90s demo video is publicly viewable.

The detailed phased plan to reach these acceptance criteria lives in `tasks/todo.md`. SPEC.md owns *what*, `tasks/todo.md` owns *how* and *when*.

---

## 5b. Bundled agent philosophy

The agents that ship in this repo are the platform's first impression. If they read like "PowerShell with an LLM blurb tacked on": *count rows, summarise the count*: the platform looks redundant. So the bundled set is organised around a tiering decision that's load-bearing for the trust story.

### Three tiers

1. **Investigators** (`tier: agent`, `mode: read`, multi-source). The killer category. Correlate two or more Graph sources and let the LLM reason about the combination. Examples: `sign-in-failure-explainer` clusters failures by root cause; `risky-sign-in-triage` classifies Entra risky-user records with per-item reasoning and must not imply raw sign-in evidence unless a future correlation step supplies it; `tenant-change-audit` separates routine audit entries from noteworthy ones. No script can produce these outputs.

2. **Advisors** (`tier: agent`, `mode: read`, posture/policy reasoning). Take a complex policy set or scoring catalogue and produce judgment. Examples: `conditional-access-explainer` reviews Conditional Access coverage, disabled/report-only controls, broad exclusions, stale policies, grant/session controls, legacy auth, device compliance, guest access, and risky-user/sign-in coverage; `secure-score-prioritizer` ranks recommendations by tenant shape and effort; `dormant-app-registrations` reviews app registrations using exposure, credential, permission, redirect URI, app-role, publisher-domain, and age signals, then separates cleanup candidates from apps that need owner verification before deletion.

3. **Cleanup with judgment** (`tier: agent`, `mode: write`). Multi-criteria reasoning *before* the diff confirmation. The LLM produces per-item rationale that lands in the diff modal so the typed confirmation is something the admin can actually approve in good conscience. Example: `stale-guest-cleanup` filters guests by inactivity, generates a one-line per-guest rationale, and disables on confirmation. Pairs an investigator's selection logic with a write action's deliberate gating.

Guest review uses the same ordered list for explanations and disable requests.
Planning stops if the explanations are missing or cannot be matched. The full
explanation is visible before confirmation and cannot change the request or the
typed phrase. Dormant app registration reports count creation ages in exclusive
ranges of 90–364, 365–1094 and 1095 or more days.

### MFA gap audit

The read-only Entra agent `mfa-gap-audit` requires P1 or P2. It reads one
`isMfaCapable` flag per registration report row, then requests object IDs and
status details only for accounts where the flag is false (`AuditLog.Read.All`).
The result separates missing registration, registered accounts without an
allowed method, and unknown status. It lists admins first. The overview and
detail counts come from separate reads and can differ during a report refresh.
Disabled accounts are outside the report.

The agent also reads Conditional Access policies (`Policy.Read.All`). A
filtered read counts policies listing the built-in MFA grant by state.
The report lists matching policy IDs and states. Authentication strengths
satisfying MFA and policies accepting alternative grants are counted separately
across all states. The model suggests one follow-up question from counts alone.
The report uses object IDs to identify accounts and policies. Account names,
addresses and policy text stay out of the report and the model prompt.
The review cannot establish effective access for an individual sign-in.

In the desktop result, **Users without usable MFA** shows eight rows per
page, admins first. **Show account names** reads the current filtered
registration report with existing Entra sign-in logs access
(`AuditLog.Read.All`). The host accepts only the completed desktop audit's
run ID and checks its original tenant, account, connection and application
against the active organization. It matches by object ID on the device.
Only affected rows from that run can show a display name or, if absent,
a username beside the ID. An account missing from the current gap report
shows **Unavailable**. **Hide account names**, leaving the result or
switching organizations discards the lookup. Names stay out of storage,
logs, raw JSON, copied reports, exports, delivery and all model prompts.

### Reports still appear as agents

Single-source LLM-narrated report entries (`compliance-overview`, `os-update-posture`, `tenant-health-report`, `user-license-overview`) are less powerful than investigator-style agents, but the product does not split them into a separate top-level Agent Hub surface. Users should not have to understand internal taxonomy before installing something useful. Agent Hub renders one catalog and relies on badges, descriptions, and mode/category filters to explain what each entry does. Posture agents must not invent lifecycle or support status from version strings alone; they can identify concentrations, outliers, stale inventory, and review targets, but claims like "unsupported" need explicit supplied evidence.

The guided first run (§5) starts with a report. It offers **Compliance overview** when Intune is connected or **User license overview** when only Entra is connected. These reports require no extra consent, run well on small local models and finish quickly. The result screen offers an investigator as the next agent to try.

### Why the bar matters

Anyone evaluating the platform looks at the bundled catalog first. If the first impression is simple row counts with an LLM blurb, the verdict is "fancier Get-MgUser." If the first impression is investigators that correlate sign-in logs with CA policies and tell you which user's failure is the CA misconfiguration, the verdict is "this could replace a chunk of my morning." The catalog should make those stronger agents easy to find without splitting the page into separate product concepts.

### The DSL needed to support investigators

Three step kinds carry the bundled investigators today:

- **`graph`**: load one or more Graph endpoints into named outputs.
- **`transform`**: reshape (count-by-field, filter-by-age, group-by-field, sort-by, correlate-stale-devices). Single source per transform; multiple transforms stacked is how multi-source correlation gets expressed today (each transform reads from a prior step by id). Destructive stale-device plans are conservative by default: the offboarding correlation transform skips in-flight Intune devices and can exclude personal/BYOD devices before any retire action is built.
- **`llm`**: read any subset of prior step outputs via the templating engine. Multi-input reasoning is achieved through the template, not a separate `inputs:` block.
- **`map`** *(new in v0.2)*: iterate a source array and run an inner sub-pipeline per item. This is the step that enables per-item LLM reasoning (risky-sign-in triage classifies each entry individually with shared context). The map step's output is the array of last-sub-step outputs from each iteration.

Any future agent that needs *per-row* LLM judgment uses `map`. Any future agent that needs *correlation across sources* stacks graph + transform + llm with template references.

---

## 5. Pre-release roadmap

### Critical (blocks v1.0)

These must exist and work well before any public release.

1. **Guided first-run activation.** The model scan and Connect Microsoft 365 lead into Chat (see §4a). Contextual setup for a tenant-backed action returns to an explicit resume review. The target is under 90 seconds from the first tenant-backed action to a grounded Chat answer or successful agent run.
   The guided first agent is **Compliance overview** when Intune is connected or **User license overview** when only Entra is connected. These reports require no extra consent, run well on small local models and finish quickly. The result screen offers an investigator next (see §5b).
2. **MSAL consent flow**: Lawyer-grade transparency about Graph scopes requested. Read scopes only by default; write scopes requested per-agent at install time.
3. **LLM provider configuration**: All 5 providers, test connection, model dropdowns populated by querying the provider, per-agent overrides.
4. **Diff confirmation for write agents**: Side-by-side before/after, scope summary, typed confirmation for destructive actions.
5. **Error and failure states**: Designed states for: auth expired, Graph throttling, Ollama unreachable, model JSON validation fail, missing scope, hosted quota exceeded, tenant drift, network offline. (Reference: `docs/mockups/06-error-states.html`.)
6. **Empty states**: Zero agents installed, zero runs, zero tenants. These teach new users what the product is for.
7. **Registry browse**: Search, filter (author, mode, model requirements), install, source trust and manifest integrity status, screenshots, changelog.
8. **Multi-tenant switcher done properly**: Search, color-coding, "currently scoped to" badges, scope guard against running an agent on the wrong tenant.
9. **Teams connector (graph-delegated)**: first connector to validate the abstraction. Channel + chat picker, post-message capabilities, Teams scopes folded into the MSAL consent flow, trust messaging integrated with the status strip. See §2 Connector abstraction.
10. **WhatsApp Web connector (external local session)**: second connector to validate QR-based local setup and non-Graph egress. QR linking, default/test target selection, outbound-only run notifications, no incoming-message access, Baileys reconnect handling, and explicit "delivered by WhatsApp" trust messaging. See §2 Connector abstraction.
11. **Notification connector set**: Outlook, Slack, Discord, and Signal are implemented as outbound-only run-report targets. Outlook uses delegated Graph `Mail.Send`; Slack uses a stored bot token; Discord uses a stored webhook URL; Signal uses local `signal-cli` or a local REST bridge. None of these connectors read inboxes or chat histories.

### Important (in v1.0, doesn't have to be perfect)

- Scheduled runs are available for installed agents. The UI creates the per-agent recurrence; once at least one Microsoft tenant is connected, OpenAdminOS can register a per-user OS scheduler so due runs continue while the UI is closed. macOS uses `~/Library/LaunchAgents/com.openadminos.scheduler.plist`; Windows uses Task Scheduler. Jobs still run as the signed OpenAdminOS app for the logged-in user, use the persisted MSAL token cache, write results to local history, and do not run when the machine is off or no user session exists. The Schedules view prioritizes active schedules, next run, last run, and recent scheduled activity. Schedules paused for model destination review show a notice with a Review schedule action. Scheduled run failures show an error with an Open runs link. OS registration and scheduler errors are shown as compact remediation notices only when the user needs to act. Only installed builds register or remove the OS scheduler: the LaunchAgent label and Windows task name are per user, so a development checkout that registered them would take over the installed app's scheduler and single-instance lock. On launch, an installed app repoints a LaunchAgent or scheduler task that runs a development checkout or a binary that no longer exists, and stops the copy it was running; a registration that launches another installed copy is left alone. On macOS the plist stays on disk only when launchd accepts it, so a failed registration surfaces as an error and is retried rather than reading as enabled.
- A macOS-only menu bar companion is planned as an optional bundled surface inside the signed OpenAdminOS app package. It shows active tenant, provider trust, cache freshness, scheduler state, upcoming schedules, recent activity when there is actual work to inspect, and a compact read-only Intune Chat prompt entry point. It is not an error center: passive run failures, cache refresh errors, provider failures, and scheduler diagnostics stay in the full desktop app instead of being reported as issue cards in the popover. It must call the same host-owned services as the full app, persist to the same local SQLite store, and route write confirmations, hosted-provider first-use confirmation, tenant setup, provider setup, and long investigations to the full desktop window. The current implementation uses a monochrome template image of the oa mark (`build/menu-bar-iconTemplate.png` plus `@2x`) as the Electron Tray status item, so macOS tints it like other status items, a frameless `#/companion` renderer route with Ask as the primary flow plus compact schedule/activity sections, shared preload IPC, a `--menu-bar` launch mode, Settings -> General launch-at-login controls, and a generated nested Swift helper bundle at `OpenAdminOS.app/Contents/Library/LoginItems/OpenAdminOS Menu Bar Helper.app`. Packaged builds register that helper through Electron's macOS `loginItemService` settings so the helper starts OpenAdminOS in tray-only mode; development builds fall back to the main-app login item path. See `../vision.md`.
- Notification routing (per-agent: OS notification / email / connector). Built on the Connector abstraction; Teams, WhatsApp Web, Outlook, Slack, Discord, and Signal are wired through this surface. Agents can save delivery rules that post terminal run reports to either the connector default target or a per-agent target where that connector supports one, with manual/scheduled, success/failure, and changed-only controls. Per-agent delivery rules autosave when the admin enables a connector, changes a target, or changes delivery checkboxes; starting a run waits for any in-flight delivery save so the run uses the latest rule. Saved delivery rules are explicit approval to post without another prompt. Connector delivery appends post-run activity steps so the run timeline shows sent, failed, or skipped delivery outcomes after the agent result is created. Connector delivery is queued locally when a run reaches a terminal state, retried with bounded backoff for transient failures, and processed again on app reopen or scheduler ticks. Basic OS run-completion/failure notifications already exist. Each schedule can opt into success notifications, failure notifications, and "only when findings change." Scheduled run records are stamped with `changeState: new | changed | unchanged` by comparing the latest scheduled output to the prior successful scheduled output for the same agent.
- A completed execution retains its history status. Alerts and connector reports use the confirmed action counts. Failed, partially applied, pending and unknown writes use the failure preference and name the outcome, even when scheduled findings are unchanged. Independent verification remains separate. Rollbacks and gateway proposals retain request logs in order across step and terminal saves.
- Teams, Outlook, Slack and Discord delivery deadlines include reading the response body. A confirmed failure to connect or an explicit rate-limit rejection can be retried. If several addresses were tried, each must have failed to connect. The queue saves the failed step and retry decision together and refreshes the open run before appending the log. An ambiguous send stops without an automatic retry.
- The desktop saves the delivery step before dispatch. If the app closes before it records the outcome, the run asks the admin to check the destination before resending. A local save failure after acceptance never triggers another send.
- Agents should not hard-code routine Teams, WhatsApp, Outlook, Slack, Discord, or Signal posting when per-agent delivery rules can handle it. Connector steps remain appropriate when the connector call is the agent's core behavior; recurring report delivery belongs to the installed-agent delivery settings so admins can route the same result locally, to one connector, or to multiple targets.
- Manual agent runs from the Agents list, agent drawer, Chat, and command palette open the same preflight review before queueing. After Marketplace installation, the drawer offers **Review and run** for read agents and **Prepare changes** for write agents. The review shows the active organization, services the agent reads, provider and where prompts go, model, mode, and Graph scopes. With no organization it names the needed services and offers Connect or Choose an organization. Only an agent that calls no service API can start without an organization. When the run is ready, its primary action takes focus: **Start run** for reads and **Prepare changes** for writes. The Agents list and run review also offer **Dry run** as a secondary write-agent action. When a service, provider, or setting blocks the run, its fix returns to the pending review with the same agent and run settings, including any settings saved through that fix. Connecting or choosing the required organization from the review returns to it. An external organization change discards the pending review and explains why. Starting requires a separate click after every fix. Agent-only scopes can still prompt for incremental consent at start.
- Provider trust messaging is scoped to the surface: overview/settings/chat/status surfaces use the current active tenant/provider/default model, while queued run reports use the run's pinned tenant, provider, and model rather than the current global tenant/provider selection.
- Settings -> About includes a local release-readiness panel for support and demo prep: app version/build mode, notification availability, OS scheduler registration, menu bar launch state, active tenant, active LLM, Codex/Ollama detection, and registry state. These diagnostics are local UI state, not telemetry.
- Support issue reporting is visible from failed-run remediation cards and Settings → About, not as permanent sidebar navigation. It previews the public title and body, requires the preview when diagnostics are included, and creates a public GitHub issue only after explicit confirmation; the desktop posts to the OpenAdminOS web API, and only the server holds the repo-scoped GitHub token. The same flow can export a local diagnostics JSON file for separate review. No background upload, desktop GitHub token storage, session replay, screenshot capture, or crash-triggered issue submission.
- Agent report streaming is part of the run experience. LLM providers should expose `RunLlmApi.stream()` where possible; the runtime publishes best-effort `RunRecord.liveSummary` while the current LLM step is generating, and clears it when the terminal `summary` is written. Ollama streams through its native chat API. OpenAI Codex runs through `codex exec --json` and consumes message deltas when the installed CLI emits them, falling back to the final assistant message when the CLI only emits completion events.
- Run history with filters (agent, tenant, date, status) and configurable
  retention for old eligible records
- Audit log export (JSON/CSV with SHA-256 hash chain; signed timestamps deferred)
- Keyboard shortcuts (⌘K palette, ⌘R rerun, ⌘/ search, ⌘? help)
- Agent permissions inspector (browser-extension-style permission screen pre-install)
- Update / version management (pin by default, explicit upgrade, changelog visible)
- Non-run diagnostic log export and retention policy (where stored, how big,
  when rotated)

### Designed before launch (not strict blockers)

- **Enterprise external connector: ServiceNow (`external` auth)**: proves the Connector abstraction generalizes to enterprise ticketing. Instance URL, keychain credentials, "data leaves your tenant" trust messaging. Designed after the Teams and WhatsApp Web connector surfaces stabilize.
- Agent signing / verification (registry supply-chain integrity)
- Sandbox / dry-run mode for read agents (preview Graph calls before executing). v0.2.3 adds an experimental MXC probe/runner behind `OPENADMINOS_EXPERIMENTAL_MXC=1`, but YAML Agent Templates remain the default execution model.
- Cost budgets & rate limits (per-agent or per-day spend caps for hosted LLMs)
- Localization framework (DE/NL/FR are the priority markets after EN)
- Accessibility audit (WCAG AA contrast, keyboard nav, screen reader labels)
- Opt-in crash reporting (Sentry-equivalent for app crashes only)
- Auto-update channel (`electron-updater` against signed releases; needed for security patching). Stable and Nightly channels shipped; see "Nightly update channel (2026-10-23)".
- Offline / partial connectivity behavior (retry, cached state, resume on reconnect)

### v0.2.3 experimental sandbox stance

MXC support is intentionally an experimental host capability, not a shipped community-agent trust boundary. `@microsoft/mxc-sdk` is an optional dependency and sandboxed code is off by default. `OPENADMINOS_EXPERIMENTAL_MXC=1` only seeds the launch default; the desktop stores the actual user choice behind Settings -> General -> Experimental sandboxed code. Settings -> About reports the local sandbox state so support bundles can show whether the host has MXC available, disabled, unsupported, or failing probe. The diagnostic record includes the SDK-reported available methods, Windows isolation tier, and host-prep warnings when the current SDK exposes them. The detail text also explains that normal YAML Agent Templates keep using the manifest interpreter, while code-backed preview agents fail closed when MXC is disabled or unavailable.

The sandbox boundary protects the local machine from future untrusted code execution. It does not replace OpenAdminOS' tenant safeguards. Sandboxed agent code must not receive MSAL tokens, keychain secrets, provider credentials, connector credentials, unrestricted filesystem access, direct network access, clipboard access, or UI automation. Any future sandboxed TypeScript agent must communicate with the trusted Electron main process over the sandbox broker protocol: `graph.request`, `llm.complete`, `connector.invoke`, `write.plan`, and `log`. The host validates every broker request against the installed manifest, active tenant, declared Graph scopes, provider residency rules, connector capability confirmation, and the existing typed write-confirmation gate before executing it.

Default policy for MXC process runs is: read-only agent/runtime bundle, one per-run read-write temp directory, no outbound network, scrubbed environment, no window access, bounded stderr capture, broker-only host access, and a per-run timeout. `cwd` is written into `config.process.cwd`, but it must also be covered by `readonlyPaths` or `readwritePaths`; Microsoft documents that setting a working directory does not grant filesystem access. OpenAdminOS passes the MXC SDK's `experimental` spawn option only for MXC backends that require it (`vm`, `microvm`, `windows_sandbox`, `wslc`, `hyperlight`, `seatbelt`, `isolation_session`, and macOS `process` because it resolves to seatbelt). Stable one-shot backends such as Windows `processcontainer`, Linux `bubblewrap`, and Linux `lxc` do not get the SDK experimental flag merely because OpenAdminOS' own feature flag enabled the integration. Script agents use file-based broker IPC inside the per-run read-write temp directory via `OPENADMINOS_BROKER_DIR`: sandbox code writes `*.request.json`, the host validates and responds with `*.response.json`, and human-readable guest diagnostics belong on stderr or in `log` broker calls. The lower-level sandbox runner still supports newline-delimited stdio brokering for focused runtime tests, but app script agents do not rely on interactive stdio because macOS Seatbelt/MXC can echo or buffer PTY streams. `graph.request` is GET-only and must match manifest-declared Graph operations, including declared `$select` subsets. `llm.complete` is host-executed and cannot switch away from the active model. `connector.invoke` is allowed only for declared connector capabilities and still passes through the connector confirmation/audit wrapper. `write.plan` can only return a validated plan for a write-mode agent; it cannot apply Graph writes. Script agents return their read result by writing `result.json` inside the per-run read-write temp directory. If MXC is disabled or unavailable, OpenAdminOS must fail closed for untrusted-code backends; it must not silently fall back to in-process execution. Until MXC exits public preview and OpenAdminOS has signing plus broker enforcement tests in the desktop run path, community sharing remains YAML Agent Templates plus README/fixtures/metadata, not arbitrary TypeScript execution.

`execution.kind: script` is the first explicit code-backed manifest contract. The built-in Intune Device Posture Auditor uses it to run `agent.mjs` in MXC while the manifest's `skills` declare the broker policy for Graph and LLM calls. The sandboxed script reads managed-device posture through `graph.request`, computes compliance, sync-age, ownership, enrollment, missing-primary-user, and duplicate-name signals locally inside the sandbox, asks the active host LLM for the final summary through `llm.complete`, and writes the final report to the host-owned temp result file. This path was verified on macOS Apple Silicon with the MXC SDK reporting `seatbelt`, including the packaged Electron-as-Node runtime path used by the desktop app. Packaged macOS builds bundle the MXC SDK executor under `Contents/Resources/native/mxc-sdk/bin` and set `MXC_BIN_DIR` for the SDK before probing or spawning so users do not need a separate `mxc-exec-mac` install for the built-in preview agent. This preview path is built-in only; user-authored and community-submitted agents remain YAML Agent Templates until the setting, packaging story, and maintainer review policy are hardened.

Enterprise host preparation is explicitly admin-owned. On Windows, MXC's `wxc-host-prep.exe` may be needed for AppContainer-tier preparation such as system-drive and null-device ACLs. Current MXC host-prep commands are `prepare-system-drive` for system-drive ACLs and `prepare-null-device` for the NUL device, with the null-device preparation expected once per boot when that tier is selected. OpenAdminOS reports probe state, isolation warnings, and remediation copy, but it does not elevate itself, run host-prep automatically, or persist any privileged setup action. Linux/macOS preparation similarly stays outside the app: admins install the MXC SDK/native backend appropriate for their managed fleet, then re-run the Settings -> About probe.

### Polish (v1.1+)

- Tooltips and empty-state coaching
- Light theme + high-contrast theme
- Visual diff for complex objects (CA policies, conditional access)
- Run comparison ("what changed between last week and this week?")
- Sharing / collaboration (deep link to run, PDF export: TenantPDF integration)
- Agent authoring DX (`openadminos agent init` scaffold, local dev/test mode, publish flow)
- Marketplace metadata (screenshots, video demos, changelog, support links per agent)
- Health dashboard (aggregated trust score across all agents on a tenant)

### v0.2.1 candidate focus

The next patch-level candidate is ecosystem quality: make **Build your own Agent** reliable enough for admins who do not want to hand-edit YAML, and add a safe **Share with the community** path for user-authored agents.

Build your own Agent starts as a guided natural-language authoring flow, not a blank YAML editor. The production-grade pass collects target area, intent, expected output, and schedule intent before drafting; validates the generated manifest with the same schema and Graph catalogue checks used by save/install; attempts one LLM repair pass using the exact validation errors; and keeps an editable YAML review pane with an explicit Validate action. Save & install stays disabled after manual edits until the edited manifest validates again.

The drafter must understand the current Agent Template surface, not just the original linear `graph -> transform -> llm` shape. It should know about settings, scheduled triggers, `map` for per-item reasoning, multi-input LLM steps, generic `graph-write`, optional Teams connector steps, Entra tier hints, OData string query values, and reserved slug avoidance. User-authored drafts start at `0.1.0`; validation should detect slug collisions and suggest an available alternative before save. Existing user-authored agents can be reopened in the builder, edited in place, and saved while preserving install settings, schedule, delivery rules, and run history.

Before saving, the builder exposes a local preflight. It verifies active tenant, connected provider, schema/Graph catalogue validity, connector declarations, scopes, settings, and write-confirmation shape without running tenant queries or applying writes. Exporting creates a local folder with `manifest.yaml`, `README.md`, and `metadata.json`; tenant data, prompts, run history, provider settings, tokens, and secrets are excluded.

Community sharing must use the existing repo-as-registry trust boundary. A local agent is not uploaded directly into Agent Hub. The first submission path creates a public `[New Agent]` GitHub issue through the OpenAdminOS web API using server-side GitHub credentials; the desktop app never receives or stores GitHub tokens. The web API does not trust the desktop-provided issue body as proof of QA: it independently parses `manifest.yaml`, validates slug/mode/category/version/LLM/write-confirmation basics, parses `metadata.json`, scans the submitted files for secret-like values, and rebuilds the public issue body server-side. The issue contains metadata, intake checks, generated README, manifest YAML, and exclusion statements for maintainer review. Duplicate open submissions for the same title are updated with the latest server-rebuilt body and a new manifest digest comment rather than silently returning stale package content. A later automation may turn reviewed issues into upstream-ready `agents/<slug>/` pull requests, but the public Hub only sees the agent after CI validates it and maintainers merge the PR. Submissions must never include tenant data, prompts, run results, local settings, provider credentials, or secrets.

For v0.2.1, community sharing targets only the public OpenAdminOS repo intake. Private registry forks, internal company submissions, and private agent sharing/import flows are intentionally out of scope for this candidate.

Until sandboxing/signing is designed, the default community-sharing format is YAML Agent Templates plus README/fixtures/metadata, not arbitrary TypeScript execution. The pre-submit checks should mirror registry CI: schema validation, Graph endpoint/scope validation, LLM-step requirement, write-confirmation requirement, connector declaration checks, README presence, and explicit flags for high-risk scopes, destructive writes, or external egress.

The community-submission UI is a guided modal, not a raw GitHub form. It collects public metadata, runs a local QA gate with pass/fail/warn rows, gives admins exact fixes for blocking failures, and enables submission only after blocking checks pass. Warnings such as high-risk scopes, write actions, and connector egress remain visible in the issue for maintainer review. The web API rate-limits submissions, reuses duplicate open `[New Agent]` issues, and the desktop stores the submitted issue URL locally so the agent detail page can show "Submitted for review" without implying Agent Hub publication.

Registry trust hardening for v0.2.1 keeps the same repo-as-registry boundary. Installed public agents carry provenance (`manifestUrl`, registry ref, manifest SHA-256 when available, installed version, installed time). Registry updates are no longer one-click applies when trust boundaries move: added Graph scopes, write-action changes, new connector egress, or a raised `minAppVersion` produce an explicit review modal before the desktop writes the new manifest override. Registry QA also lints public README/manifest content for secret-like values, tenant identifiers, personal data, unsupported guarantee language, duplicate slugs, invalid semver, missing README files, and index coverage before `agents/index.json` is accepted.

Every public registry agent declares `descriptor.minAppVersion`. The desktop keeps agents requiring newer OpenAdminOS versions visible in Agent Hub, but marks them as incompatible and blocks install, run, and update application with "Update OpenAdminOS" copy. Registry fetch must not hide newer agents, because hiding them makes compatibility look like a missing-catalog problem instead of an app-upgrade problem.

Registry-sensitive paths are protected by `.github/CODEOWNERS`: agents, stats, schemas, QA gates, registry generation, SDK/runtime trust surfaces, desktop registry/update IPC, and public community-submission intake all request maintainer review. GitHub branch protection must enable "Require review from Code Owners" on `main` for this to become an enforced merge requirement.

Registry QA is expected to run cleanly for bundled agents. When the upstream Microsoft Graph search/sample indexes miss valid collection endpoints or exact resource docs, the QA package may carry narrow local metadata overrides for bundled endpoint permissions, select-property checks, and curated sample backing. Those overrides must stay scoped to endpoints used by shipped agents and must not weaken schema, scope, write-confirmation, or connector validation.

### Administrative threads

The [delivery plan and validation record](../tasks/admin-threads.md) covers the single-organization desktop workflow. This is separate from sharing work with other admins. The [Chat design](mockups/37-administrative-threads.html) and [role check](mockups/38-intune-role-verification.html) extend §4a.

- Main owns each live Chat answer. Wait for the first profile snapshot and a conversation list for its active organization before loading a transcript. Changes to run status refresh existing cards without reloading messages. Both desktop send methods admit one answer per conversation and up to two per provider. Keep the originally granted scopes for an active answer. Added scopes only apply to new requests. License discovery changes diagnostic details without changing authority. Losing an original grant or switching the provider or model ends the answer. Keep a second draft in the same conversation until the admin stops the answer or it finishes. Stop is limited to the owning window and selected stream. Reattach after a window reload from a revisioned snapshot. In SQLite, commit the question with its attempt and commit the final response with the attempt outcome. Recover abandoned attempts as interrupted after a process restart. Never replay a question or write automatically.
- A reviewed Chat launch binds a request ID to one organization, account, connection, source, agent, settings, mode and provider. Resolve the receipt from the original run in the profile. Only runs executed on this desktop can supply Chat receipts, hardening recommendations for review or proof of ownership for an Intune undo. Imported sandbox reports remain read-only history. A missing SQLite receipt may be repaired without starting work. Keep live, dry run and undo history separate. Deleting the conversation leaves its runs and approvals accessible. After deletion, allow a fresh **Undo changes** review from the completed Intune hardener run on the original account, connection and client. Give this review its own request ID, check the source conversation is absent, and retain the parent run ID without restoring Chat. Reject stale linked requests, mixed review IDs and attempts to use a missing receipt as proof of deletion. Preserve revalidation, diff review and typed confirmation. Keep decisions visible across conversations, with the global Runs count labelled for all organizations. Approval stays on the run page. Desktop cancellation is for queued or running work in the active organization. A pending plan requires an explicit decision. Only Agent Team can withdraw its own plan on mission stop or expiry. Same-account reconnection retains local navigation to previous runs. Follow-on runs, selected evidence and approvals remain bound to the reviewed connection. A terminal partial or uncertain change can be marked reviewed locally with an audit event. Preserve its original outcome. Partial rollbacks and proposals retain applied and unattempted counts. Record the dispatch attempt after acquiring the token and before the first Graph write. Cancellation during re-planning or consent, including a recorded unsent request, cannot make a write uncertain. Treat an unmatched dispatch attempt as potentially sent after restart.
- **Ask about this result** opens a completed, supported read-only report from Runs or its Chat card. Keep a linked run in its source conversation. For a standalone report, create or reuse a single-organization conversation on explicit open without creating a launch receipt. A deleted conversation invalidates its selections. Require the original organization, account, connection, client, read classification and grants. Older reports without that binding require a new run, except for previously supported linked device receipts. Exclude dry runs, writes, shared and imported reports.
- Count previews use fixed report schemas and at most 20 named nonnegative integer counts. Show the organization, date, destination and selection before sending. Suggestions only fill the draft. Preserve unrelated drafts and previous deselections. Store only selection references alongside the draft. Recheck the report and destination when restoring, confirming and sending. Include only the question, report title, date and selected labelled counts in model input. Exclude raw account and policy rows, logs, report text, tools and conversation history. Each answer links to the run and allows explicit reattachment for another question. Apply the same one-question, hosted confirmation and history protections as for device rows.
- A completed **Find inactive devices** run can provide a one-question preview of up to 20 distinct devices. Include only selected labels, ownership, last sync, run time and actual threshold context in the evidence. Revalidate the source and destination on send. Every hosted send of selected evidence requires fresh confirmation. Main consumes a single-use offer bound to the question, conversation, selected rows, report and destination. Expire it after five minutes. Preserve structured field names for hosted redaction. Show the question and its answer in the transcript. Exclude both from later prompts, voice history and follow-up planning. Exact supported ownership filters and counts run on the device. Never supply an unselected report, replay an attachment or refresh inventory as a fallback.
- For an explicit investigation, offer a named read workflow or a matching sign-in workflow with audit-log access first. Check which installed workflows cover the request before ranking suggestions. Keep broad keyword matches as suggestions and continue answering. Otherwise a group sign-in failure question can use a fixed sequence of three Graph GETs and a comparison with available local evidence. Require one exact Entra group and a window of 1–30 days. Ask for clarification before any read if more than one group or range could apply or extra filters would be dropped. Keep an individual device or account question in ordinary Chat when a group change is context, as in “Why did Alex’s sign-in fail after joining the Finance group?” Look for a group restriction in the main question, including after a supported rollout or date phrase. A descriptive clause or separate statement about membership supplies context. The parser handles common phrasing. Background details introduced by “For context” or a date can still prompt for a group unnecessarily. Unquoted abbreviations such as “St. Louis” can put the full question in ordinary Chat. Quote multi-word group names and names with periods. A separate instruction such as “Only in the Finance group” still restricts the question. A list of groups or an explicit restriction such as “within the Field Services group” combined with a person or device requires clarification before reads. Keep list commas and recognize sentence-ending periods without splitting account and device identifiers. Group Policy and identifiers containing the word “group” do not identify an Entra group. Questions asking which groups were affected also use ordinary Chat. Read one page each of up to 50 current transitive members and 50 tenant events, then join by stable identifiers. Indicate the limits, uncertainty and snapshot dates. This path has no language model or external tool. Other read investigations retain the bounded tool loop and its existing model and consent checks.
- Intune RBAC create outcomes use host-observed HTTP status. An accepted request or unusable identity cannot establish a completed object. Reject the all-zero GUID and the reserved Default scope tag ID as creation results. Do not send dependent writes or offer undo for an unidentified object. A requirement for approval alone does not establish a submitted request. Use only declared read permissions for planning and preflight GETs. The first independent verification covers only the reviewed creation of one unassigned Server Operations role. On compatible MXC hosts, bind the before-state, audit attempt, Graph request and object ID. Read back the role, permissions, tags and assignments. Compare GUIDs case-insensitively and keep opaque IDs case-sensitive across inventory, receipts, read-back and undo, including assignment dependencies. Preserve the original ID in the reviewed delete request. A pending assignment removal blocks deletion of the role. A later **Check again** only reads Graph. Preserve uncertain outcomes for review. After reconnection, allow an audited read-only check for the original account and client with current access. An operator in the active organization can close an unresolved check locally even after losing read consent. Neither action updates the original write binding. Any undo still requires fresh validation and confirmation.
- Compare wipe access separately using current server selection, principal and access path IDs, scope and coverage on both sides. A matching unassigned role does not revoke access. Missing, truncated or incompatible evidence keeps the assessment incomplete. Compare GUIDs case-insensitively and preserve opaque IDs. Both snapshots must establish the grants and the restrictions that limit them. Missing assignment IDs, principal types, members, allowed or denied actions, scopes, account status, applicable device or user IDs, license data or owner IDs cannot establish a change. Check each application grant against the Graph role catalog. Require a recognized type and platform for each approval policy, consistent across any flat and nested copies, and complete application exclusions. A platform-specific decision also requires evidence of the device OS. Require a supported PIM access type and valid schedule bounds, including an explicit indication for non-expiring eligibility. For applicable scripts, remediations and Win32 apps, verify execution identity, tags, inclusion and exclusion targets. An explicitly empty list is distinct from an absent field. Do not attribute a change in observed access to the role creation.

### Daily administration

The [daily workflow in Chat](gitbook/features/intune-chat.md#start-with-the-morning-brief) builds on administrative threads. It uses existing desktop schedules and the existing run review page.

- Show **Morning brief** on a new chat for one connected organization. Calculate it on the device over a rolling 24-hour window. Only use desktop reports bound at admission to the active tenant, account, connection and client. Keep older, unbound and sandbox reports in Runs. Separate pending decisions from completed checks. Compare documented numeric fields from matching agent versions, manifests and settings. Use the latest non-overlapping baseline at or before the window, or the earliest comparable report inside it. Link both observations. Missing counts remain unknown. An increase describes the saved reports' coverage and does not establish a tenant-wide change.
- Surface increases, failed checks and overdue or paused local read schedules in **Monitoring**. Recompute on state changes, time boundaries and return to the window. A later successful check for the same agent clears its failure alert even after a version or settings change. Exclude remote and moving schedules from local timing. Do not start a schedule, send a notification or contact a service just because the brief is visible.
- **Brief me in Chat** adds saved configuration differences and run references. Scan up to 5,000 local timeline entries and omit baseline snapshots and timestamp-only changes. When the history is truncated, report only a lower bound or an inconclusive count. Limit requested resources to the grants held at admission, even when new permissions arrive during a turn. **Investigate now** adds at most one page of 50 sign-ins, 50 directory events and 50 enabled guests per source with existing access. Bound events to the last 24 hours. Evaluate the last recorded guest sign-in attempt separately against the configured inactivity threshold. Exclude unusable observations, disclose gaps and suggest installed workflows only. Neither turn needs provider setup, a model or hosted consent. Do not record a hosted-send approval for a briefing. Exclude both sides of each turn from later model context. A suggestion carries no approval and no target list. Only a run from the same connection can suppress a duplicate guest suggestion.
- A request for one noncompliant device can read Intune by an exact name or managed-device ID. An exact-device check in plain desktop Chat needs no model setup or hosted consent. Exclude both messages from later model prompts. Keep fleet questions such as “Investigate compliance issues for Windows 11 devices” in ordinary Chat. Require unique identity before following related records. Read one page per source, including setting states for at most four affected policies. Preserve noncompliance, error, conflict and failed states independently for policies and settings. Correlate configuration and Autopilot observations, Entra registration and recent Defender evidence by stable IDs. Show failed, truncated and inaccessible reads as gaps. Never infer causation from a matching event.
- For a reviewed **Stale guest cleanup**, recheck the original connection before dispatch. Send each reviewed PATCH at most once, even if Graph returns HTTP 429. Invalidate affected caches immediately after apply and before verification, including on partial or failed attempts. Persist the apply result with an unverified outcome before read-back. Use the existing Entra read grant to check only successfully dispatched, reviewed guest IDs, up to 50. Require the exact guest identity and disabled state. If Entra initially returns enabled, allow one more read after a shared delay within the original verification deadline. Keep different, unknown and partial outcomes visible for local review. Do not retry a write during verification. Plain text and Markdown reports include the separate verification outcome and per-account observations.
- **Incident record** pairs observed status and counts with a user-authored resolution. Save on explicit request for eligible finished desktop runs. Keep up to 200 notes of 2,000 characters for each tenant, account and client in local SQLite. Guard edits and deletions by the revision that supplied the draft and the current connection. Confirm before discarding a draft from the drawer. Only fetch note text when the drawer opens. Exclude notes from model prompts, transcripts, run reports and deliveries. Allow search, explicit reuse as a draft and confirmed deletion. Keep notes after run or conversation pruning and remove them with the organization's local data or profile.

### IT teams stage

Agent Network ([#349](https://github.com/OpenAdminOS/OpenAdminOS/issues/349)) is planned for two admins in one organization to exchange questions, read-only task requests and feedback through their own agents. The pilot requires verified connections, reviewed replies and a separate local decision to run a workflow. Later stages cover peer review, shared investigations and limited automation. This work has no release date and does not block v1.0.

### Systemic concerns to track

- **Agent execution lifecycle (v0.5.1)**: all Microsoft interactive sign-ins have a five-minute deadline. Runs explicitly show when Microsoft sign-in is needed; Cancel stops the wait and prevents subsequent work. The system browser does not report window closure, so closing it requires explicit run cancellation or deadline expiry. Scheduled runs fail with manual sign-in instructions instead of opening a browser. Startup marks interrupted queued/running records failed without replaying writes or discarding pending approvals. Cancellation preserves outcomes for requests already dispatched and never implies their remote effects were reversed. See `docs/agent-run-lifecycle-audit.md` for the original findings and regression coverage.
- **Trust messaging consistency**: single source of truth across all surfaces (see §3)
- **Hosted-provider flip UX**: the moment an admin switches from local to hosted is the most important UX moment in the app
- **Documentation surface**: in-app help, web docs, GitHub issues, Discord: needs a coherent answer before launch

---

## 6. Mockups

`docs/mockups/index.html` is the click-through prototype index. Open each screen in a browser to see the design language in motion.

| File | Screen | Status |
|---|---|---|
| `01-onboarding.html` | Historical blocking first-run setup | ⚪ Superseded |
| `02-msal-consent.html` | Graph permissions screen | ✅ Done |
| `03-agents-grid.html` | Home / agents list | ✅ Done |
| `04-live-run.html` | Live run modal overlay | ✅ Done |
| `05-diff-confirm.html` | Write-agent diff confirmation | ✅ Done |
| `06-error-states.html` | 8 error patterns reference | ✅ Done |
| `07-llm-provider.html` | LLM provider configuration | ✅ Done |
| `08-tenant-switcher.html` | Multi-tenant management | ✅ Done |
| `09-registry.html` | Community agent registry browse | ✅ Done |
| `10-empty-states.html` | First-time user empty states | ✅ Done |
| `11-multi-tenant-chat.html` | Multi-tenant Intune Chat scope review and result artifact | ✅ Done |
| `12-workspaces.html` | Single-tenant Workspaces investigation surface | ✅ Done |
| `13-v0.4-one-surface.html` | Interactive Chat-first, single-contextual-rail UX exploration | 🟡 Proposed |
| `14-v0.4-implemented-review.html` | Interactive review of the implemented three-destination navigation and full-text Chat history drawer | ✅ Done |
| `15-contextual-setup.html` | Chat-first contextual tenant and provider activation | ✅ Done |
| `16-training-conveyor-concepts.html` | training.openadminos.com direction exploration (conveyor metaphor) | ⚪ Superseded |
| `17-training-railway-concepts.html` | training.openadminos.com style exploration (railway metaphor, four styles) | ⚪ Superseded ("Flap Hall" chosen) |
| `18-baseline-rollback.html` | v0.5 baseline drift, field-level evidence, and typed rollback confirmation | ✅ Done |
| `19-fleet.html` | v0.5 multi-tenant fleet drift status and per-tenant write confirmation | ✅ Done |
| `20-mcp-gateway.html` | v0.5 gateway settings, pairing, connected clients, and pending external proposals | ✅ Done |
| `22-office.html` | Office room, original persona avatars, and assignment briefing | ✅ Done |
| `21-telemetry.html` | Historical v0.5 Privacy design | Retired |
| `27-calm-shell.html` | Calm shell desktop redesign | ✅ Done |
| `28-logo-explorations.html` | Logo concepts; concept A (oa ligature) shipped | ✅ Done |
| `29-first-run.html` | Two-choice welcome, pilot mode, and connected-stage summary | ✅ Done |
| `32-connections-first-run.html` | Model-first launch, Chat without an organization, inline service connect, Connections page, organizations, Jamf Pro pattern | Direction approved 2026-11-08, not built |
| `34-data-policy.html` | Data policy: data classes against Local, Confidential and Hosted, IT-locked rows, masking in the strip, Chat and run activity, blocked and unclassified states, what an agent reads | Proposed 2026-11-18, not built |
| `35-personal-agent.html` | Personal agent: name and persona, access grants, SKILL.md skills library, Save as skill, learning proposals, recurring read-only checks and daily brief | Proposed 2026-11-18, not built |

When implementing screens in production code, port the design tokens from `_design.css` to the production app's theme system (Tailwind config or CSS variables in the global stylesheet). Build the components listed in §3 as proper React components, not as one-off implementations per screen.

### openadminos.com/benchmarks (decided 2026-08-31)

The training status page and the `training.openadminos.com` subdomain were
removed on 2026-08-31: a live view of our own pipeline served us, not the
admin evaluating the product. It is replaced by a `/benchmarks` route on the
main site, linked from the landing page and the primary navigation.

- **Purpose**: show an admin that a local model is sufficient for their daily
  work. OpenAdmin 8B is measured against hosted frontier models on identical
  Microsoft 365 administration tasks, scored mechanically.
- **Data**: the page renders exclusively from
  `web/src/data/benchmarks/public-data.json`, generated by
  `model/site-benchmarks/export-benchmark-data.mjs` from scored runs in
  `model/eval/results` and validated at build time. No hand-transcribed
  numbers, and no build-time fetch from a sibling folder.
- **No invented figures**: where a value was not disclosed by a vendor or not
  measured by us, the page says so. Cost is expressed as measured output
  volume, never as a currency figure we cannot verify.
- **Stated limits**: the page carries its own caveats: the task set is ours,
  the hosted models were reached through assistant CLIs rather than raw
  endpoints, the scorers are mechanical and imperfect, and the timing subset
  is smaller than the scoring set.
- The design-history mockups (16/17) remain; they document a direction that
  was built and then withdrawn.

---

## 7. Open questions

These are explicitly unresolved. Don't pick a default without asking.

- **Sub-branding inside the product**: OpenAdminOS is the project name; should the desktop app's window title also say "OpenAdminOS," or is there a layer of brand inside the product (e.g., "OpenAdminOS by OpenAdminOS")?
- **Agent signing**: who signs? Author signs and we verify? We counter-sign trusted agents? Implications for the "verified author" badge.
- **Hosted-LLM API key storage**: OS keychain is obvious for personal use, but what about MSP scenarios where multiple admins share a workstation? Per-user or per-workstation?
- **Telemetry, if ever added**: what's the minimum viable opt-in design that doesn't betray the local-first promise?
- **Registry moderation**: when an agent is malicious or broken, what's the takedown / flagging process? Who decides?
- **Manifest intended-purpose field**: should `manifest.yaml` gain a declared purpose category so registry QA can enforce the EU AI Act use rules mechanically instead of by review alone? This adds public manifest API surface.

---

## 8. Out of scope (for now, possibly forever)

- Hybrid AD agents (the audience and patterns are different enough to be a separate product)
- General Intune/Entra admin consulting features (this is an agent runner, not an admin tool)
- A web-hosted SaaS version of the app (would betray the local-first positioning). The paid hosted team service in §8b is not this: it coordinates approvals, roles, and audit between desktops, never runs agents, and never holds tenant tokens.
- Agents for non-Microsoft platforms (AWS, GCP): possibly later, but the v1 thesis is depth-in-Microsoft, not breadth
- Agent-authoring inside the desktop app (authors use their own editor + the SDK; the app is a runtime, not an IDE)
- Defender for Endpoint device actions (isolate machine, live response, etc.). These use the separate `api.security.microsoft.com` API rather than Microsoft Graph. v0.5 is Graph-only; Defender is a read/report surface (alerts, incidents, Secure Score), not an action surface. Revisit if there is demand for a second non-Graph client.
- Third-party configuration baseline content (for example OpenIntuneBaseline). Decided 2026-08-29: OpenAdminOS ships no bundled or derived third-party baselines, ever. Baseline content is user-generated only, via own-tenant exports.

---

## 8a. v0.5 capability surfaces

v0.5 adds four capability areas on top of the drift timeline; each maps to an acquirer-visible signal.

**Governed MCP write-gateway.** A local, loopback-only (127.0.0.1) MCP server, off by default and bound to exactly one tenant at enable time. External AI clients get the same read-only tool allowlist as Chat. The Graph write proposal tool is `propose_write_plan`: proposed actions are validated against the bundled Graph endpoint catalog (unknown endpoints rejected), turned into a standard `WritePlan`, and queued as an `external-proposal` system run that requires the normal typed confirmation in the desktop app. No external client can apply a change; a proposal can only be reviewed, confirmed, or rejected by a human. Apply is fail-stop and shares the rollback apply path.

*Client identity.* Each client is paired in Settings, Gateway under a name the admin gives (Pair client). Pairing creates a client record (id, name, created time, SHA-256 hash of the client's own token); the token is shown once and stored nowhere, and a presented token is hashed and compared with every record in constant time. The name on a proposal and in run history comes from that record; the tool takes no client name. A client reads only the status of its own proposals. Revoke removes the record, so the token stops working on the next request; disabling the gateway revokes every client, enabling it for another tenant drops the clients of the previous one, and disconnecting the bound tenant turns the gateway off, unbinds it and revokes every client, so connecting the same tenant again never brings old clients back. Enabling checks, under the state file lock, that the tenant is connected and open, or is refused with "That organization is no longer connected on this device, so the gateway was not turned on. Select a connected organization, then turn on Enable gateway again.", shown as is in Settings, Gateway. Every request also reads the config: unless the gateway is on and bound to the tenant its listener was started for, it gets HTTP 403 with code `gateway-off` (off or unbound) or `gateway-other-organization` (bound to another tenant) and a message to turn the gateway on in Settings, Gateway and pair again, whatever the token. A request is authenticated from its headers before its body arrives, so every tool, reads and `propose_write_plan` alike, checks again when it runs that the gateway is on, bound to the listener's tenant and the client still paired; otherwise the tool returns the same designed refusal (`unpaired-token`, `gateway-off` or `gateway-other-organization`) as a tool error, and nothing is read or queued. A listener start checks the binding as written right before it starts, and a stop that lands while a listener starts closes it once it is up, so a Disconnect during an enable leaves no listener. The single shared token of earlier versions is not migrated, because every client held it and their names were self-reported: on upgrade its hash is kept and the raw token removed from safeStorage, a client that still presents it gets HTTP 401 with code `legacy-shared-token` and a message to pair again in Settings, Gateway, and client records from that time are listed with "Pair again" until they are paired again under the same name or revoked. Pairing, revoking, enabling, disabling and that upgrade step run in one queue in the gateway service, and each reads, changes and writes the gateway config in one host update under the state file lock (`updateGatewayConfig`), so overlapping changes never write snapshots over each other and a change never writes back a config that a tenant removal replaced: a pairing in flight while Disconnect turns the gateway off is refused with "Enable the gateway before pairing a client." Tenant removal applies the same unbind change inside its own lock. Token checks read the config through the upgrade step. Proposals queued before the upgrade carry no client id, so no client can read their status; they stay in the desktop app for review.

*Proposal limits.* An identical proposal (same client, tenant and plan digest, the SHA-256 of the canonical ordered Graph requests, so titles and labels do not count) that is already awaiting confirmation is not queued again; the tool returns the waiting run with status `already-awaiting-confirmation`. A client may have at most 5 proposals awaiting confirmation (`GATEWAY_PENDING_PROPOSALS_PER_CLIENT`), and after the admin rejects a proposal the same plan from the same client is refused for 15 minutes (`GATEWAY_REJECTED_PROPOSAL_COOLDOWN_MS`). Both refusals return a tool error with status `refused`, a reason (`pending-limit` or `rejected-cooldown`) and a message that says what to do, and are recorded in the audit log as `gateway.proposal.refused` (source `gateway`, initiator `gateway`) with the client, reason and plan digest.

*Paired-client device control.* In Settings, Gateway, the admin can opt each paired client into device control after an inline confirmation. Device control is off by default for each paired client, including existing pairings. Opted-in clients see the plain `portal_*` and `desktop_*` tools that pass the same platform, install and managed policy gates as Chat. The bound tenant must also be the active, connected organization for portal control. Desktop control applies to this device. Native helpers are private to the desktop host. Held portal writes appear in Runs with the paired client name and wait for typed review.

*Review and limits.* Gateway requests use the same session approval, action confirmation, capture consent, stop and audit paths as Chat. The shell's Review button opens the confirmation window. View requests opens the read-only Requests from paired clients drawer. Its rows can reopen the confirmation window. Closing either surface leaves requests pending. A client cannot replace a session from another origin. The existing session must stop before the client can start one. Revoking the client, turning its access off, disabling the gateway or switching the gateway's tenant ends the affected sessions. Each client can make up to 60 device control calls per minute, including status polls. A tool call waits up to 50 seconds for a decision, then returns a request ID to poll with `device_control_status`. Only the originating client can retrieve it. Undecided requests expire after two minutes. Capture is available when hosted captures are allowed, and each PNG requires Send to the paired client. Text results are fenced as untrusted content. OpenAdminOS treats every paired client as a hosted destination because its model location is unknown. All tool results use Chat's hosted redaction categories, the bound organization's redaction switch, and IT policy locks. Recognized secrets are removed even when the organization switch is off. Pseudonyms stay stable for each client and are stored locally. Revoking a client, disabling the gateway, or changing the bound tenant clears the affected maps. Tool arguments restore known pseudonyms before validation, and an unknown pseudonym prompts the client to read the value again. The desktop review continues to show real values. If an enabled category leaves residue, the call returns a tool error and withholds the original result. Redaction applies to text. PNGs still require capture consent and are sent as approved. Audit records include the paired client identity, capture hashes, and whether redaction was enabled and how many values were replaced on each tool call.

**Retrieval.** Local documentation grounding ported from the model bench's `retrieve.mjs`: a locally installed index (Intune/Entra/Defender docs, matched to one embedding model) is cosine-ranked against the question, with source-file provenance on every hit. Query embedding hits a loopback embedding server and refuses any non-loopback endpoint, so a local provider never sends the question off-device. A missing index is a designed "not documentation-grounded yet" state, not an error. Index distribution uses GitHub release assets on a dedicated `docs-index-<date>` tag: release assets allow files just under 2 GiB and are downloaded with no bandwidth limit or charge, which suits a 264 MB index, while the marketing host caps static uploads at 100 MB on its lower tier and bills egress on blob storage. The index ships on its own tag so it can be rebuilt on the documentation's cadence without cutting an app release, and `scripts/publish-docs-index.mjs` generates the SHA-256 manifest and creates the release. Downloads are hash-verified and staged before replacing a working index. Machines without network access install the same files from a folder.

Query embedding reuses the Ollama instance the app already manages (`nomic-embed-text`, 768 dimensions, matching the index) rather than supervising a second embedding server, and refuses non-loopback endpoints.

**Fleet.** For installs with two or more tenants, a Fleet view aggregates each tenant's active baseline, drift counts, and last capture time, filterable by tenant group. Multi-tenant runs keep per-tenant confirmation for writes.

## 8b. Open core and paid features

OpenAdminOS is open core. The desktop app is MIT and fully functional on its own. Optional paid features for teams are built separately and are not part of this repository.

**What stays free.** Nothing a single admin uses today moves behind a paywall: multi-tenant chat, multi-tenant jobs, tenant groups, Fleet, drift and rollback, the MCP write-gateway, and local audit export stay free.

**Code boundary.** This repository never contains paid code and never references it through git submodules. Where paid features plug in, it ships a no-op stub package, `@openadminos/enterprise`, with a documented, versioned interface, so a build from this repository is the complete free app. Contributor builds and CI never need access to anything private. Official signed builds include the paid module; it stays dormant until the app holds a valid licence, which the app checks offline against a public key built into it.

**Agent Network proposal (#349).** The feature depends on the team extension point (#153). Live messaging requires separate approval of expanded payload categories, routing metadata, retention and explicit Network consent under the trust rules below and the repository hard constraints. Joining a team alone grants no messaging permission. Until approval, prototypes use synthetic data and a local fake relay.

**Local rehearsal (2026-12-31).** In a development desktop started with
`OPENADMINOS_AGENT_NETWORK_REHEARSAL=1`, open Agent Team → Review inbox →
Open example inbox. This isolated SQLite relay uses two fixed synthetic
profiles. It compares both parties to the relay sessions and binds each
receipt to the organization, admins, agents, conversation, message ID and
content. Identical retries reuse the receipt across restarts. Changed
content for that ID or a revoked peer is refused. Receipt, acknowledgement,
a local count on fictional data, review of the exact reply and simulated
delivery are separate. No tenant, model, live relay or Agent Team job is
invoked. Progress and errors stay local. The packaged app has no relay IPC.

**Trust rules for paid features.**
- Dormant paid code makes no network calls. Nothing leaves the device for the team service before an explicit team join, which names the service in its trust messaging.
- Paid code reaches tenant data only through host APIs, never tenant tokens, provider credentials or the keychain. Tenant tokens never reach the team service; Graph calls and LLM prompts run on the admin's device, or in a sandbox the customer runs on their own infrastructure (see below).
- Every write still goes through diff confirmation (hard constraint #2). Multi-person approval only adds reviewers; the requester's diff review and typed confirmation are never removed, and the final apply runs on a desktop.
- **Hard constraint #1 exception (decided 2026-11-01).** After an explicit team join, end-to-end encrypted approval and audit payloads may leave the device for the team service, even when a local provider is selected. The service sees only the routing metadata it needs; payload contents are always ciphertext. The status strip then shows "Team service · Frankfurt · end-to-end encrypted". Leaving the team stops all team traffic.
- Docs state plainly that official builds include closed-source paid modules that stay off without a licence, and that building from this repository gives a fully MIT app.

**Extension point (#153, built 2026-11-14).** `packages/enterprise` holds interface version 1 (`EnterpriseModule` with `interfaceVersion` and `activate(host)`), the frozen `EnterpriseHost` (licence entitlement, IPC handlers under `openadminos-enterprise:` with bounded JSON input, settings sections, the status strip entry, the module's own storage file, log), the offline licence check and the no-op default module; its README documents names, bounds and resolution. A licence is an Ed25519 token (`licenseeId`, `features`, `notBefore`, `expiresAt`, `graceSeconds`) read from `<user data>/enterprise/licence.token` once per launch. Without a valid licence the main process resolves and imports nothing, so no module code runs. With one it loads `@openadminos/enterprise-module` when installed, else the stub, and does not activate a module built for another interface version (`EnterpriseInterfaceVersionError`; the module is imported before the check). The host boundary is by contract until the module runs in a separate process: the module shares the main process, and the tests cover the host surface. The licence file is checked for size before it is read. The licence is checked again just before `activate`, in case it lapsed while the module was imported. When the grace period ends during a session (or the clock moves back before `notBefore`), an unref'd timer that checks the whole window at least every 15 minutes, and a check on resume from sleep, revoke the module at once (handlers removed, renderer notified) and then runs its `deactivate`, bounded to two seconds like quit; its IPC calls are refused from then on. The storage file is read with the same size check as the licence file. The main process stores the final state before telling the renderer to read it, for every outcome. The status strip shows the module's entry, or "Team features on", only while a module is active; a refused licence, an unreadable licence file, a licensed build without the module, another interface version, a load error or a failed start shows "Team features off" with the reason and the fix in its tooltip, and no licence shows nothing. A test fails on any change to the interface declarations (`api/interface-v1.d.ts`). Paid UI is declarative and drawn by the public renderer (decided 2026-11-15): a module gives Settings sections a body from a closed set of elements (status, text, notice, field, select, button, list) and offers schedule targets the agent schedule card shows under "Where it runs"; the main process checks every body, action input and reply, buttons and targets call module UI actions (their own channels and registry, apart from IPC handlers) whose failures come back as notices with the reason, and no paid code runs in the renderer. The host checks every action input against the UI it gave the window (the button is in the section's current body, values fit their fields and selects, a typed phrase was typed, a schedule target is offered, enabled and eligible), keeps each section body with a revision so a late reply never overwrites a newer body, and the renderer checks every reply again with the same check. Module text cannot use This computer or the app's own trust phrases, invisible formatting characters are refused, a danger button always asks first, and its confirmation names the team features module and says it does not approve a tenant change. A schedule runs in one place (decided 2026-11-15): a move is one main process step. The module takes the choice; only when it then reports the schedule at the chosen place does the app turn the schedule on this computer off in place (it is never deleted, and keeps its organization, interval and notification settings) or back on when This computer is picked, and anything else changes nothing here and says so. The card shows where the schedule runs as the module reports it, marks each module place as the module's, and, when the module reports another place while the schedule here is on, shows "Turned on here and on" that place with Turn off here; the scheduler does not run such a schedule here until it is resolved. Reserved phrases are matched on normalized text (punctuation and symbols read as spaces), in module text, section titles and the status strip contribution, and format and ignorable characters are refused. Each module place is paired for one organization and is offered, and accepted by the host, only for a schedule of that organization (decided 2026-11-16); a schedule that is moving or that a module place runs keeps its organization, and a new schedule here for such an agent is made only under the place's organization; a module holds at most 32 places. A place can also report agents it runs from its own configuration (any move of those is refused until they are removed there) and agents whose place is not certain (treated as running there: nothing moves, and the card shows the module's recovery). A schedule moves away only once it exists here: without one, the card offers no module place and the host refuses moving away before the module is asked; moving back is allowed without one, changes nothing here and says to turn on Automatic runs, and moving back with one turns it on. While a move runs, the card holds its own controls and the app refuses deleting the schedule here. A schedule choice answers with a notice only; a reply body there is refused. The app keeps the last placements the module reported (`<user data>/enterprise/placements.json`, with a last good copy), and they loosen only on confirmation: a kept placement goes only when the module reports the agent here for a place it still offers, or after a move back the handoff confirmed; a move away is kept on disk as not certain before the module is asked. Until the module reports in a session, and while team features are off, a schedule kept as running elsewhere does not run here, and its card says "Last known to run on <place>" ("which is no longer paired here" when the place is gone); with team features off, or for a place no longer paired, it offers Run it here after typing RUN IT HERE, refused while a module still offers the place. A placements file that cannot be read holds every schedule, wherever it last ran: the hold is kept on disk (the damaged files are moved aside, not overwritten), no module report ends it as a whole, and it ends per agent only when the module reports that agent here in a session or the admin chooses Run it here after typing RUN IT HERE; the card says so, with Run it here as the step. A card shows a kept place, with its step, whenever the module does not name the agent; a placements file that cannot be saved has its own notice. The app keeps up to 2000 placements, more than one report can name (500 each in current, alsoRunsOn and uncertain), and never drops one silently: a report past the bound keeps what it names, holds every schedule the same way (titled as places that could not be kept), and logs it; a move away is refused before the module is asked when no more can be kept; and past 2000 taken back schedules the ids of agents no longer installed are pruned, so releases never run out (an agent installed again is held again). Only an explicit report of this computer in `current` counts as here: an agent the module leaves out is shown at this computer, but after a move away it stays held as not certain, with a notice that it may run at the chosen place and the step, and a move back without that report turns nothing on. When the module leaves an agent out that the app keeps on a place the module still offers, Where it runs shows that place as current, so This computer can be chosen to ask the module to move it back. A confirmed move back releases a held schedule before the reply; when the app cannot release it (only while the installed agents are not read yet), the move back answers that the schedule does not run here yet, with the step. The check is installed right after the app state is opened, before anything else starts. Interface version 1 stays open until the first release that loads a module. Settings shows each registered section above About. Interface version 1 also lends `organizations.list()` (id, name, tenant id), `agents.readOnlyCatalog()` (id, name, scopes, manifest hash) and `sandboxes` (list, pair, sync, assign, unpair, status) with bounded JSON and named errors; no token, key or secret crosses it. Open: the release public key, the private package name, how a licence is installed, and whether the module runs in a separate process for isolation beyond the host object (all marked TODO(ugur)).

The status strip uses the newest team status request. If that request fails, it displays **Team status unavailable** with instructions to restart the app. A successful refresh clears the notice.

**Mobile companion (hard constraint #5 exception).** iOS and Android apps pair with the admin's own desktop instances. The desktop stays the host for tenant tokens, Graph calls, run history, and every write; typed write confirmation and the final apply stay on the requester's desktop. Tracked in #139.

**Sandboxes on your own infrastructure.** Probes, capability and context lookups, and model prompts use a direct loopback connection without system proxies, DNS for localhost, or redirects. The configured origin stays fixed for the run. The sandbox rejects Ollama model names ending in `:local` because Ollama can route that suffix to a different, cloud-backed `:latest` tag.

This service is off by default. A customer configures it separately for one organization and tenant. The desktop never installs or starts it. Scheduled agents can run in a sandbox on infrastructure the customer runs themselves, with a local model there, so schedules keep running while the admin's computer is off. Tenant data and prompts go to that infrastructure and nowhere else; nothing goes to OpenAdminOS, and the status strip names the sandbox. The one exception is a report the customer sends to a delivery destination they configured on the sandbox (decided 2026-11-14): delivery is off until configured, the destination is fixed in the configuration and never chosen by the model, and the delivered message is built from the run's structured result, not from free model text. The first version is read-only: a sandbox cannot change a service, and every change is still confirmed and applied on the desktop (hard constraint #2). It refuses to run when its identity holds a permission that can change the tenant, a tenant-wide directory role, or a permission no configured agent needs, and when the model is not served on the sandbox itself. The desktop app stays the only user interface (hard constraint #5); the sandbox host is a non-interactive service started with a configuration file. Its only other options are a setup check (`--once`) and unpairing while the service is stopped (`--unpair`). A sandbox does not reuse the desktop sign-in; it has its own identity in the tenant, granted by the customer, with a certificate (the `graph-application` auth source). The host that holds that identity, calls Graph and writes the audit record is open source and free, because paid code never holds tenant tokens; pairing a sandbox with a licensed desktop, assigning schedules to it from the desktop, and bringing results and audit back are paid (decided 2026-11-14). Schedules written in the host's own configuration file stay free; unpairing a sandbox from the desktop stops only the schedules assigned from the desktop, and the desktop says that schedules in the sandbox's own configuration keep running. The pairing protocol and its verifier are public like the host; the paid value is managing sandboxes from the desktop, not a technical lock (decided 2026-11-14).

Run history separates the computer executing the agent from the model destination. Failed sandbox and portable skill runs never offer a different desktop provider for model fit recovery. Desktop runs save the provider name, locality and selected paired machine names at admission. Earlier paired runs without names show a generic encrypted-link description. Ollama Cloud, off-device servers and sandbox models use their recorded destinations even after a provider change.

The sandbox partitions run records, cursor state, health and audit by organization, tenant and sandbox ID even with pairing disabled. Unpairing retains those histories. Re-pairing a different combination never serves the previous records. Unpartitioned development data stays untouched and is excluded from sync.

The protocol lives in `packages/pairing`: one desktop per sandbox in the first version, a pairing code the admin types into the desktop that pins the sandbox's TLS key, Ed25519 signatures over canonical JSON, and signed audit checkpoints at the end of every batch, so the desktop accepts sandbox audit rows only as a verified continuation of what it already holds. Its TLS certificates are built with a small encoder in the package rather than a new dependency. After an integrity failure the recovery is pairing again.

The desktop keeps its schedule interval range of one minute to 365 days. Sandbox schedules require 15 minutes to 31 days. Before a move to a sandbox the card checks the saved interval and the main process compares it with the requested interval. An out-of-range or stale choice cannot start a move. Moving back preserves the desktop interval. The card hides the desktop model and usage forecast while a schedule runs elsewhere or its placement is uncertain.

Every audit event must match the signed pairing’s tenant, organization and sandbox before the desktop saves the batch or advances its checkpoint. Run and audit pages are capped at 16 MiB of UTF-8 JSON including the envelope. Each cursor and signed checkpoint ends at the last delivered item. A single oversize run is reported by ID and retained on the host. A single oversize audit event stops sync without advancing the checkpoint.

The desktop side of pairing and sync verification is public too (decided 2026-11-15): `apps/desktop/electron/sandboxes/` holds the desktop's device key and TLS client certificate in the secret store, pairs only on a private address and only for a connected organization whose tenant the sandbox is configured for, checks the TLS pin against the code, verifies the signed pairing record and every audit batch, keeps the verified sandbox audit rows apart from the desktop's own audit chain with one desktop audit event per accepted batch, imports runs from an allowlist of fields and marks a run `attestedBy` only when its finished event is in the verified rows, and signs schedule assignments for read-only agents. The paid module only decides when to call it and draws its UI, through the `sandboxes`, `organizations` and `agents` capabilities of the extension point; nothing runs on a timer, so without a paired sandbox and a call no connection is made. Run detail says "Verified against <sandbox>'s audit chain" or "Reported by <sandbox>, not verified". A run counts as verified only when the newest verified `sandbox.run.finished` or `sandbox.run.rewritten` event for it names its agent, status and the digest of the record as received (`runRecordDigest`); a verified run is replaced only by a record verified against a newer event. Sandbox calls are gated on the sandbox's organization being connected, not on it being the active organization, because a sandbox runs while another organization is active; each call names its organization, and sync, assignments and status run under that organization's tenant lease, so Disconnect aborts and drains them.

**Managed configuration (local policy file, #176, 2026-11-09).** Reading a policy file on one device is free core; central distribution, MDM-delivered keys and fleet reporting are team features and not built here. The app reads `policy.json` once per launch from a machine path (macOS `/Library/Application Support/OpenAdminOS/`, Windows `%ProgramData%\OpenAdminOS\`, Linux `/etc/openadminos/`) and a user path (macOS `~/Library/Application Support/OpenAdminOS/`, Windows `%APPDATA%\OpenAdminOS\`, Linux `~/.config/openadminos/`); the machine file wins key by key. Format: `schemas/policy.schema.json` (version 1) with `allowedProviders`, `defaultProvider`, `defaultModel`, `allowedPublicReferences` (empty list allows none), `appRegistration` (`clientId`, optional `tenantId`, `label`), `skipFirstRunScan`, the Nova keys `novaVoiceModes`, `novaInstructions`, `novaCapabilities`, `novaMemory` and `novaScreen` (see the Nova screen questions and profile sections) and `lock` (setting keys; without it every key the file sets is locked, `[]` locks nothing). Enforcement is in the main process: the provider list leaves out what the policy does not allow, and setting, testing or building a model for such a provider is refused (`ManagedPolicyError`), so Chat, agents, schedules, Office, Nova and drafts all follow it; a locked provider is the only provider and a locked model the only model of it; the MCP host never connects to or calls a public reference the policy does not allow, and the Marketplace hides it; a locked registration is the only one sign-in accepts and cannot be removed. An allowlist that includes `ollama` allows Ollama Cloud models and aliases on a signed-in Ollama. Each Chat send to one requires the usual hosted confirmation. To exclude cloud models while keeping Ollama, set `defaultProvider` to `ollama` and lock `defaultModel` to an installed model that runs on the device. The lock pins the model name. To exclude Ollama entirely, omit `ollama` from `allowedProviders`. Unlocked defaults apply until the admin changes them. Problems never pass silently: every problem names the file, line and reason in Settings, Providers (IT policy panel) and in a one-time notice per set of problems; a file that is not JSON applies nothing, an invalid key is not applied, and an unknown id in an allowed list is dropped from the list (a typo allows less, never more). The configuration audit records `policy.loaded`, `policy.changed`, `policy.removed` and `policy.invalid` once per change, and provider or model changes made by the policy with `setByPolicy`. First run: the scan checks and offers only allowed providers and keeps the policy's provider selected; with `skipFirstRunScan` and a `defaultProvider`, launch runs the scan's bounded check of that one provider, and when it is ready the scan is skipped and the first run opens at Connect Microsoft 365, then Chat. Changes to the file apply at the next launch; there is no file watcher. Unpackaged builds may point the paths elsewhere with `OPENADMINOS_POLICY_MACHINE_PATH` and `OPENADMINOS_POLICY_USER_PATH`; smoke and capture launches ignore policy files. IT admin guide: `docs/gitbook/getting-started/managed-configuration.md`.

On macOS, `macosMcp.browserElementPicks` is a boolean in `policy.json`.
Set `{"macosMcp":{"browserElementPicks":true}}` to allow Nova's read-only
browser picker. Omit the key or set it to `false` to keep browser picks off.
Settings shows the value when configured, and the configuration audit records
it with the macOS MCP policy.

---

## 9. Adjacent products in the OpenAdminOS portfolio

For context: these exist or are in flight, and may interact with OpenAdminOS over time:

- **TenantPDF** (tenantpdf.com): hosted SaaS for branded tenant documentation PDFs. Future integration: OpenAdminOS run reports could export via TenantPDF.
- **IntuneDocumentation** (legacy): frontend PDF generation tool.
- **IntuneGet-FrontBackend** (legacy): multi-tenant auth experiment.
- **IntuneTUI** (deprecated): terminal-based Intune tool. The lesson from this project drove OpenAdminOS' decision to use a desktop GUI instead of a terminal: admins are not developer-y enough for TUIs as a primary surface.

OpenAdminOS is the flagship community project. The others are either narrow paid products (TenantPDF) or instructive prior art.

### Agent Team release version (2026-09-11)

Agent Team shipped in **0.6.0**. The maintainer approved **0.6.1** as the
follow-up release for guided teammate setup, native office fullscreen, workflow
evidence fixes, and Windows reliability and provider-launch hardening. Product
packages, internal dependency pins, and lockfile metadata use 0.6.1. The
evidence-review and script-draft workflows retain their 0.6.0 minimum because
that version introduced team task context. Publication requires green release
gates, signed Windows and macOS installers, Linux packages, checksums, and apt
deployment. Native Agent Team flows and visuals were verified on Linux, macOS,
and Windows; live tenant sign-in and signed installer upgrade checks remain
separate from that isolated-profile evidence.

### Approved v0.5.1 release recovery (2026-09-06)

The maintainer explicitly approved restoring package versions to 0.5.1 while
retaining the lifecycle and signing fixes, moving the previously unpublished
v0.5.1 tag to the corrected CI-verified merge commit, and withdrawing the
mistaken v0.5.2 GitHub Release into draft while preserving its tag and assets.
The corrected v0.5.1 becomes the latest public release and apt package.
This is a one-time approved exception, not permission to move other tags or
reuse v0.5.2 for different source. Installed v0.5.2 copies do not automatically
downgrade; users requiring 0.5.1 must install it explicitly.

The maintainer approved deleting the remaining v0.5.2 draft release on
2026-09-11 while retaining its tag. The draft and its attached assets were
removed; published releases remain available.

### Cache and Nova release version (2026-09-13)

Cache and Nova ship in **0.6.2**, following the published 0.6.1 release.
Workspace versions, internal dependency pins, installer filenames, and updater
metadata advance together so existing 0.6.1 installations can detect the update.
The published v0.6.1 tag and its assets remain unchanged. This release includes
the shared Cache page, Nova voice and web research, reviewed connector delivery,
and formatted conversation results. Windows and macOS artifacts must be signed,
macOS must be notarized, and Linux packages must include checksums and signed apt
metadata. Live connector delivery and microphone checks on user devices remain
separate from automated regression and packaging verification.

### v0.6.3 CLI provider expansion

GitHub Copilot CLI and Google Gemini CLI join the existing Codex and Claude Code providers. All four reuse existing vendor authentication and report executable/version and distinct discovery, sign-in, access, and request errors. Copilot uses its CLI SDK JSON-RPC transport and account model catalog; Gemini uses headless structured streaming and its configured default. Gemini is not marked connected until an explicit test or request succeeds in the current app process. Supported minimum stable versions are Copilot 1.0.83 and Gemini 0.59.0, matching the protocols and isolation controls verified for this integration.

New adapters disable native CLI tools, MCP servers, skills, hooks, and project instructions, and run in temporary working directories. They provide model text to the shared app runtime, preserving tenant scoping and action confirmation. Prompts are supplied over pipes, child environments exclude unrelated credentials and redirects, requests have cancellation/output/time limits, and errors do not expose raw CLI logs. Vendor CLI local history can still apply. Copilot cleanup waits for process exit before deleting temporary directories on Windows. Chat, Agent Team, schedules, and Nova reasoning use the existing provider adapter boundary; Nova audio remains separately configured.

**Copilot Fusion (built 2026-11-18, maintainer decisions: three model entries, unavailable tiers greyed out with the reason).** Copilot CLI lists the Fusion tiers in `models.list` under `auto.tiers`, each with a `fusionTier` (`standard`, `high`, `max`) and an account status. The Copilot check offers each enabled tier as its own model, `fusion-standard`, `fusion-high` and `fusion-max` (labelled "Copilot Fusion Standard", "High", "Max" through `ProviderSummary.modelLabels`), after the regular models so the CLI's first model stays the default. A tier that is not enabled goes to `ProviderSummary.unavailableModels` with a designed reason and is never in `models`, so the setters, runs and tests, which check `models`, refuse it while the provider lists any model (when nothing is selectable they pass any id through, as for every provider, and the provider's error status and GitHub's entitlement check stop the request); Chat's model menu, Settings and Run with show it greyed out with the reason, focusable and announced as unavailable, also when the provider has no selectable model left. GitHub's plan table (checked against the github/docs source, 2026-11-18) includes High and Max in Pro+, Max, Business and Enterprise, so both reasons name those plans. When no tier and no regular model is enabled the provider stays access denied and still lists every tier with its reason. A managed policy that locks a tier the account cannot use puts the provider in its error state with that reason ("Ask IT to choose another model"), not an install hint; before the provider is checked the policy model is passed through as for any CLI provider. A tier hidden from pickers (`pickerVisible: false`) and descriptors without `fusionTier` (Auto Fast) are not offered. Copilot Free lists no regular model, only Fusion Standard, so Fusion is also what makes a Free account usable; before this, such an account read as "no models available". A Fusion model starts the session with `model: "fusion"` and `capi: { fusionTier }`, the SDK's documented options; the session must report the same `modelState.fusionTier`, otherwise the request stops with "Copilot did not start Copilot Fusion <tier>. Update the Copilot CLI ...". Fusion can answer in several root messages (draft, then revision or repair): the message carrying a non-empty `fusion.commitId` (GitHub's selected output) is final, otherwise the last one. Standard streams as it arrives and a newer message replaces the text (the tenant-data output filter then sends the whole new text as the delta); High and Max can draft and revise, and GitHub shows only the final response, so their answer is held until the session is idle and no draft is shown. Other Copilot models still stop on a second answer. Tools stay disabled, so Fusion's discarded drafts cannot leave file edits behind. Trust: the Copilot label stays "GitHub Copilot CLI · location not stated". GitHub documents Standard as one model per task and High and Max as able to have models review each other, so Standard entries add "GitHub picks the model for each prompt" and High and Max "Several models may see each prompt", in Chat's model menu, Run with, the run preview and the send confirmation; Settings says the pool can change and each model is billed at its own rate. The status strip tooltip and the Connections reach map add the same note for the active tier. Chat's model menu opens on the side of the chip with more room inside the area that clips it (below the app header), recomputes on resize and scrolls only its own list. The first-run scan does not list tiers: it still reads only `copilot --version`, so nothing reaches GitHub before the admin selects Copilot. Verified live on a Copilot Free account with CLI 1.0.114 (Standard answered through MAI Code 2 Flash; High and Max reported `user_not_eligible`); High and Max are covered by tests against the catalog shape, not a live account. The same check names every regular Copilot model by the catalog's `name` (MAI Code 2, MAI Code 2 Flash and MAI Code 1.1 Flash, Microsoft's MAI models in Copilot, rather than their ids), and a model whose `policy.state` is `disabled` is listed as unavailable with "Turned off by your organization's Copilot policy", where it was offered before and failed on use.

Mac verification must distinguish SSH sessions from the logged-in desktop session: the macOS login keychain can be inaccessible over SSH while the same Claude CLI adapter is authenticated and operational in the desktop session. A signed-out result over SSH alone is not evidence that desktop authentication is broken.

Nova action routing normalizes leading conversational fillers (for example “Alright, so”) before matching a request. Connector capability follow-ups such as “Outlook is connected, why can’t you send an email?” use the app connector state instead of general research. Negation, quoted commands, and conditional examples remain non-actions; normalization never authorizes a send.


Nova command interpretation uses one backend router for delivery, installed-agent runs, navigation, connector/agent/tenant capabilities, clarification, and research. Known commands and common inventory questions keep their direct paths. Unfamiliar wording uses the selected reasoning provider for a single bounded JSON classification, with no model tools, no cache records in its prompt, a 15-second deadline, strict route/connector/installed-agent validation, and the existing local/hosted trust scope. Input budgets include instructions and allowlisted agent names; oversized requests ask for a shorter command. Invalid or failed classification asks for clarification instead of falling through to generic research refusals.

The hosted transcript fallback forwards every settled substantive utterance, including short clarification replies and corrections, even when the speech model does not delegate. Known small talk stays conversational and does not replace pending work. Clarification/action context lasts at most five minutes and clears on cancellation, unrelated requests, completed decisions, or session invalidation. Corrections produce a new preview and invalidate the earlier preview; a destination-only correction can reuse the verified report. Spoken approval preserves a current preview but cannot execute it. Named recipients without a configured destination, multiple actions/destinations, and unsupported scheduling or destructive voice commands require clarification. Navigation requests open only known pages; questions about a page's data remain research. These checks reduce routing failures but do not guarantee every natural-language interpretation.


Nova resolves connector-only replies and exact installed-agent names before model classification. Speech repairs such as “send it- send it with Outlook” retain their delivery intent. A named Teams channel must match the configured channel; an unmatched name never silently uses the default. Unfinished command context survives a replacing connector fragment. An explicit delivery request cannot become public research after classification.

Common unfiltered noncompliant/encryption lists and device/app counts use verified cache data directly in streaming Chat and Nova. Lists include actual names and retain snapshot freshness and partial/truncation caveats; the current list rendering limit is 50 matching devices. Intune catalog entries and detected app entries are reported separately. Exact installed-agent names show the existing run flow, not a generic tenant-change refusal. Hosted action confirmations appear as one spoken transcript, while activity retains the backend result. Waiting questions receive the current completed result, including action decisions. Spoken timestamps are readable; evidence retains the original timestamp.


General Nova introductions and help questions, including compound conversational clauses, have a shared direct response and do not start cache/research work. They preserve a running investigation, its evidence, and any unapproved preview. A compound turn containing a specific tenant question or action still goes through normal task routing. Hosted instructions require natural conversation without lookup acknowledgments for general help. If the speech model delegates such a turn or stalls with an acknowledgment, the app supplies the static capability description; a completed spoken introduction does not receive a duplicate fallback response.

Voice delegation is bound to the original unconsumed transcript fragment. Delayed handoffs cannot consume a newer question. The delegation timestamp selects a turn, not its final word. Dispatch and fallback share a gate: 650 ms without an input delta and 1,000 ms without above-threshold microphone activity. A session-scoped 50 ms sampler tracks microphone activity independently of visual animation frames, and dispatch samples again before checking the gate. Stop clears this sampler. An apparently unfinished clause, including a which/what question prefix before its predicate arrives, receives a 2,500 ms allowance; recognized complete introductions retain the ordinary delay. The user chose responsive replies over a blanket two-second quiet period. Short acknowledgments such as mm-hmm and okay, including brief audience greetings such as “Hi folks”, do not split unconsumed user speech. Full answers still separate turns. Audience response instructions apply only to the current conversational turn. Speech instructions request the current user language without mixed translations, while preserving identifiers. The fallback and model delegation consume an utterance once. These are app heuristics for identified turns, not a guarantee of end-of-speech detection, recognition accuracy or unrestricted natural-language understanding. Background noise, quieter speech, arbitrary pauses and late network delivery still require live acceptance.

Pure audience greetings and stage context are conversation, not an agent run. The renderer handles recognized greetings directly; the host uses the same recognition before interrupting backend work or clearing a preview. Compound requests containing an additional tenant question or app action retain normal routing and approval requirements.


### Expanded desktop acceptance fixes (2026-09-15)

The installed-build UI sweep is tracked in `tasks/ui-audit-063.md`. Passing fixture
rehearsals or a completed run is not proof that every configured provider produces
an accurate report. Acceptance includes source/count comparison and resulting draft
review. The maintainer approved OpenAI Codex for both Team and standalone-agent
comparisons; the default Chat provider remains local.

Hosted or write Team retries return to the owning Team assignment for review.
Ordinary failed starts display their actionable error. Team evidence cannot be
retargeted through the generic current-tenant retry button.

Report templates may use `boundedJson(maxChars)` on an array to supply whole records
within an explicit character budget. Its JSON envelope identifies total, included
and omitted records and partial coverage. Oversized records are omitted explicitly,
not clipped; later fitting records may still be included. This is a character bound,
not a provider token guarantee. Full structured counts remain independent of the
sample. Dormant-app and change-audit prompts limit detail samples to 6,000 characters;
age group counts replace repeated full app arrays. Tenant health preserves every
compliance state, including grace periods and future values. Conditional Access
recommendations require review of impact and recovery access before enforcement.

Exact unfiltered user, group, app-registration and Conditional Access policy totals
use verified snapshot metadata in Chat and Nova. Filtered or compound requests stay
on the investigation path; failed or partial collections retain explicit caveats.

Endpoint discovery gives collection endpoints a ranking bonus only after an actual
term match. License terminology includes the subscribed-SKU inventory. The shipped
catalog's missing higher-privileged read alternatives for `/subscribedSkus` are
supplemented with the already requested Organization.Read.All and Directory.Read.All
permissions. No new consent scope is introduced. Chat omits automatic `$top` for this
endpoint and rejects unsupported parameters rather than silently dropping filters.
Microsoft documents `$select` as its only supported query option:
https://learn.microsoft.com/en-us/graph/api/subscribedsku-list?view=graph-rest-1.0.


Installed acceptance on September 15-16 established a complete Codex Team chain and
standalone report comparisons. Runtime completion remains separate from factual
quality: the configured local 8B model still misstates some summaries and fails some
investigative queries. Nova reaching Listening and passing mute/unmute/stop verifies
session lifecycle only; spoken question/answer acceptance remains a separate gate.
See `tasks/ui-audit-063.md` for observed coverage and remaining limitations.


Nova speech-boundary finding (2026-09-16): the previous hosted renderer
dispatched delegated input after 300 ms without a transcript delta, or used a
1,000 ms fallback. These are transcript-arrival gaps, not proof of speech ending.
A deterministic replay reproduces a question prefix being consumed before its
trailing qualifier, which is then captured separately. A delegation timestamp can
also exclude a continuation already received. Existing short-delta tests do not
establish complete-utterance capture under longer delivery gaps. Real speaker-to-mic
tests now reproduce premature submission: a 1,400 ms pause before “not encrypted”
splits the request; an 800 ms pause before “on Windows” submits an all-platform
query even though the visible transcript later contains the complete question.
Four other clips retained the complete request. A source correction now uses the
shared microphone/transcript gate above and retains continuation fragments beyond
the original delegation offset. Deterministic renderer and host regressions cover
both audio failures and the reported stage greeting. Quiet-room tests on signed build
`3e251b0` retained all six complete tenant questions and correct Windows counts.
The stage greeting still triggered clarification and two output transcripts mixed
languages. A further greeting-fragment correction and language instruction require
installed-build audio acceptance. Signed build `575febf` subsequently kept the greeting
conversational but a repeated 1,400 ms pause submitted only “Which Windows devices”.
The question-prefix heuristic now also waits before the verb arrives. Earlier
single-trial success is not repeatability evidence; see `tasks/nova-audio-2026-09-16.md`.


Nova voice status separation (2026-09-16): page context, activity labels, routing
status and internal approval-state notes belong in the UI and are not appended
to the hosted voice conversation. Live thinking context can influence later speech;
it is not a private channel. Only conversational guidance and verified user-facing
results should enter voice updates. Actual action review and permission enforcement
remain in the host. An audience greeting addressed to "you" stays conversational,
including the reported comma-separated "can you say hi" request.

Signed build `5bdfd8b` still split a 1,400 ms paused question across "Checking tenant".
Pending incomplete questions now retain their continuation across longer replies,
while explicit Stop and new question/command openings remain separate. This is a
bounded heuristic, not an authoritative speech-end signal. The status separation
and continuation changes require repeated installed microphone acceptance.

### Nightly update channel (2026-10-23)

The maintainer approved a Nightly channel next to Stable, modelled on TenuVault:

- **Trigger:** a green `main` commit with app changes since the newest reachable release tag of either channel, when no approved stable release is due. An untagged version waiting for stable approval still gets nightlies. Changes limited to `stats/`, `web/`, `docs/`, `tasks/`, `model/`, `remotion/`, `.github/`, or root Markdown do not build one.
- **Version:** the unshipped package version, or the next patch after the newest stable tag once the package version has shipped, plus the UTC build time. For example, `0.8.0-nightly.20261124103910` sorts above all `0.7.3` nightlies and below `0.8.0` stable.
- **Publishing:** a GitHub prerelease that is never marked latest, so the website download page, apt, and stable installs are unaffected. Builds are signed and notarized like stable releases. Linux packages are attached to the prerelease and never published to apt. macOS nightlies ship `.dmg` and `.zip` without `.pkg`. The newest 20 nightlies are kept.
- **In the app:** Settings > About offers "Get nightly builds". The default follows the installed build. A nightly install is also offered newer stable releases, and turning nightlies off installs the current stable release even if it is older. A Nightly badge next to the product name in the sidebar marks nightly builds, because admins run them against real tenants. Write-confirmation and every other hard constraint apply unchanged to nightly builds.
- **Agent compatibility:** a nightly satisfies `minAppVersion` values up to its base version, so `0.7.1-nightly.*` runs agents that require 0.7.1.
- **Release notes (2026-11-12):** a nightly's notes cover only that build: its pull requests and commits since the previous release of either channel, and the `CHANGELOG.md` `[Unreleased]` entries added since that release. The full `[Unreleased]` section is not repeated in every nightly.

Runbook: `docs/RELEASING.md`, "Nightly builds".

### Microsoft MCP Server for IT Admins (2027-01-02)

- Marketplace lists `microsoft-it-admins` under the existing `allowedPublicReferences` policy. This is a signed-in tenant service. Only unauthenticated remote entries participate in public reference discovery, routing and the public query writer.
- Installation requires the active organization's Microsoft 365 connection. Review names the organization, read access, Microsoft destination and permissions. Install, Connect and Check connection may prompt through MSAL using the connected account and registration. Request delegated `MCP.Server.Access` and `User.Read` for `https://mcp.svc.cloud.microsoft/admin`. Only MSAL caches credentials. Chat acquires silently and directs the admin to Marketplace for recovery.
- Persist connected tenant IDs on the device install. A switch cancels pending operations and leaves an unconnected organization without these tools. Disconnecting Microsoft 365 removes its association. Uninstall clears all. Partition streamable HTTP sessions by tenant and attach bearer authentication only to the endpoint origin. Revoke every partition on disable or uninstall.
- Typed Chat offers only `microsoft_graph_suggest_queries`, `microsoft_graph_list_properties` and `microsoft_graph_get` for tenant investigations. Only a successful GET supplies evidence. Writes stay with diff-confirmed agents and access requests stay in Connections. Keep these tools out of voice, gateway, documentation and tool-disabled turns.
- The answering model supplies bounded parameters directly. Validate relative Graph paths and allow only the optional `ConsistencyLevel: eventual` header. Restore hosted redactions with literal escaping and URL encoding. Fence capped results as tenant data, mark truncation and include observed values in the public query filter.
- Strip Microsoft request diagnostics before parsing and limiting Graph GET results. Index the whole JSON response for public query filtering, accept scalar counts and withhold malformed responses. Validate path segments separately from OData filter literals. Without an active Microsoft 365 connection the install and connect actions are disabled.
- The status strip, privacy details, hosted send review and Connections distinguish signed-in Microsoft queries from public references. Graph paths, filters and search phrases can include tenant names and IDs. They go to Microsoft with the admin's sign-in. Hosted models receive the results. Chat steps show the host and exact parameters.

### Marketplace and MCP client, first wave (2026-11-03)

- **Marketplace replaces the Agent Hub.** A Marketplace sidebar item (`/marketplace`) lists the registry agents and remote MCP servers, styled after `docs/mockups/25-marketplace.html` without prices, trials or vendor commerce. Agents shows installed agents only. An empty library offers **Browse agents**, while a filtered list with no matches offers **Clear filters**. `/hub`, `/agents/hub` and `/agents?source=hub` redirect to `/marketplace?kind=agents`; agent details and install stay on `/agents/:slug`. Missing agent pages offer **Back to agents** and include **Browse agents** when opened from the Marketplace. In pilot mode the Marketplace is browsable and MCP servers can be installed; agent install stays production-only.
- **Agent readiness.** The Discover page lists the Agents shelf before MCP tools. Agent listings show whether they read or make changes and name connected services and missing services or permissions. With no active organization, chips show requirements only. The install review groups reads by service, discloses exact permissions on request, and shows possible changes, confirmation, the active model and prompt destination, and actions for missing access. Installing saves the agent locally. A run starts separately.
- **Catalog in code.** The first wave is Microsoft Learn (`learn.microsoft.com/api/mcp`), KQL Search (`www.kqlsearch.com/mcp`) and IntuneAutomation (`www.intuneautomation.com/mcp/`): streamable HTTP, no sign-in, read-only, never touching the tenant. The catalog is a typed module (`apps/desktop/electron/mcp/catalog.ts`) until a public catalog file exists. Tool schemas are never hard-coded: the host lists them live at install and on each check.
- **MCP client in the main process.** `McpHost` (`@modelcontextprotocol/sdk` Client with the streamable HTTP transport) connects, lists tools, calls them with a 30 second timeout, caps each response at 2 MB and each tool output at 12,000 characters, and reports designed errors (unreachable, timeout, HTTP status, tool error, unknown tool, no tools). Redirects are followed only within the server's origin; a redirect to another host is refused and never requested. Installs persist under `mcpServers` in `state.json`; a failed connect records nothing.
- **Every install shows an authentication step**, including "No sign-in needed", plus the host that receives tool queries, and requires an acknowledgement.
- **Chat.** Installed, enabled MCP tools are offered to the investigation loop as `mcp__<serverId>__<tool>` with any provider. Results are fenced as third-party content from the named host, not instructions and not tenant evidence. A docs question needs no tenant evidence and a tenant or mixed question always does, also after an MCP call (see Chat steps, source routing and follow-ups below). The answering model sees each tool name, server, destination host and fenced purpose. It selects a name with empty parameters. Only the separate public query writer gets the selected schema. An oversized schema prevents selection and an incomplete writer reply sends nothing. This adds no model call. A separate query writer call writes them from public inputs only (see the query writer boundary below), and the host then blocks a query containing email addresses, GUIDs, IP addresses, credentials, the tenant sign-in name or domain, or the distinctive words of the tenant display name (also with separators removed). Public reference tools are excluded from the gateway and Nova voice. Small local models that skip the tool loop get no MCP tools, and Marketplace and Chat say so in one line, for example "llama3.2:3b is too small for tool use. Chat answers from cached tenant data only and Marketplace tools are off. Use a model of 8B or larger." The page notice and every server card show it.
- **Egress check (added after security review, 2026-11-04).** Param names and values are normalized (NFKC, format characters and marks removed, lowercase, separators to spaces, one token per character for scripts without word spaces) and joined. A tenant value matches when its token sequence appears contiguously, so values split across params still match and common words do not over-block. Values come from identity keys and keys ending in Id or ID in cached people, group, device and activity rows (streamed, no cap), this turn's tenant tool results, and earlier turns of the conversation, stored per conversation. Identifier values are always indexed, with digits alone for mostly numeric ones; free-text names made only of numbers and stopwords (`mcp-stopwords.ts`) are skipped, and givenName and surname count only as a full name. A matching query is refused before sending and traced as blocked. The filter is a safety net, not a guarantee, and the copy says so (see the trust copy rule). If the cache seed cannot be read, the call fails and nothing is sent. Params must match the tool schema as scalars or lists of scalars, at most 500 characters each and 2,000 in total. Tool descriptions and schemas from servers are fenced as third-party content and capped at 600 and 1,500 characters; an oversized schema keeps only names and types, and a tool whose schema is still too large is shown as unavailable in the Marketplace and never offered to Chat. Server name and host always come from the code catalog. The host also refuses agent installs while the pilot tenant is active.
- **Egress check fixes (security review findings S1 to S5 and N1, 2026-11-04).** Tenant name words that are ordinary English words (`MCP_COMMON_WORDS`) block only as the whole name, so "Acme Health" no longer blocks "device health attestation"; a name made only of such words is also matched without separators as a whole ("northerncloud"); separator-free substring matching stays for the sign-in name, the domain and distinctive name words of five or more characters. Audit `modifiedProperties` and `additionalDetails` subtrees are not indexed. mailNickname, groupTag, hostName, deviceName and managedDeviceName are identifier keys and always indexed. A single-word display name is indexed when it has three or more characters and is not a common word. A single-word label (companyName, department, officeLocation) is indexed only when it has a digit or hyphen, or six or more characters and is not a common word; a label made only of common words is skipped. Default-ignorable characters (Hangul fillers included) are stripped, and a word that mixes Latin with Cyrillic or Greek letters is blocked. Identifiers of eight or more characters also match any run of consecutive query tokens joined, so MAC addresses and serials written without separators match. Domains, administrative units and named locations are seeded, with onPremisesDomainName, domainName, iccid and udid as identifier keys. The seeded index is built once per tenant and dropped whenever that tenant's cache changes.
- **Query writer boundary (review round 1, 2026-11-04).** The egress check alone was a denylist: encoded values and tenant data under keys it does not index (a street address, a description, any business field) could leave verbatim in a query the answering model wrote. Now the model that reads the tenant never writes what leaves for an MCP host. It requests the tool by name; the host then runs one more model call, the query writer, on the same provider and model as the answer, so a local model keeps that call on the device and a hosted one sends it to the same provider the answer already goes to. The query writer's prompt holds only: the admin's current question (cut at 1,000 characters; voice offers no MCP tools), the chosen tool's description and params schema (fenced as third-party content), and the titles and links earlier MCP calls in this answer returned, plus the queries already sent in this answer. It never receives earlier messages of the conversation, results or queries of earlier answers, Graph results, cache rows, tenant values, earlier answers, the answering model's prompt or reasoning, or the tenant name (owner decision 2026-11-05, "Disclose + current message only": an earlier message can quote a tenant field, so only the current question is used). What it writes still passes the egress check as a second layer, because the admin's own words do reach it: a tenant name, device name or address the admin typed can be written into the query, and the check blocks only what it recognizes (the private patterns, the tenant's names and domain, and indexed tenant values). Anything else the admin typed can reach the MCP host. The check runs on canonical text: NFKC, default-ignorable and zero-width characters removed, percent escapes, HTML entities and backslash escapes decoded until stable. Text that still holds an encoded sequence or a character that does not print is refused, the decoded text is what is sent, and the MCP step shows exactly that text. A link is sent only verbatim as an earlier result of the same server in this answer listed it, so `microsoft_docs_fetch` fetches only pages a search returned. A query writer reply that is not one JSON object, or a call without the admin's question, sends nothing.
- **Trust copy rule.** Whenever an MCP server is enabled and the model is offered its tools, the status strip names the hosts that receive tool queries ("tool queries to learn.microsoft.com +2", every host in the tooltip), including when a local model is selected. The tooltip, Chat privacy details, the install review and "What leaves this device" in the hosted send confirmation (review round 3) say the same thing in plain words (review round 2, 2026-11-05): "MCP queries are written from your current question only, never from Graph or cache data. Words from that question can be sent to <hosts>. A filter blocks known tenant names, IDs, email addresses and IP addresses, but cannot guarantee it catches every private detail." With a local model the privacy details then start "Local model. Graph and cache data stay on this device." instead of "Tenant data stays on this device.", and the stored-data line says the model, Graph and cache data and chat history stay on the device, not prompts. The install acknowledgement reads "I understand that words from my question can be sent to <host>." Every query is shown in its Chat step; there are no extra clicks. Pilot mode keeps its label because pilot Chat never calls a model or a tool.

### Dormant device-control portal core

- Windows MCP and macOS MCP share an Electron main-process core for managed Microsoft admin portals. The core requires explicit session approval, a connected active organization and an approved portal. Portal input pauses on Microsoft sign-in pages. Marketplace lists both local MCP entries and offers install on the matching OS after acknowledgement. Chat shows a one-time introduction and read-only cards for pending session and click reviews. The shell offers Review to reopen the confirmation window when a pending decision is outside the current conversation. Settings displays the IT policy in force for both tools. Live tools stay gated until the portal boundary checks below pass on each OS.
- **Device control confirmation (review finding M5 resolved).** Session Allow or Deny, portal click confirmations, desktop action confirmations and typed phrases, and capture Send or Skip run in a separate, sandboxed, always-on-top window. Its dedicated renderer loads only the request cards and bounded plain-text fields with any required image previews. Electron main accepts decisions only from that window's own main frame and records the confirmation window as their source. It audits decision calls from other renderers as refused. Chat and the gateway drawer show waiting cards and offer Show confirmation window. macOS permission notices still open System Settings and recheck from Chat. The shell's Review opens the confirmation window for pending decisions.
- The window shows the oldest request across all decision types and displays “1 of N” when more are waiting. Closing it leaves the request pending. The next request appears after a decision or expiry, and the window closes when the queue empties. The decision buttons and typed input wait 600 ms after showing, advancing, or refocusing. Enter cannot approve or send. Stop, the stop shortcut, physical input and the original timeouts keep their existing behavior.
- Managed policy can switch each surface off, limit it to reads, or permit writes. Portal policy can only narrow the built-in portal list. The session stops after 10 idle minutes or 60 elapsed minutes and accepts up to two tool calls per second and 300 total. The browser uses an organization-specific profile. The tenant hint inserted in the start URL needs corroboration from the signed-in page or backend traffic.
- The browser gate holds recognized backend writes for up to five minutes, with a cap of 20 held requests per session. Review uses the standard typed confirmation and host risk flags. Approval releases the original in-memory request. Reject, timeout, dry run and session stop block it. A restarted app cannot apply an old browser request. Destructive controls also require click confirmation. Local screenshots around write-capable input are retained for 30 days when the page has no secure fields. Audit records omit request headers and typed input.
- Install state is device-wide and the entry can be installed only on its OS. IT policy can block or narrow the portal tools separately from public MCP references. A new portal needs its own Allow. Approval and destructive-click requests expire after two minutes. The Allow card shows the remaining time as “2:00 left”. Both requests and decisions are audited.
- A session is bound to the conversation, organization and provider disclosure. Chat prefers Graph routes unless the admin asks for the portal or a Graph route is unavailable. Fenced page results travel through the same active-organization redaction path as other Chat context. A held request stays in the standard typed confirmation in Runs.
- The top bar and the sandboxed always-on-top indicator offer an outlined Stop button. The top bar session status can move below the title row when space is tight. Stop and CommandOrControl+Alt+Shift+X end the session and fail held requests. The Electron managed browser prefixes its title with `[AI control]`. The external browser uses the primary display for the indicator and keeps its native title because the allowed browser commands do not set it.
- A WebSocket to a guarded portal backend stops the managed browser session, including connections opened by attached frames and workers.
- The backend host list is best effort. Before activation, verify each portal's sign-in, tenant signals, navigation and request interception on Windows and macOS, including requests from secondary browser targets and non-HTTP channels. An unsupported request body is blocked when it cannot be reviewed.
- An offline replay suite feeds synthetic CDP events for every supported portal and shared malformed and redirect cases through the real write gate.
- The maintainer confirmed that paired-client pseudonyms stay scoped per client and that confirmation controls keep their 600 ms enable delay.

### Windows MCP desktop helper

- Both desktop helpers read accessible text, exposed document content and native table cells. Reads respect the existing window and secure-field boundaries. Article and accessibility text report truncation when an included value or fallback name was clipped, even when the assembled text fits. Window OCR uses Apple Vision, Windows OCR with package identity, or an installed Tesseract on Windows after the same secure-window checks as image capture. In OpenAdminOS, OCR is available in Chat with a local model. Standalone stdio sends extracted text to the connected client. The OCR response contains no image bytes.

- Both desktop helpers offer `desktop_wait` for element presence or absence, with a two-second default and a three-second maximum search budget. Only a complete accessibility read can confirm absence. Rows mark clipped names and values. A text query reports truncation if a field in scope was clipped, even when the row was filtered out. Exact and regex matches require complete fields. Role-only searches and capture safety still use traversal completeness. `desktop_select` uses the element’s native selection interface, checks the resulting state, and requires review in OpenAdminOS. File Explorer and Finder selection stays manual. `desktop_type` with `clearFirst: true` performs one native text value replacement and reports success only after matching the readback. This option requires an editable non-secure field with a writable accessibility value and uses no keystroke or clipboard fallback.

- Both desktop helpers report active display bounds, work areas, orientation and scaling. They can request a minimize, maximize, restore, bounds change or close on a listed window. Windows coordinates are desktop pixels and macOS coordinates are points. OpenAdminOS reviews every window operation and requires `CLOSE WINDOW` for a close. Generic invoke, Enter and Space refuse native close controls, including child controls and default buttons. Windows also reserves title-bar controls for the dedicated window tool. Standalone close requires `OAOS_MCP_ALLOW_WINDOW_CLOSE=1`. The app being closed handles any save prompt. The Windows helper sets native UI Automation connection and transaction timeouts and pauses on a Windows session disconnect. The host ends the session on disconnect.
- Desktop snapshots default to full trees. Both helpers remove resolved `itemPath` and internal `explorerNavigation` fields from every standalone result before producing MCP text and structured content, including find rows and nested diff patches. The private host and native review state retain those fields. Opt-in `auto` and `diff` modes retain one per-helper baseline. An incremental result rebases retained element IDs and replaces changed rows by index. The latest element IDs still expire when a new read replaces the state or a mutation invalidates it. Full-mode snapshots and find can traverse a subtree and limit its depth. Find supports case-insensitive substring, exact and regex matching and a bounded search time. The host keeps complete native read state for existing approval checks and removes private file paths from both full results and diff patches.
- Windows validates enumerated values when supplied and accepts omitted optional choices, so clients can use the documented defaults.

- The active desktop session status uses the available top-bar width to show the app name and access mode on one line beside Stop. The app name truncates when the status runs out of space.
- The Windows x64 desktop package includes a native helper that Electron main can start over private stdio. The helper uses MCP 2025-06-18 with a per-process nonce. The host owns session approval, policy, limits, and audit. Desktop tools are gated separately from the portal tools until Windows desktop verification is complete.
- The helper runs as the current user, refuses blocked and elevated windows, omits password values, and checks the foreground window and snapshot bounds before posting input. It renders a window frame and Stop control on the native desktop and reports physical input, session lock, and target closure to the host. Window capture uses PrintWindow for a single window and scales the PNG to at most 1,600 pixels on the long edge.
- The Windows helper allows windows under its own process tree only when the direct child matches the process ID and creation time recorded for a successful `desktop_launch`.
- File Explorer actions require per-action host approval. The host requires typed confirmation to open executables and installers. The helper resolves items against the active Shell view, including when Explorer hides extensions, and refuses scripts, shortcuts, and unresolved items. Invoke on other Explorer controls is limited to Back, Forward, Up, breadcrumb segments, navigation tree folders, and the View and Sort menus. Enter and Space require a single focused item. Delete, Backspace, and Explorer typing require manual input. The verified Explorer search and address boxes share the same control ID and class.
- Windows desktop control applies to this device and can run in ordinary Chat without an active organization. Pilot, sample, scheduled, scoped and voice runs do not receive these tools. Managed read mode offers window listing, snapshots, find and app listing. Each session has a five-minute idle limit, a 30-minute absolute limit, one Chat tool call per second and 150 calls total. A new desktop session replaces portal control.
- Windows and macOS desktop MCPs can crop captures to a region within the selected window after checking the whole window for secure fields. Managed captures retain the existing capture budget and consent flow. Batch calls read distinct snapshot, text, or standard file-dialog views from one fresh accessibility snapshot. A standalone batch also requires the individual tool for every requested view. Process discovery lists only owners of available visible windows. Dialog inspection reports recognized native accessibility markers and can report an incomplete scan. Dialog interaction uses the normal reviewed window tools.
- Desktop shortcuts are limited to Find and Select All. On macOS, the helper checks the active input source’s Command and plain mappings before sending a shortcut, including the live check’s Command+W. Missing, ambiguous or conflicting mappings require manual input. Managed shortcuts and clipboard access require action confirmation. Clipboard reads are local Chat only, and clipboard replacement requires typing `REPLACE CLIPBOARD`. Standalone clipboard access requires explicit opt-in via `OAOS_MCP_ALLOW_CLIPBOARD=1`. Clipboard text is excluded from audit records.
- Each target app needs Allow. Launch, invoke, type and the Enter, Space, Delete and Backspace keys require action confirmation. The confirmation window and the waiting card in Chat show the outlined capture when available. The capture preview centers on the outline when its bounds are available, and opens the full image in a scrollable dialog. Each review expires after two minutes. Before a confirmed window action the host focuses the target and matches the element again by role, name and bounds within four pixels. File Explorer and Finder reviews match the item name and resolved path again. The path stays in Electron main and the native helper. Stop, physical input outside OpenAdminOS, target closure and lock end the session. Physical input during local review leaves the native input gate paused.
- Desktop text uses the same hosted redaction path as other Chat tool results, with the active organization settings or device defaults. Confirmation images stay on the device and use the 30-day screenshot store. The audit uses This device as its scope and records the image hash. Chat offers a window capture read when the selected model accepts images. A hosted provider needs explicit Send for every capture. The review shows the exact PNG, the provider destination, and that redaction does not apply to images. IT can set `hostedCaptures` to `off` for either MCP. The default is `ask`. Local models receive the image after the app's Allow without a separate capture review. Image requests to on-device model servers use a direct loopback connection. Chat attaches at most one PNG to the next model call only. The tool result stays as text, while the 30-day store retains the PNG and the audit records its hash and the hosted consent outcome. Each session allows one model capture per ten seconds and 20 in total.

- On both platforms, the host checks the default button for Enter before checking the focused control. Destructive verbs match complete words anywhere in a control label. For Yes, OK, Confirm, Continue, Apply, and Allow, the host checks the window title first, then static text in snapshot order, and uses the first matching verb. Multiword verbs take precedence at the same position. The phrase is the verb and button label in capitals. If static text is present and contains no ASCII letters, the confirmation uses `CONFIRM <ELEMENT NAME>`. The installer and executable phrase remains `OPEN <FILE>`.
- File Explorer and Finder open folders and allowlisted files after approval. The allowlist covers PDF, text and structured data files, Office and OpenDocument documents, common raster images, and ZIP archives. For ZIPs, the helper lists archive entries up to its browse limit without extracting them. Executables and installers require `OPEN <FILE>`. Other files require manual opening. Start-menu shortcuts with arguments also require manual launch.
- Arrows, Home, End, Page Up, and Page Down require confirmation on radio buttons, sliders, combo boxes, spin buttons, and tabs. Wheel fallback is refused on those controls. Both the host and the native helper refuse captures with a secure field or an incomplete accessibility snapshot. App rows show the executable image name or bundle ID alongside the display name.
- After setting a text field's value directly, either native helper attempts to move the caret to the end. The successful `desktop_type` reply includes `caret: "end"` when the move succeeds and `caret: "unchanged"` when it is unsupported or fails. Keystroke replies omit the field.

### macOS MCP desktop helper

- Pull requests and pushes to main run the Swift tests and native helper checks on Intel macOS 26. CI also builds the universal helper, verifies both architecture slices and runs it on Intel. The signed desktop release tests the packaged helper on Apple Silicon.
- The macOS package includes a Swift helper for macOS 14 or later. It uses the same private stdio protocol and tool names as the Windows helper. The host shares its Chat session, approval, capture consent, and audit paths with Windows. Desktop tools stay gated pending macOS verification.
- Both native desktop helpers support standard MCP over standalone stdio for other AI clients. Electron passes `--host` to require its hello and per-call nonce. Only an explicit `--host` launch accepts the private handshake. No request can switch protocol, tool filters or auditing during the process lifetime. Standalone clients must supply a nonempty allowlist with `--tools` or `OAOS_MCP_TOOLS` and a writable local JSONL audit path with `--audit-log` or `OAOS_MCP_AUDIT_LOG`. Exclusions (`--exclude-tools` or `OAOS_MCP_EXCLUDE_TOOLS`) must leave at least one grant. Helpers sharing one log must append complete records without overwriting one another. Audit failure withholds the result and blocks further calls until restart. The client owns approvals and decides where results go. Standalone helpers block their ancestor MCP clients and browser windows. Only the private macOS host can opt into Nova’s read-only browser inspection. Physical input, Stop, screen lock or target closure pauses standalone input until `desktop_focus` after unlock.
- Settings > Gateway offers standalone desktop MCP setup for Cursor and Visual Studio Code on Windows and macOS 14 or later. OpenAdminOS opens the client's installation review with the bundled helper and a read-only list of window listing, snapshot and find tools. The preset also passes an explicit `--audit-log` path under the app’s user data directory (`logs/desktop-mcp-cursor.jsonl` or `logs/desktop-mcp-vscode.jsonl`). The explicit preset flags take precedence over inherited allowlists and audit paths. Exclusions can narrow access further. An unwritable audit file blocks startup. The external client manages its configuration and decides where tool results go. Tenant pairing is unnecessary. Setup is unavailable when the helper is missing, IT turns desktop MCP off, or IT restricts which apps it may read. OpenAdminOS checks IT policy at setup time. Existing standalone client configurations stay in place after policy changes. If macOS runs OpenAdminOS from a temporary translocated path, setup asks the user to move the app to Applications and reopen it.
- On macOS, desktop MCP client setup shows OpenAdminOS's Screen Recording and Accessibility status without prompting, including when setup is unavailable. When Cursor or Visual Studio Code starts the helper, macOS checks that client's grants.
- The standalone dry-run workflow builds `win-x64`, `win-arm64` and `macos-universal` (macOS 14+), with signing and macOS notarization when configured. It verifies each macOS architecture separately, smoke tests the final executables including both macOS slices, and requires the package version to match the native helpers. The Claude Desktop bundles require a tool allowlist and an audit log path with no default grants. `scripts/package-desktop-mcp.mjs` generates portable archives, Claude Desktop `.mcpb` bundles, `SHA256SUMS.txt`, winget manifests, a Homebrew formula and MCP Registry `server.json` for review as workflow artifacts. The packager checks each platform’s tool catalog and rejects Windows binaries whose PE machine type differs from the requested architecture. The artifact summary records signing and notarization verification for each target.
- The helper reports Accessibility and Screen Recording status without prompting. Chat shows a permission notice when a tool needs a missing permission. The notice stays until its required permissions pass a recheck, even when the session ends. The Accessibility button may prompt once per app run. A confirmation can proceed without an image if Screen Recording is off. ScreenCaptureKit captures a single window at up to 1,600 pixels on the long edge. Native Accessibility snapshots and input are restricted to available windows, and secure field values are omitted.
- Finder items are checked through Accessibility and local metadata. Scripts, aliases and symlinks require manual opening. Executables and installers remain subject to typed approval in the host. A native frame and Stop control track the target window, and the helper uses HID idle polling to detect physical input without an Input Monitoring prompt.
- The window list filters regular apps’ layer-zero Quartz windows against each app’s Accessibility window list when it can read that list. Unmatched windows are omitted, including windows on other Spaces that the app leaves out of its Accessibility list. If the Accessibility list cannot be read, the helper falls back to Quartz. Listed windows that are blocked, hidden or off-screen have masked titles and are unavailable. Accessibility snapshots and input also reject minimized windows.

- The contributor live check opts in through both the helper environment and hello. Only the helper instance that started the test process accepts the close key for Notepad or TextEdit. On Windows, the Alt+F4 request closes Notepad through UI Automation with the keystroke as fallback. On macOS, the helper sends Command+W to TextEdit. Electron strips the opt-in environment variable and omits the hello flag. If the helper cannot discard the test document from a fresh snapshot, the script asks the operator to close it by hand.
- On Windows, the live check stops the launching helper before opening the first manual session so that cold-started Notepad is available to the fresh helper. If the target-closed check did not pass and the launcher has stopped, cleanup is reported as skipped with the reason `launching-helper-closed`, and the operator is asked to close the test document by hand. On macOS, the launching helper stays open through the manual checks so it can close TextEdit during cleanup.

### Marketplace MCP servers, second wave (2026-11-05)

Three more public servers that need no sign-in, probed live on 2026-11-05 (handshake, tools/list and one read call per tool family).

- **Catalog.** Microsoft Release Communications (`https://www.microsoft.com/releasecommunications/mcp`, publisher Microsoft, Microsoft API Terms of Use), WindowsForum (`https://mcp.windowsforum.com/`, publisher WindowsForum.com; the server states it is run by Fara Technologies LLC and is not affiliated with Microsoft; privacy policy linked from its MCP page) and endoflife.ai (`https://mcp.endoflife.ai/mcp`, publisher EndofLife AI Inc., an Alberta corporation named on its privacy policy and terms). The plan expected the endoflife.ai operator to be unnamed with no privacy page; both exist, so the catalog names them. Catalog entries can carry `operator`, `policy` (label and link) and `notes`; the install review and details show them.
- **Tool allowlist.** A catalog entry can list `tools`. The host still lists tools live but keeps only allowlisted ones, so the Marketplace, Chat and the query writer never see the others, and a call to any other tool is refused before any request, also before a handshake (`unknown-tool`, nothing sent). Allowlisted tools the server did not list are `missingTools`: the install is still recorded, the card says "Installed · tools missing", the details name the missing tools, the install and check notices say Chat does not use the server, Chat skips the server and the status strip drops its host until a check finds every tool again. Persisted listings are filtered by the current allowlist too. The host enforces the same skip: while a session lacks an offered tool, every call to the server is refused before dispatch (`tools-missing`, nothing sent), also when a session opened for a call after a restart finds the tool gone, and that listing is stored so the Marketplace shows the change (review round 3). Release Communications offers its four tools; WindowsForum only `search_kb` and `get_kb_article` (it lists 29, including forum search and member lookups); endoflife.ai everything except `scan_stack` and `check_sbom`, which take whole software inventories. Entries without a list keep every listed tool.
- **Transports.** Release Communications answers in SSE with no session id, endoflife.ai in plain JSON, WindowsForum in SSE with log notifications before the result (no session id was issued on 2026-11-05; the session case is covered by a replay test anyway). The SDK client handles all three; replay tests serve trimmed captures in each shape, and a live probe (`electron/mcp/live.test.ts`) runs the handshake, tools/list and the allowlist check against the real endpoints, enabled locally with `OPENADMINOS_LIVE_MCP=1` and skipped in CI, with `OPENADMINOS_SKIP_LIVE` or when the hosts do not resolve. The Release Communications list tools have OData guidance that makes their schemas too large; as with other oversized schemas, names and types are kept and descriptions dropped.
- **Item IDs.** A catalog entry can declare `itemIds` per tool: the params that take one item ID, an OData filter param with the fields in it that name one item, and the form of the tool's IDs. Forms (review round 1): roadmap IDs are ASCII digits; Azure update IDs are digits or, for older posts, lowercase slugs ("2021regions", "3-years-reserved-capacity-now-available"), as the live server returned them on 2026-11-05; KB numbers are digits with an optional `KB` prefix in any case, sent as `KB5034441`. An ID is sent only when it is a token of the admin's current question or the ID an earlier result of the same server in this answer gave. The question is split on every character the form cannot hold, so "109560-109561" gives two IDs and "50344é41" gives none; no character is dropped, so "1.09560" is not 109560; the only equivalence is the KB prefix. The canonical ID is sent, not the writer's text. This generalizes the link rule for Learn fetch URLs: a hook gives the call the links, the question and the item IDs it may use. The query writer sees earlier results with their IDs and the names of the item params and filter fields. The egress filter applies unchanged.
- **Item IDs in filters (review round 1).** Release Communications' list tools take a free-text OData `filter`, so `id eq 109560` could name an item nobody supplied. A restricted reader (`electron/intune-chat/mcp-filter.ts`) parses the filter before sending: `and`, `or`, `not`, groups, `eq ne gt ge lt le`, `in (...)`, `contains`, `startswith`, `endswith` and `any`/`all` lambdas, with quoted text, numbers, dates, `null`, `true` and `false` right of a field path. Every value compared with an item field (`id` or `baseId`, in any case, also through a lambda variable over one) must pass the item-ID rule and is written as the server compares it: a number for roadmaps (`id eq 109560`), text for Azure updates (`id eq '466774'`), both checked live. A filter outside the grammar, such as plain words, is refused with "had a filter OpenAdminOS cannot check" and nothing is sent. The filter sent is the one rebuilt from what was read, with canonical spacing and lowercase keywords.
- **Results.** A catalog entry can declare a result format: record shapes (title parts, required keys, link keys, text keys, short fact keys, ID keys) and, for servers that answer one record per call, a whole-result rule with count keys that mean nothing was found. Matching records become numbered, cited sources with title, link where the server gives one, and an excerpt of the text and facts (for example "status: In development", "eol_date: 2027-01-12"). Release Communications items carry no link, so their sources have none; the roadmap or update ID is in the excerpt. A format can name `inheritUrl` keys: a matched record without a link takes the nearest enclosing record's link, so endoflife.ai's KEV entries cite the product page its answer names in `source.url` (review round 1). A result with no text, or a formatted result with no matching record, is empty: its step reads "<server> found nothing", the model is told the server returned nothing and to say so, and no placeholder source is added. An error result shows "<server> returned an error" with the server's message; a call that never answered keeps "Could not reach <server>". WindowsForum results are marked community text in the third-party notice the model reads.
- **Completeness and paging (review round 2).** A result lists at most ten sources, and the Chat loop gives the model those excerpts instead of the raw response, so the reader keeps what says how complete a list is. It counts every matching record past the ten it lists, and keeps the number and true or false fields of a list's top-level record as its counts (`totalCount`, `hasMore`, `offset`, `limit`, `returnedCount`, `match_count`, `version_count`, `returned`, with no per-server list). Before the excerpts the model reads the server's counts, how many records OpenAdminOS left out ("OpenAdminOS lists 10 of the 33 records in this result below. The other 23 were left out here and are not absent."), whether the server has more (a `hasMore`, `has_more`, `hasNextPage` or `moreAvailable` flag decides; without one, a record total such as `totalCount`, `count`, `match_count` or `version_count` above the offset plus the records returned), and the words to use ("Showing 10 of 515", the largest of the records matched and those totals; `totalPages` is not a record total). When the tool's schema has a paging param (`skip`, `offset`, `start`, `page`, `cursor` and similar), the model is told to call it again for the next page; otherwise that a narrower question reaches the rest. The step reads "10 of 33 results" and adds "the server has more". The query writer of a further call to the same tool in the same answer sees what each earlier call sent, how many records it listed and the server's counts, fenced as third-party data, so it can set `skip`; the Release Communications hints say skip is the earlier offset plus the records listed. Items that share one citation (the CVEs of a KEV answer, which all cite the product page) each start their excerpt with their own title when it differs from the first one's, so every CVE keeps its ID and name.
- **Routing.** Names, aliases and hosts call a server, now only as whole words, so "learn.microsoft.com" does not name the server at www.microsoft.com. A host match may not continue into another label on either side: "microsoft.com.example", "x@kqlsearch.com" and "learn.microsoft.com" name nothing, a trailing sentence period still matches. A catalog entry whose host also serves other sites marks it `sharedHost` (Release Communications at www.microsoft.com, review round 1); its host is no name, so "microsoft.com" and "https://www.microsoft.com/x" do not make it a required source, while its name, aliases and full URL with its path still do. A server on a subdomain of its own site names the site's domain as an alias where the admin would type it: "windowsforum.com" names WindowsForum at mcp.windowsforum.com (review round 2); the parent domain is never derived from the host, because learn.microsoft.com does not own microsoft.com. Topics choose a server for docs and mixed questions and also match right before digits ("KB5058919"): roadmap, retirement, what's new, rollout, Azure update for Release Communications; KB, cumulative update, known issue, patch, update history for WindowsForum; end of life, end of support, lifecycle, EOL, support ends for endoflife.ai. Learn stays the default docs source.
- **Live check fixes (2026-11-05).** A live run against the three servers with gpt-oss:20b on Ollama found two gaps. The query writer filled optional params with null, as Release Communications' schemas default them to null, and validation refused the call; null params are now left out. Optional params left as empty or blank text are left out the same way (review round 2), so `"filter": ""` no longer blocks the call at the filter check; a required param left empty is refused before sending ("the <server> query left the <param> param empty, and <tool> needs it"). Without the OData guidance its oversized schema loses, the writer put plain words in `filter` and the server answered with an error; catalog entries can now carry `queryHints`, our own one-line note per tool given to the query writer outside the third-party fence (search takes title words, filter only OData; endoflife.ai product slugs and release cycles; KB numbers).
- **Disclosure.** The status strip, composer line, tooltip and hosted send confirmation name the new hosts from the same enabled-server list as before. The install review adds "Who runs it" (operator, policy link, notes such as WindowsForum's community text and endoflife.ai's call logging and data licence terms) and "Tools Chat will be offered" (the allowlist, or every listed tool when there is none). While offered tools are missing, "Where queries go" says Chat sends nothing to the host until they are back (review round 1). No prices are shown.

### Splashtop: support assistant and Open API connection (2026-11-09)

Decided by the maintainer on 2026-11-09; built on branch `splashtop/connection` after PR #174. User docs: `docs/gitbook/services/splashtop.md`.

- **Support references, no sign-in.** Splashtop Docs (named Splashtop Docs MCP on 2026-11-09 and Splashtop Docs on 2026-11-15; its job is to answer Splashtop questions from the documentation at support-splashtopbusiness.splashtop.com. The Splashtop API Reference listing, ReadMe's `docs.splashtop.com/mcp` with only the Open API endpoint reference, was removed from the catalog on 2026-11-09, leaving one Splashtop reference at that point; existing installs of it are dropped when state is read and a policy that lists `splashtop-docs` gets an ignored-entry warning) is a built-in public reference: a catalog entry with `builtin` instead of an MCP server, whose two tools (`search_articles`, `get_article`) call Splashtop's public Zendesk Help Center API from this device (`https://support-splashtopbusiness.splashtop.com/api/v2/help_center/articles/search.json?query=` and `/api/v2/help_center/{locale}/articles/{id}.json`, verified 2026-11-09, rate limit header 700). It runs through the MCP host (`McpEndpoint.builtin`), so install, off by default, revocation, the host's capped same-origin fetch, the call deadline, the tool allowlist, the egress checks on params, item IDs (`get_article.id` must come from the question or an earlier result) and the third-party fencing of results are the same as for any server. Article HTML becomes plain text capped at 8,000 characters; result links are kept only on the Help Center host. 404, 429 with the wait time, 5xx, network failures, unreadable answers and timeouts each have a designed message. The Marketplace tags it Built in.
- **Splashtop Agentic Packr Docs** (`splashtop-packr-kb`, added 2026-11-10 as Splashtop Agentic Packr Docs MCP) is the same built-in reference for a second Splashtop product: the Agentic Packr Help Center at support-splashtopagenticpackr.splashtop.com (same Zendesk endpoints, verified 2026-11-09; it publishes one locale, `en-us`, and its locale param says so). Both entries come from one Help Center factory in `electron/splashtop/knowledge-base.ts`, so host pinning, limits and the designed errors are shared and each error names its own listing and host. Routing: a name or topic of one server that sits inside a longer name or host of another catalog server does not count, so "Splashtop Agentic Packr", "Splashtop's Agentic Packr" and support-splashtopagenticpackr.splashtop.com ask only `splashtop-packr-kb` while "Splashtop" alone still asks `splashtop-kb`, and a question that mentions both separately asks both. The longer names come from the whole catalog, so a Packr question does not fall back to `splashtop-kb` when the Packr reference is off or not installed. A link to a catalog server's host, with its path, query and fragment up to whitespace or a delimiter (angle brackets, Markdown brackets and parentheses, quotes, a comma), names only that server, so words in a link's query (`?utm_source=kql`) do not name other servers; mentions outside the link, including right after it, still do. "Splashtop Packr" is an alias of the Packr reference. Catalog entries may carry `logo` (today only `"splashtop"`, a key of the shipped service logos); both Splashtop references set it, and the Marketplace card, spotlight, details dialog and Connections reference rows show the Splashtop logo for them instead of letters, as do the Chat first-run reference suggestions when one of them is among the two suggested. Built-in listings say on their Marketplace card that this device calls the public API, instead of "Tool calls run at" the publisher. `mcpChatServerOf` in `intune-chat/tools.ts` is the one catalog entry to Chat routing mapping.
- **Publisher of the Splashtop references** (2026-11-15). OpenAdminOS builds both references over Splashtop's public Help Centers, so both name OpenAdminOS as publisher and their names carry no "MCP" suffix; their operator line says OpenAdminOS builds the reference and Splashtop runs the Help Center on Zendesk. A built-in listing's install footer reads "Built into OpenAdminOS · reads" its host instead of "Public server from" the publisher, and its install review says OpenAdminOS calls the public API from this device instead of "This server is public". The earlier names stay Chat aliases, so "Splashtop Docs MCP" and "Splashtop Agentic Packr Docs MCP" still ask their reference.
- **Open API connection.** A vendor service per organization, not an MCP server, so no third party sees the token. It is not part of the Microsoft service registry (`services.ts` stays Graph only); `packages/agent-sdk/src/splashtop.ts` defines its regions, parts, change kinds and confirmation phrases. `OrganizationRecord.connections.splashtop` holds region, team id, account, `connectedAt`, `tokenSetAt`, `lastCheckedAt` and the `basic_info` scope keys, never the token. The token, created by a Team Owner or Super Admin at my.splashtop.com > Account Settings > Web API Tokens (Splashtop Enterprise only), is stored with Electron safeStorage under `userData/services/secrets/splashtop/<organization id>.bin` and sent only as a Bearer token to the region's host (Global/US `webapi.splashtop.com`, EU `webapi.splashtop.eu`, Oceania `webapi.splashtop.nr`), to paths under `/api/open/v1/` built from integer ids, with redirects never followed, a 20 second deadline and a 4 MB answer cap. Connect checks `GET users/basic_info` first and saves nothing on failure; the team id comes from its `scopes`, and a token that names no team is explained as a plan or role limit. Test repeats the check; Rotate token checks a new token at the same host and refuses one of another team; Disconnect deletes the token and the record and sends nothing. Connect, Rotate and Plan a change work only in the active organization. 401 (revoked, expired or another region), 403 (plan or role), 429 (wait time) and unreachable hosts have designed messages that name the host.
- **Audit.** `splashtop.connected`, `splashtop.token-rotated` and `splashtop.disconnected` configuration audit events (region, host, team, account, never the token), derived from the state diff like the other events. Disconnecting Microsoft 365 removes the organization's Splashtop connection in the same write and deletes its token right after the write and again in cleanup (on this version an organization is held by its Microsoft 365 connection), with `organizationRemoved: true`.
- **Reads.** Chat gets the read tools of the parts the token's `basic_info` scopes reach (computers `team_computers`, inventory `inventory`, users and groups `team_users` and `team_groups`, sessions and logs `logs`; policies and vulnerabilities are not named there and are always offered): `splashtop_list_computers`, `splashtop_get_inventory`, `splashtop_list_users`, `splashtop_list_groups`, `splashtop_list_sessions`, `splashtop_list_team_history`, `splashtop_list_policies`, `splashtop_list_vulnerabilities`. Each returns one page of at most 50 records with `page.next`; Splashtop lists computers, users, groups and policies whole, so OpenAdminOS pages them with offset and limit and reads details for the page only; sessions, team history and vulnerabilities use Splashtop's pages. Results are organization data: fenced as tenant data (`splashtop:<tool>`), counted as evidence, and their values are collected so they never reach a public reference query. The context is built per answer for the organization that holds the tenant, and every call checks the connection and token are still the ones the answer started with. Steps show "Reading Splashtop" with the Splashtop Open API as origin. Chat stays read-only.
- **Writes.** Plan a change on the Connections Splashtop line lists targets from Splashtop (first 200), the admin picks up to 50, and the host reads each target again, refuses ones that are gone, already changed or not changeable (team owner, already disabled, a session Splashtop says cannot be ended, the same name), and queues a system run `origin: "splashtop-change"` at the typed confirmation gate, with one action per target showing current value and change. Kinds: reboot computers (normal reboot or Streamer restart), delete computers, disable users, end sessions (destructive), rename computers (not destructive). Phrases: `REBOOT n COMPUTERS`, `DELETE n COMPUTERS`, `DISABLE n USERS`, `END n SESSIONS`, `RENAME n COMPUTERS`. Confirmation uses the existing `confirmRun` path with `activeOrganizationOnly`; apply goes through the run's own organization's connection (same tenant, same region), checks every stored action against the request kinds the host plans for that team before sending, runs in order and stops at the first error with an exact count. Follow-ups after the security review (2026-11-09): a plan records the `connectedAt` of the connection it was read through, and apply refuses a plan whose connection was made again since (or that has none), which also binds end-session actions, whose path names no team; Disconnect of Splashtop blocks new applies for the organization, stops its running Splashtop changes (the request in flight is aborted, the run is marked failed with its exact count) and waits for them before the token is deleted. Chat does not prepare changes: its write-intent block runs before the model.
- **Marketplace and logo.** The Splashtop listing (Connection, Built in) replaces the Coming soon card and opens `/connections?connect=splashtop`. The logo is Splashtop's square press kit logo, unmodified, in `apps/desktop/src/assets/service-logos/` with its row in that folder's NOTICE (trademark disclaimer), shown through `ServiceMark` (`serviceId="splashtop"`) on Connections and on the Marketplace listing, on a white tile in both themes because its wordmark is dark.
- **Not done, flagged for review.** `TODO(ugur)`: agents cannot declare or use Splashtop yet, because `services` is typed as Microsoft `ServiceId` across manifests, gating, QA and the schema. `TODO(ugur)`: an organization with Splashtop and no Microsoft 365 needs the active organization to stop deriving from `activeTenantId`. The reach map does not show Splashtop yet.

### Sophos Central connector (2026-11-24)

Connections and Marketplace label Sophos Central Preview. An active organization can hold one Sophos tenant. Partner, distributor, organization and MSP credentials are unsupported. A Super Admin creates tenant credentials under Global Settings → API Credentials. Use Service Principal Read-Only for reads and Service Principal Management for isolation, release and scans. The secret appears once. The card shows when the connection was made and last checked. Test checks fresh credentials. Test, reads and writes persist credential, permission and rate-limit failures until the next successful check. An unreadable connection record can be disconnected and replaced.

Electron safeStorage holds the client ID and secret separately for each organization. The OAuth bearer token stays in memory for up to one hour. Reads refresh a rejected token and retry once. The global identity response must identify a tenant and a valid Sophos regional HTTPS host. Regional calls carry that tenant ID, use fixed API paths, and refuse redirects. Disconnect requires confirmation. Disconnect and organization removal delete the saved credential from this device. The credential stays valid in Sophos Central until removed there. Local reset seals secure storage and removes the data folder.

Chat reads endpoints, common alerts, SIEM events and alerts, firewall inventory and groups, and account health from the active organization's region. The Connections reach map and Chat data boundary name the regional API host. Reads are live and paged where applicable. SIEM covers the last 24 hours. The firewall API does not expose traffic logs. Tool results are organization data and follow the model's existing local or hosted data destination.

Connections prepares endpoint isolation, release and scan plans. Each plan resolves up to 50 exact endpoint IDs and hostnames, displays the current isolation status, and requires typed confirmation in Runs. Isolation and release require a reason. Apply uses the connection that prepared the plan and stops at the first rejected or uncertain request. Before each request, apply reads the endpoint in the full view. Isolation and release stop when the current state changed or already matches the request. Plans require a reported isolation state for isolation and release. Scans require the endpoint to still exist. Cancel aborts pending requests and retries. Disconnect stops active Sophos changes before removing the local credential. Failed Sophos Central and Splashtop change runs show the vendor error, progress and links to prepare another plan or verify the outcome in the vendor console. Acceptance requires the requested isolation flag or a scan status of requested. Sophos Central reports the resulting device state. Read retries are bounded. Writes retry explicit rate-limit refusals and surface transient failures as an uncertain outcome. The connector uses a text mark pending Sophos logo licensing.

### Chat steps, source routing and follow-ups (2026-11-04)

Decided with the user after a docs question ("What does the Microsoft Learn say about Defender for macOS?") refreshed eight tenant resources, never called the installed Learn server, cited the hidden local index as Microsoft Learn, and showed only "Investigative mode started." while it ran.

- **Question kinds.** The answering model classifies the question, and the keyword rule is a veto (decision 2026-11-04). In the tool loop, the model's first reply adds `kind` (docs, tenant or mixed) and `sources` (installed server ids or `docs-index`) to its JSON; no extra model call is made. Declared sources are shown in the first step as the model's intent and are never required calls; required stays the servers the question names, topic matches and Learn as the docs default. Docs means public product knowledge only, with no fact about this tenant needed; when unsure, mixed. A missing or invalid kind gets one repair, then `classifyChatQuestion` (keyword rules) decides. A docs label stands only when `hasTenantReference` finds nothing ("our", "which", "your", a possessive such as "Bob's", a value such as "HR-LAPTOP-07"); otherwise it becomes mixed and the first step says "Treated as docs and tenant: the question mentions your tenant." First-person wording in a how-to is not such a reference (decision 2026-11-10, `hasStrongTenantReference`): in a question where the admin asks how to do something themselves ("how do I", "how can we", "how should I", "how would we", "how to"), the words "my", "mine", "our", "we" and "us" are the admin speaking, so "how do I upload my first app?" stays docs when the model says docs. Questions about where the tenant stands ("how do we compare to the baseline", "how does our compliance look", "how do my devices stay compliant") are not how-tos and still veto. Before this, that question was forced to mixed, refreshed Graph, rejected the model's docs answer and sent cached Intune app rows to the provider for an answer that used none of them. A state word ("which", "list", "show", "how many"), "your", a possessive, a tenant value, and first-person wording in any other question form still veto. A tenant value is read from the question as written, so "us@contoso.com" and "US-LAPTOP-07" stay tenant values. A how-to whose own verb is to look at the admin's things also vetoes: see, view, check, verify, confirm, know, find, identify, "tell if", or "look at", "look up", "look for" or "look into" right after the opening (one adverb may sit between), then a first-person word directly or after a word such as "if" or "which of", then something a tenant holds after at most three more words of the same phrase, which a preposition or conjunction ends (devices, users, groups, policies, apps, sign-ins, licenses, "compliant", "encrypted", "score" and the like): "how do I see my noncompliant devices", "how do I check if our devices are compliant", "how can we tell if we are compliant". It does not veto a look that is the purpose of another verb ("how do I configure Intune to monitor our devices"), another clause ("how do I check a policy setting before we deploy it"), other things of the admin's ("how do I see my options for device enrollment", "how do I check my work before deploying apps") or "tell my team". Tenant values are matched in linear time, so a question at the 20,000 character limit does not stall the main process; a name such as HR-LAPTOP-07 is read run by run and has no length limit. The rule is a keyword heuristic on purpose: it prefers leaving a question to the model over forcing tenant access, because a docs answer says "Your tenant is not checked" and offers the tenant check as a follow-up, while a wrong veto sends tenant rows to the provider for a procedure. Where the tenant stands is recognised by the verb with what follows it ("compare to", "stand on", "score on", "do on", "do with", also with an adverb as in "how do we actually stand on Secure Score"), so "how do we perform an unattended installation" and "how do we look up an application ID" stay how-tos. Both rules ask for tenant facts, not for a procedure. Decided 2026-11-10: a how-to about tenant objects in a problem state ("how do I fix our noncompliant devices?") stays with the model, and the rule is not widened for verbs outside the list ("audit our sign-ins", "review our policies") or for an object named before the first-person word ("check the compliance of our devices"), because more verbs would also veto plain procedures such as "review our deployment plan". The keyword fallback and the deterministic path keep `hasTenantReference`. Trust note: a how-to that would be better with tenant data ("how can we improve our secure score?") is now docs when the model says docs; the tenant follow-up chip offers the check. A docs label is also vetoed, for the model and the keyword rules alike, when an answer in the conversation memory window used tenant data ("earlier answers in this chat used your tenant data"), because the memory is in the prompt and a docs answer could repeat tenant numbers. The planned-resources fallback is not a veto. The kind is decided once and can only be upgraded: a docs run that calls a tenant tool becomes mixed, shown as its own step, and then needs tenant evidence like any tenant or mixed answer. The evidence guard keys on the kind, not on planned resources; only small talk is exempt. The graph-cache-refresh no longer runs before the loop: it runs once the kind is tenant or mixed, or at an upgrade, before the first tenant tool, so a docs question that stays docs makes no Graph calls. A roadmap question defers the refresh until a tenant tool actually runs. A hosted loop fallback uses the pack read after the refresh. A refresh that fails shows on its step with the real message and the answer continues; a stop during it ends the answer. Questions a direct answer covers keep the refresh before the answer. The deterministic path (small models, the deterministic setting and direct answers) keeps the keyword kind and the refresh before the answer. The first timeline step appears at once and gets the kind and sources when the model's first reply arrives. Trust note: the veto only catches wording, so a tenant question phrased in general words ("What are unmanaged devices?") is docs when the model says docs; the model's own judgement is relied on there.
- **A how-to reads the article before it answers (decision 2026-11-10).** Search results from an MCP docs server are titles and short excerpts, and they rarely hold the steps. When the admin's question is a how-to and the model writes a final answer after results from a server that also has a tool reading one result by its id (`itemIds` with `params` in the catalog, such as `get_article` or `get_kb_article`) without that tool having answered in this answer, the loop asks once for it (a read that was requested but sent nothing, or failed, does not count): the step reads "Answered from search excerpts · asked the model to read the best match first". The host writes the id from the earlier results as for any MCP call. A second answer without the read is accepted, so the cost is at most one extra model call. Voice answers and small talk are exempt, and the MCP tool rules in the prompt say the same so most models read the article unprompted. The step of such a read names the item ("get_article · Package your own installer with AI"); its sent text stays the exact id.
- **Citations name what the answer relies on.** The prompt tells the model not to cite a local docs passage or an MCP result only to say that it does not apply, in the tool loop and in the deterministic answer prompt alike; such a source stays under "Also consulted". Tenant sources keep coming from the executed trace, not from citations: they show what was read.
- **Local docs index titles.** An index built before 2026-11-10 did not strip front matter whose closing line carries a trailing space (1,916 Learn pages in the 2026-08-26 index), so those pages took their title from the YAML comment "# Customer intent: ..." and kept the front matter in their first chunk. `repairFrontMatter` fixes both when the index loads: the front matter title becomes the page title for every chunk and the front matter leaves the text; the vectors are untouched. `model/eval/build-index.mjs` now strips front matter with a BOM, CRLF or trailing spaces and reads the front matter title first, so the next index build needs no repair.
- **Docs questions never touch the tenant.** No Graph refresh, no direct cache answers and no tenant tools in the prompt. When the model still asks for a tenant tool, the question becomes mixed: a step says so, the planned tenant data is refreshed, the tool runs and the tenant-evidence guard then applies. The evidence guard never forces tenant tools on a docs question. The planner's resources are kept only as the tenant tie-in for a follow-up. A service the tenant has not connected does not block a docs question: the planner's resources come from keywords, so "How does Microsoft Sentinel correlate alerts into incidents?" plans Defender alerts and incidents. When a documentation source is available (an MCP server offered to the model or the local docs index), the access line ("Defender is not connected for this tenant. Add it in Settings, Tenants.") waits for the kind: it is the answer only once the kind settles to tenant or mixed, before any tenant data is read, and a docs kind is answered from documentation. Without any documentation source the access line is the answer at once, as before. Tenant and mixed questions keep the tenant-evidence guard, also after an MCP call.
- **Source routing is layered.** Each catalog entry carries our own `useFor` line, names an admin may use (`aliases`) and `topics`; the prompt lists the `useFor` lines. A server the question names by name, alias or host is required, and the loop asks the model to call it before it may finish (two retries, then the answer stands with a notice naming each source it skipped: "Microsoft Learn was not consulted for this answer. The model answered without calling it."). For docs and mixed questions, servers whose topics match are chosen too ("kql" chooses KQL Search). For a docs question with none chosen, Microsoft Learn is chosen when installed; a mixed question never gets a third-party call it did not name or match. Servers first, the local index as fallback (Microsoft Learn since 2026-11-04, every server since 2026-11-10): when a server is chosen for the question, and while the model has yet to classify it, the local docs index is not put in the prompt up front. Before 2026-11-10 only Learn held it back, so a Splashtop question answered by the Splashtop servers still got 12 Microsoft passages about other topics. A server counts as in play when the plan chose it, or when the model's classifying reply declares it in `sources` or requests one of its tools; a requested server is treated as declared. The index is searched right after the classification when no server is in play, and otherwise only when no server answered: a call failed, was blocked or returned nothing, and no chosen server is left to ask. That search is its own step naming the reason ("Searched the local docs index, because Microsoft Learn returned nothing", "... because KQL Search returned nothing"), and the first step says so up front ("Sources: KQL Search, then the local docs index if KQL Search does not answer", or "... if none of them answers" for several servers). A declared server is in that sentence too, without becoming a required call: with no server chosen it leads the list ("Sources: KQL Search, chosen by the model, then the local docs index if KQL Search does not answer"), and next to a chosen server the sentence reads "... then the local docs index if no server answers. The model also plans to ask KQL Search." With several chosen or declared servers the index waits until each was asked; once any server returned results it stays out for that answer. When a declared server was never asked, or a chosen one failed and the model then skips another chosen one, the index loads before the final answer is kept and the model answers once more with the passages; the step of a declared server that was never asked reads "Searched the local docs index, because KQL Search was not asked". A chosen server that was never asked at all keeps the "was not consulted" notice and loads no index. A call with no results does not count as that server answering. A tenant question never gets the index, also not as the fallback for a server it names. The rule covers every chosen server, also KQL Search and IntuneAutomation, not only documentation servers (decision 2026-11-10). The `@` picker is out of scope for v1.
- **Microsoft 365 roadmap.** Roadmap and upcoming-release questions that mention the tenant are mixed. When enabled, Microsoft Release Communications leads, including when the model gives the question a tenant label or leaves the kind out. Chat waits for a public lookup before checking tenant data for relevance. The list tool searches titles, so Chat omits bare Microsoft 365, Office 365, M365 and O365 search terms. Specific title searches, filters and paging arguments are kept. What ran discloses a parameterless request and shows the server's error detail when supplied. If the lookup fails or the server was skipped, Chat says the roadmap could not be checked. When the source is missing or disabled, Chat gives the Marketplace recovery without calling the model or reading tenant data. When only the source needs to recover, Chat suggests trying later. The failure reports tenant coverage for tenant or mixed questions. Local docs and tenant inventory cannot establish current roadmap items.

- **Labels come from the trace.** Answer text is attributed to Microsoft Learn only when a Learn call answered (a failed or blocked call does not count); otherwise attribution phrases ("Microsoft Learn says", "according to Microsoft Learn") outside code name the Microsoft documentation, live while streaming and in the stored answer. Other mentions of Learn are left alone. Cached tenant rows in a deterministic answer count as tenant evidence (`tenantContext`), so its tenant statements get a tenant block. When an answer cites nothing, MCP results from calls that answered are listed as Consulted. Local passages are named the local docs index in the prompt. Documentation and tenant blocks, their labels and the source cards are derived from the stored citation targets and tool trace, never from model text.
- **Citations.** One registry numbers sources in the order the model sees them: local passages first, then MCP results, at most ten per call. MCP results are read by their structure from the whole result (the host returns the structured content or the parsed JSON next to the text it caps at 12,000 characters): Learn search by `title`, `contentUrl` and `content`, a fetched page by its first heading and the fetched URL, KQL Search and IntuneAutomation items by title or name and their link. A matched item is not searched further, so links inside its content never become cards; only text with no structure falls back to its Markdown links. The model sees each result as "[n] Title, URL" before its excerpt, the excerpts of one page share its number, and one prompt line tells it to cite those numbers. A citation that matches no source stays plain text.
- **Steps.** `ChatStepRecorder` records plan, docs index, Graph refresh, each MCP call with the exact text sent, each cache or Graph tool, and the model step, each with title, detail, duration and origin (On device, Microsoft Graph, the third-party host, or the model provider; a local model is On device). Steps are append-only and chronological, live and stored; the renderer also keeps visible rows in place. Each model call of the tool loop is its own step: "Working" with the provider and model, "Writing the answer" once a streamed reply is a final answer, then finished with its decision ("Chose to ask Microsoft Learn", "Chose to query cached Intune managed devices", "Wrote the answer", or the repair it needed) before the work it chose appends below it. "Read the question" shows at once and, when the model classifies, finishes as soon as the local plan is ready; the classification and any veto wording show on the model step that made it. The pending scope line names only the current step's title. Each change streams as a `steps` event with the full list; the answer stores the list (`answer_meta_json` with the question kind, citation targets and follow-ups) and reloads with it. The folded summary names what left the device: search text to each MCP host the query reached (`mcpSource.sentToHost`; blocked calls and calls that failed before sending sent nothing) answer context to a hosted provider, and the requests made to Microsoft Graph (they go to the tenant's own Microsoft endpoint and are listed so the admin sees every request that left the device). An MCP step shows "writing the query from your question" and no sent text until the written query passed every check; a call that stopped before sending is titled "Did not send a <server> query" with the reason, and only a call that reached the host and then failed is "Could not reach <server>".
- **Follow-ups.** The final protocol JSON accepts an optional `next` array; at most two, trimmed, at most 120 characters, no write intent (`planChatContext().hasWriteIntent`), no links, and nothing the MCP egress rules would block. A follow-up is in the admin's voice, something they would type: an offer ("Would you like to...", "Do you want me to...", "Should I...") is rewritten as the request ("Check our macOS onboarding status"), and other text that speaks to the admin is dropped. A model follow-up whose words overlap the deterministic one by half or more (of the shorter one, ignoring words such as check, our and tenant) is dropped. A docs question with a tenant tie-in also gets a deterministic follow-up first, with counts from the local cache only ("Check our 5 macOS devices for Defender in Intune"); the deterministic answer path produces it too. An answer that read tenant data (a tenant or mixed kind, a Graph refresh or any tenant tool) never offers a model-written follow-up: the model wrote `next` after reading tenant rows, a field no index knows (a street address, a description) could pass the checks, and a sent suggestion becomes the MCP query writer's current question. Such an answer offers only a follow-up code builds from a template, the platform the question names and the cached count ("Show compliance and last sync for our 5 macOS devices"), and only when it does not repeat the question; otherwise none. The rule follows the prompt's provenance, not the question kind: where the answering prompt is built, on the send and stream paths alike, the host records whether it held anything besides the admin's current question, public documentation and MCP results, and the app's own instructions. Conversation memory (it holds earlier answers, also legacy tenant answers stored before steps and tenant markers existed), attached workspace evidence, notes or instructions, the deterministic answer pack with its cache status and rows, and tenant data the answer read all make the prompt private. After a private prompt only the follow-up code builds is offered; model-written follow-ups remain only for a public-only prompt, such as a fresh docs question with no history and no attached context. The answer stores the flag (`privatePrompt` in `answer_meta_json`), and the chip, the composer ghost text and a reload all read the stored follow-ups. The chat `title` stays model-written with its checks, since it never becomes a question. The latest answer's first follow-up shows as ghost text in the empty composer: Tab fills it, Escape dismisses it, typing hides it, Tab works as usual otherwise, screen readers hear "Suggestion: ..., press Tab to use it, Escape to dismiss". One chip under the answer, the first follow-up, fills the composer. Nothing is sent automatically.
- **Review round 1 fixes (2026-11-04).** Turning an MCP server off or uninstalling it revokes the calls of answers already running: the host keeps an authorization generation per server that disable and uninstall bump inside the serialized state write, a call carries the generation its answer saw, and the host reads the installed and enabled state again right before dispatch, also before reopening a session. A refused call sends nothing ("Microsoft Learn was turned off during this answer. Nothing was sent."). An install whose connect an uninstall overtook is not written back. When the reply that decided the question kind is a final answer and the classification loads local docs passages, the model answers again with them; only sources whose content entered a model request are returned as consulted and citable. An empty final answer, also one that is only fences, is retried within the bounded repair budget and then falls back with a designed notice. Titles and follow-ups are checked against the tenant name terms and cached identity values also when no MCP server is installed. Marketplace toggle and uninstall failures name the action ("Could not turn off KQL Search", "Could not uninstall KQL Search").
- **Small models and the status strip.** The size gate is unchanged (local 1B to 6B and names with tiny, small, mini, nano or phi). The status strip lists MCP hosts only when the model is offered the tools.
- **Live answer.** From the moment of sending, the answer area shows the scope line and the step timeline; before the host sends a step it shows a "Reading the question" row with a skeleton detail. The scope line shimmer stops under reduced motion. The streaming run is also kept outside the Chat page (`src/state/live-chat-run.ts`), so a Chat page opened again during the run (after visiting another page) shows the same scope line, steps and Stop; before, it showed the question with nothing under it until the saved answer loaded. After a full renderer reload, the same window retrieves its active answers from main. A process restart marks unfinished answers interrupted. With an adapter that streams incrementally (`RunLlmApi.streamsIncrementally`: Ollama, LM Studio, Azure OpenAI, Claude Code, Copilot, Gemini, Apple Foundation), each loop reply is streamed; once it is recognizably a final action (`"final":true` and the `answer` string, in any key order) the answer is decoded as it arrives and sent as deltas, relabelled like the stored answer. Tool calls are never shown, a final the loop rejects is withdrawn, and the parsed reply replaces the streamed text. Codex CLI (`codex exec --json`) sends the reply as one `item.completed` event, so its answer appears at once; the skeleton and steps cover the wait.
- **Answer header and sources.** The line above an answer shows the tenant and the age of its data when the tenant was used; what the answer used is named in the step summary (changed in the Chat UI pass below). The "How I checked" disclosure is gone; its tenant sources and tool calls show under the timeline when the step summary is expanded. The summary's sources come from the citation targets, steps and trace, and its time is the run's wall time. Source cards merge chunks of one article by URL (fragment, locale segment and trailing slash ignored); the host gives such chunks one number, and every number of a merged card shows that card's number. Adjacent citation chips are sorted and deduplicated. A tenant question never searches the local docs index; while the model classifies, the index waits for the decided kind.
- **Answer wording.** The prompt tells the model not to describe its sources, the provider or whether the tenant was checked, because the interface shows them, and to keep limits of the content itself. Follow-ups must be answerable with the listed tools: the deterministic device follow-up names a topic only when the device records hold it (compliance, encryption, BitLocker, FileVault) and otherwise offers "Show compliance and last sync for our N devices"; model follow-ups are constrained through the protocol (detecting checks on data no tool returns is not cheap in general). An agent is suggested only when a matched term is its own topic, not a shared device word, and at most one is shown.
- **Review fixes (2026-11-04).** A rejected streamed final is withdrawn as its model step settles, before any refresh, tool or fallback. A finished run opens its conversation only while the Chat page that sent it is mounted. Live runs are kept by stream id. Live text is sent at most every 32 ms, always in full, with the stored answer last. The egress line lists requests to Microsoft Graph. Spoken Nova answers with a hosted reasoning provider keep one short disclosure line, since Nova has no step summary.
- **Parsing.** A final reply that is one JSON object, bare or in one outer fence, is parsed before the fence scan, so an answer that contains a fenced KQL or PowerShell block is not read as malformed tool JSON.
- **Chat UI pass (2026-11-04).** From a docs answer on a hosted model that repeated "Microsoft Learn" three times, numbered sources it did not cite and covered the sources with the Scroll to latest button.
  - *Header.* A docs answer that never touched the tenant (kind docs, no refresh and no tenant tool) shows no tenant chip; the summary row says "Tenant not used". Tenant and mixed answers keep the chip and the data age. The source names appear once, in the summary row. Documentation and tenant blocks are labelled only when an answer has both.
  - *Summary row.* One row: an icon per origin with its step count (on device, Microsoft Graph, MCP hosts, model provider; names in the tooltip and for screen readers), step count, wall time, sources, then "Sent: answer context to OpenAI Codex, search text to learn.microsoft.com". The steps part expands to the full timeline; "Sent" expands to exactly what left the device: each MCP host with the exact search text, each Graph request step, and for a hosted model the answer context (the question, recent turns of this chat and the results of the steps). Local runs say "Nothing left this device" with nothing to expand.
  - *Citations.* Only cited sources are numbered, 1..N in order of first appearance outside code; adjacent chips follow that order. The numbering is computed from the stored answer and its citation targets, so a reloaded message numbers the same, and "Copy response" copies the shown numbers. Sources the answer was given but does not cite sit under a collapsed "Also consulted". When nothing is cited, MCP results show as "Consulted" as before.
  - *Sources list.* One line per source (number, title linking to the page, host or index file and date), three shown and the rest under "Show N more". The heading names the third-party hosts once: "Sources · learn.microsoft.com, not verified by OpenAdminOS". Chips are 12 px on a neutral fill (contrast 5.7:1 light, 8.2:1 dark). Hovering or focusing a chip shows the cited passage excerpt, title and host (also its accessible description); clicking reveals, scrolls to, focuses and briefly highlights its row. The host stores the excerpt with each citation target (`excerpt`, plain text, about 320 characters). "Open in Learn" links the Learn page that supplies more than half of an answer's citations.
  - *Follow-up.* One quiet chip under the answer with the first follow-up, next to the composer ghost text. When a docs answer's follow-up would read tenant data (the deterministic tie-in, or wording `hasTenantReference` flags; stored as `tenantFollowUps`), the chip carries "Uses tenant data". Clicking fills the composer; nothing is sent.
  - *Chat titles.* The first answer of a new chat may return `title` in its final JSON: plain text on one line, at most 60 characters, no links, no write intent, no tenant values (checked like `next`). It names the chat in the sidebar and header unless the chat was renamed meanwhile; otherwise, and on the deterministic path, the chat keeps the trimmed question. The title is asked for only on that first answer and costs no extra model call.
  - *Composer privacy disclosure.* The footer stays on one line. It always shows the current local boundary or hosted destination, including on the first message and after switching providers or models. It flags when tool queries can leave the device. The Privacy details button opens a keyboard-accessible popover with the full model, destination and enabled-tool disclosures, including every MCP host and the filter caveat.
  - *Other.* Scroll to latest sits in its own row above the composer, outside the scrolling conversation. Each numbered step in an answer has a copy button (plain text, without citation numbers), shown on hover and keyboard focus.

### Local model accuracy in Chat (2026-11-19)

Tester findings on 2026-11-18 with the local OpenAdmin 8B model: device counts
read from sample rows (3 noncompliant instead of 6), no per OS split, unmanaged
Entra devices listed as Intune devices, follow-ups planned from scratch, and auto
mode spending up to about 22 model calls before a fallback whose notice blamed
the format. Decisions:

- Code does the counting. `count_cached {resource, where?, filters?, groupBy?,
  list?}` counts every cached row in SQL under the filters, with one breakdown
  per groupBy field, and returns the matching rows when at most 50 match. The
  loop prompt sends every count and breakdown to it.
- Device questions in a closed list of sentence shapes are computed in code:
  a count of Intune devices (optionally of one OS, of one compliance state, or
  synced or not synced in the last N days, this week, this month or today)
  with optional clauses for a per OS or per compliance state split, one
  subset to list ("and which are not compliant", "and how many are Windows")
  or "list them"; a list of devices by compliance state or by sync window; the
  follow-ups "only Windows", "only the compliant ones", "which of those are
  Windows", "which of those are not compliant", "which of those synced this
  month" and "what about macOS"; and "why is <device> not compliant". Each
  shape is read as a whole sentence. Any other question, including one with a
  word, number, "or", negation or clause outside its shape, goes to the
  planner as before. An open reading of the words was tried first and kept
  computing answers to other questions (a dropped "not", "or" read as "and",
  "Windows 11" read as Windows, independent clauses read as a subset), so the
  list is closed and grows only by adding a tested shape. Only "devices" (or
  "Macs") names the inventory, since "computers" would also count phones;
  "iOS" is Intune's iOS/iPadOS platform, and "iPadOS", "iPad" and "iPhone"
  questions go to the planner, because whether an iPad reports
  operatingSystem "iOS" or "iPadOS" is not documented and could not be checked
  on a tenant (2026-11-20, the Lokka tenant has no iPad); a sync window must
  be one day to ten years, times compare as times, and "today", "this week"
  and "this month" start in this device's time zone; a later sentence with
  its own subject is its own question and goes to the planner; "list their
  names" together with a subset asks for two lists and goes to the planner;
  "what about macOS" asks the stored question again with macOS swapped in or
  added in the same shape, with a relative sync window ("today", "in the last
  7 days") read again at the time of the switch from the question that set
  it, also after a further switch or narrowing (its split, subset, count or list), replacing the OS
  in the set and the subset alike, and a split that was over a follow-up's
  subset is not rebuilt; a split asked after the subset clause could mean
  either and goes to the planner; a turn with attached workspace context goes
  to the planner, and no direct answer from the cache stands in for it, since
  code reads none of its instructions; once a model wrote an answer in a
  chat, its memory may hold a standing instruction ("for the rest of this
  chat, exclude WIN-"), so the chat's later questions go to the model, and the
  older direct cache answers (compliance, encryption, app platform counts) are
  left to the model too, in both send paths; a write request refused in chat
  carries no model name, since code wrote it; a plain
  or tenant-wide "how many devices" can mean Intune or Entra devices and goes
  to the planner, so a count is computed only when its counted clause names
  Intune, managed devices, a compliance state or a sync window (a later
  clause about compliance does not qualify it); devices with no reported sync
  time are said, not silently left out of a sync window; a device Intune
  reports as never synced (0001-01-01) reads "no sync reported", and a sync
  time that does not parse is never shown as a date; dates are
  shown on this device's calendar; when the cache is partial, an unfiltered
  count leads with the total Graph reported (or says "at least" the cached
  count) and filtered counts and splits say they cover the cached part only;
  a device lookup is
  resolved again by name in the snapshot that answers; Entra device questions
  always go to the planner. The deterministic
  answer pack carries the result as an authoritative `computedResult` (exact
  counts, the full filtered list, plain fact lines) and no sample rows for
  that resource, only for a tenant or mixed question whose resource the tenant
  grants. "Not compliant" is Intune's `noncompliant` state, as the direct
  evidence answers count it; grace period is its own state. A failed latest
  refresh is said in the computed answer. Chat, Nova and the multi-tenant
  dossier show cache refreshes as an absolute date and time. They share
  Electron's app locale and the device time zone resolved at launch. Chat
  labels the epoch marker for data made stale by a write as
  "Before the last write (stale)". Device
  last-sync dates omit the time and show the year when it differs from the
  current year in that time zone. Chat prompts ask the model to use the
  formatted facts, and Nova formats any remaining ISO timestamps before
  speaking them. Evidence and audit records retain the exact timestamps.
  `count_cached` on a resource that was never refreshed returns no count.
- Intune is the device inventory. Device, OS, sync and compliance wording plans
  `managedDevices` only; `entraDevices` joins for Entra, directory, join,
  registration, stale-device cleanup, duplicate and deleted-record wording.
- Row samples use structured filters for the OS and compliance state a question
  names, and question words are no longer ANDed as text matches. A "why"
  question gets no field filter, since its state and any OS word are the
  premise or part of a device name ("why is Windows-Lab not compliant"), so
  the named device stays in the samples; every other question keeps both, and
  any cached device the question names by its whole name goes first in the
  samples, with or without filters ("is Windows-Lab compliant" about a Mac,
  "why is 上海总部 not compliant"), so no later cap drops it; it is marked
  `namedInQuestion`, so it is not read as a row that matched the filters.
- Follow-ups: the structured result of the last answer is stored per
  conversation (`chat_result_context`: resource, filters, label, total and up
  to 500 matched row ids; deleted with the conversation) and a follow-up such
  as "only Windows" or "which of those synced this month" narrows those rows
  by id: a device added by a later refresh is not part of the previous answer,
  a device whose values changed stays in it, is listed with its current
  values and is counted as no longer matching, one that left the cache is said
  to be gone, and every requested narrowing, also a repeated one, applies to
  the current values. In a two-clause question each filter belongs to its
  clause: the first clause is the counted set, the second the listed subset. A different value on a field already filtered after a switch lead
  ("what about macOS" after Windows) asks the same question of a fresh set.
  "Which of those are compliant now?" names the previous rows, so it is read
  on them by id with their current values even though the previous answer
  filtered on compliance; "only the compliant ones" does not and goes to the
  planner, and so does a later "what about macOS?", which would need both
  compliance values, also after a further narrowing such as "only Windows".
  What ran shows the filters of a follow-up, not the row ids. A device
  lookup stores no follow-up context, and a stopped turn clears the context. When the previous answer matched more
  than 500 rows, no rows were kept and "of those" goes to the planner. Any other answer clears the context, and
  follow-up planning reads write intent from the current question only. Short
  follow-ups are planned with the previous question as context. The context is
  stored only when the visible answer came from the computed result (code, or
  a model writing from the pack), never from a loop answer that read the data
  its own way.
- Questions the data cannot answer: "why is <device> not compliant" names the
  device's cached state (the device is found by its exact cached name,
  ignoring case, so "PC1" and "Front Desk" match and "my laptop" does not;
  the whole name is tried first, so "Device Lab" is never answered as "Lab";
  the name as asked is resolved again in the snapshot that answers, and when
  a refresh made it mean another device, or none, the planner answers; the
  name keeps its own spacing and punctuation, so "Front  Desk" is not "Front
  Desk" and "Alice’s iPhone" is not "Alice's iPhone"; letters of any script
  count and case is folded with Unicode rules, so "Élodie’s iPhone" matches
  as typed in any case),
  says the failing rule is not in the cached data, and
  gives the last sync as the lead, with nothing invented. Only a failing state
  (noncompliant, conflict, error) and grace period get that guidance. A
  compliant device gets its premise corrected ("is compliant in this snapshot,
  so no compliance rule is failing for it here") and no failed-rule or lead
  wording; a grace period device is worded as an unmet setting; any other
  state says the snapshot does not establish a failure. The last sync is
  named as a lead only when it is at least 7 days old. A failed latest
  refresh is said first. A name two cached
  records share goes to the planner, so code never picks one. The device name
  is resolved against the cache at question time; a device first seen by this
  turn's refresh is answered by the planner path.
- A local model never writes the answer to a question code has computed (a
  count, breakdown, filtered list, follow-up or device lookup): code renders
  the facts with no model call, in auto and deterministic mode, and What ran
  shows the cache read. Checking a small model's prose against the facts kept
  missing contradictions ("4 are not compliant" next to the right list, an
  invented reason next to the right sync date), so the prose is not written.
  Always investigative mode keeps the model's loop, and a hosted model writes
  from the authoritative pack as before.
- Auto mode, local model, Chat: a compact loop budget (four iterations, one
  repair for malformed, empty, unfinished or evidence-free replies, no repair
  turn for a missing question kind, and at most four model calls). The short query-writing call of an MCP tool counts against the same
  budget. A lookup that would leave no call for the answer is skipped. A repair
  for a missing source or a full article runs when the model has room to request
  it and use it. If the model exhausts the budget, Chat can show a verified
  cached result only when the structured matcher matched the current question
  and the matching snapshot is available. Code renders the count and list from
  that same result. Otherwise Chat records a failed answer that names the
  reason and which relevant checks ran, and offers retry or model fit as
  applicable. A model whose repeated failures move it off the tool loop gets
  the same relevance rule. A model too small for tools keeps the normal
  deterministic path with its promise retries. Stop pressed while the providers
  are still being read ends
  in the designed cancelled answer, not an abort error. A second
  progress-only reply falls back as `unfinished` instead of being kept, unless
  a lookup in the turn failed: then, as for an empty answer, the turn says no
  verified count is available instead of falling back. Only a read of a
  refreshed cache clears a failed lookup; a retry that finds the resource not
  cached keeps it pending. A rejected `count_cached` call blocks a zero answer as a
  rejected `query_cache` does. A context overflow returns the provider's error
  as `failureDetail` for model fit. Always investigative mode keeps its larger
  loop budget. The verified-cache recovery rule also applies after an always
  investigative local Chat run fails.
- The loop returns `failureReason`: `malformed`, `thinking-only` (a reply with
  no text), `context-too-small`, `iteration-cap`, `no-evidence`,
  `empty-answer`, `unfinished` or `provider-unavailable`. Local fallbacks say
  what happened in plain words, for example "The local model did not finish
  its plan. Answered from cached data instead." The per-model failure memory
  (two failures, in memory until restart) now says what the model did on each
  failed turn since its last success ("did not fit its context window twice")
  instead of blaming the format. A context overflow concerns the current
  question and does not count toward disabling tools on later turns. A local model
  that cannot be reached (connection refused, server not running) ends the
  loop as `provider-unavailable` with the error as `failureDetail`, is not
  counted against the model, and the fallback then shows the provider's
  designed error. `count_cached`
  and `query_cache` refuse an `in` list of more than 20 values instead of
  cutting it, so a count is never stated as exact over a cut list.
