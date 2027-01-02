import { type Metadata } from "next";
import Link from "next/link";

import { benchmarkData as benchmarks, leadOverHosted, ownModel, rankedModels } from "~/lib/benchmarks/data";

import { getGitHubDownloadCount } from "./github-downloads";
import { getRecentReleases } from "./github-releases";
import { getGitHubRepoStats } from "./github-repo";
import { REGISTRY_AGENTS } from "./home/agents";
import { RegistryList } from "./home/RegistryList";
import { BRAND_MARKS } from "./home/brandMarks";
import { AppCrop } from "./home/AppShot";
import { AppWindow } from "./home/AppWindow";
import { DownloadCta } from "./home/DownloadCta";
import { FigureApproval, FigureEvidence, FigureLocal } from "./home/Figures";
import { StackDiagram } from "./home/StackDiagram";
import styles from "./home/Landing.module.css";
import { ArrowIcon, LockIcon } from "./home/icons";
import { ProductTour, type TourItem } from "./home/ProductTour";
import { Stage } from "./home/Stage";
import { MarketingShell } from "./MarketingShell";
import { getLatestReleaseDownloads } from "./release-downloads";
import {
  AGENT_BUILD_BOOKING_URL,
  DOCS_URL,
  GITHUB_URL,
  HOME_DESCRIPTION,
  HOME_TITLE,
  SUPPORT_EMAIL,
  JsonLd,
  breadcrumbSchema,
  organizationSchema,
  pageMetadata,
  softwareApplicationSchema,
  webPageSchema,
  websiteSchema,
} from "./seo";
import { buttonPrimary, buttonSecondary } from "./ui";

export const metadata: Metadata = pageMetadata({
  title: HOME_TITLE,
  description: HOME_DESCRIPTION,
  path: "/",
  absoluteTitle: true,
});

const benchmarkTiles = rankedModels();
const benchmarkLead = leadOverHosted();

const wrap = "mx-auto w-full max-w-7xl px-[24px] sm:px-10";
const heading = "font-display text-balance text-[clamp(min(2.25rem,12.5vw),4vw,3.5rem)] leading-[1.05]";
const spacing = "py-16 sm:py-24 lg:py-28";
const textLink = "inline-flex items-center gap-2 text-sm font-medium hover:underline underline-offset-4";

// List generally available connections here. The docs cover the full connector catalog.
const STACK = [
  {
    status: "Available today",
    services: "Microsoft 365 (Intune, Entra and Defender) and Splashtop",
  },
  { status: "Run report delivery", services: "Teams, Slack, Discord, Outlook, WhatsApp Web, Signal" },
  {
    status: "Planned, not available yet",
    services: "ServiceNow, Jira, Google Workspace, Salesforce, generic webhook",
  },
] as const;

const WORKS_WITH: readonly { name: string; color: string }[] = [
  { name: "Ollama", color: "var(--color-brand-ink)" },
  { name: "LM Studio", color: "var(--color-brand-ink)" },
  { name: "Mistral", color: "#FA520F" },
  { name: "Claude Code", color: "#D97757" },
  { name: "GitHub Copilot", color: "#8534F3" },
  { name: "OpenAI Codex", color: "#10A37F" },
  { name: "Apple Foundation", color: "#8E8E93" },
  { name: "Muse by Meta", color: "#0866FF" },
  { name: "Google Gemini", color: "#8E75B2" },
  { name: "Microsoft AI", color: "#0078D4" },
  { name: "Azure OpenAI", color: "#0089D6" },
  { name: "Other local models", color: "var(--color-brand-ink)" },
];

const FIGURES = [
  {
    fig: "FIG 0.1",
    title: "Run locally by default",
    text: "OpenAdminOS runs the agent on your computer. A local model processes your prompt and tenant data there.",
    Figure: FigureLocal,
  },
  {
    fig: "FIG 0.2",
    title: "Check the evidence",
    text: "See which tenant the agent checked, when the data was collected, and which Microsoft Graph sources support the answer.",
    Figure: FigureEvidence,
  },
  {
    fig: "FIG 0.3",
    title: "Review the changes",
    text: "A write agent shows the proposed changes and waits for approval. You can inspect each change or cancel the run.",
    Figure: FigureApproval,
  },
] as const;

const TOUR: readonly TourItem[] = [
  {
    id: "chat",
    title: "Find inactive devices",
    text: "Ask which Intune devices missed a check-in. See when each device last synced and when OpenAdminOS refreshed the data.",
    screen: "chat-transcript",
    alt: "Intune reports two devices outside the seven-day sync window. MAC-02 last synced nine days ago and WIN-01 last synced thirteen days ago.",
    tone: "sage",
  },
  {
    id: "connections",
    title: "Check data access",
    text: "See which services agents can read and where your prompts and tenant data go.",
    screen: "connections",
    link: { href: "/trust-model", label: "Read the trust model" },
    alt: "Connections shows prompts and tenant data staying on this device with a local model. Public references are off.",
    tone: "sage",
  },
  {
    id: "team",
    title: "Assign a teammate",
    text: "Give a teammate a role and a set of checks to run. Review findings in your inbox and trace each one back to its source.",
    screen: "agent-team",
    link: { href: `${DOCS_URL}features/office`, label: "Set up Agent Team" },
    alt: "The Chief of Staff teammate is ready in the Agent Team office.",
    tone: "slate",
  },
];

const DATA_ROWS = [
  {
    label: "Prompts and tenant context",
    local: "Processed on this device. Public references you enable can receive filtered terms.",
    hosted: "Sent to the provider you selected",
  },
  {
    label: "Graph cache and run history",
    local: "Stored on this device",
    hosted: "Stored on this device",
  },
  {
    label: "Tenant tokens",
    local: "Encrypted in the OS keychain",
    hosted: "Encrypted in the OS keychain",
  },
  {
    label: "Tenant changes",
    local: "Only after diff review",
    hosted: "Only after diff review",
  },
  {
    label: "Desktop telemetry to OpenAdminOS",
    local: "Public agent install counts. Turn off in Settings.",
    hosted: "Public agent install counts. Turn off in Settings.",
  },
] as const;

const GUARANTEES = [
  [
    "No tenant telemetry",
    "The app sends no tenant data, prompts, run results, or crash reports to us as telemetry.",
  ],
  ["Connected services only", "Agents can only access services connected to the active organization."],
  [
    "No write without review",
    "Every write plan waits for your approval. You cannot waive review for a trusted agent.",
  ],
  ["Open source, MIT", "Read the code that touches your tenant before you connect it."],
] as const;

// What happens on the free agent build call. Keep in sync with /book and the
// Cal.com event description.
const BUILD_CALL_STEPS = [
  {
    title: "You describe the task.",
    text: "When you book, tell us what you do by hand today: a weekly report, a cleanup, an access review.",
  },
  {
    title: "We build it with you.",
    text: "You share your screen and run each step. We never sign in to your tenant or record the call.",
  },
  {
    title: "You keep it.",
    text: "The agent is saved on your machine and runs on your schedule. Its changes still wait for your approval.",
  },
] as const;

const COMMON_QUESTIONS = [
  {
    question: "What is OpenAdminOS?",
    answer:
      "OpenAdminOS is an open-source desktop app for IT administrators. Its agents run recurring checks, investigate issues, and propose changes in Microsoft 365, including Intune and Entra. The app signs in with Microsoft and uses Microsoft Graph to access your tenant. It runs models locally by default. Hosted models are optional.",
  },
  {
    question: "Does OpenAdminOS send company data to the cloud?",
    answer:
      "A local model processes your data on your computer. A hosted model receives prompts and the tenant context included in them. Public references and report delivery you configure have their own destinations. The app also makes limited requests for updates, the agent catalog, documentation, and install counts.",
  },
  {
    question: "What can agents connect to?",
    answer:
      "Agents use Microsoft Graph to check Intune and Entra devices, users, groups, sign-ins, Conditional Access, compliance posture, app assignments, audit logs, and related signals. Chat also connects to Splashtop. Run reports can be delivered to Teams, Slack, Discord, Outlook, WhatsApp Web, and Signal. ServiceNow, Jira, Google Workspace, Salesforce, and a generic webhook are planned and not available yet.",
  },
  {
    question: "What Microsoft Graph permissions do agents need?",
    answer:
      "Each agent declares its required Graph scopes in its manifest. OpenAdminOS shows those scopes before install and before consent, so admins can see what an agent can read or propose changing before it runs. Enterprises can point the app at a private registry; the same scope declaration and write-confirmation rules still apply.",
  },
  {
    question: "What happens before a write agent changes my tenant?",
    answer:
      "Write agents always pause at a diff confirmation screen. Destructive operations require typed confirmation. There is no trust-this-agent bypass and no skip toggle for write operations.",
  },
  {
    question: "Can you build an agent for us?",
    answer:
      "Yes. Book a free 60-minute call and bring one task you do by hand today. We build the agent with you on the call, in your own copy of the app, and you keep it. We never sign in to your tenant.",
  },
  {
    question: "Is OpenAdminOS a Microsoft product?",
    answer:
      "No. OpenAdminOS is an independent open-source product from Ugurlabs, a member of the Microsoft AI Cloud Partner Program. It is not made, endorsed, or sponsored by Microsoft. Microsoft 365, Intune, Entra, and Microsoft Graph are Microsoft trademarks and are referenced only to describe compatibility and administration targets.",
  },
];

const TESTIMONIAL = {
  name: "Merill Fernando",
  role: "Founder at Jozra",
  href: "https://www.linkedin.com/in/merill/",
  image: "/testimonials/merill-fernando.jpg",
  quote:
    "I'm a huge fan of OpenAdminOS. It's the first tool that let me use local AI with 100% privacy to manage my tenants.",
} as const;

// Programs OpenAdminOS is a member of. A membership is not an endorsement, so
// the row says "Member of" and nothing more. Each logo is its owner's artwork,
// shown without redrawing, recoloring, or resampling:
// - KI Bundesverband supplied KIBV_Logo_Black.png and KIBV_Logo_White.png. Both
//   are copied byte for byte and swapped with the site theme. The files carry
//   their own clear space (the artwork starts 83 px into the 2000 px canvas).
// - NVIDIA gives the Inception Program badge to members only and publishes no
//   download. This file is the badge as NVIDIA placed it in its member social
//   template (nv-inception-social-fb-instagram-template.pptx,
//   ppt/media/image4.png, 2048 px), cut out at its border.
//   Replace it when the badge file from the Inception portal is available.
const MEMBERSHIPS: readonly {
  name: string;
  href: string;
  /** One file for both themes, or a pair swapped with the site theme. */
  src: string | { light: string; dark: string };
  width: number;
  height: number;
  /** Display height. A boxed badge needs more of it than a bare wordmark. */
  size: string;
  /** Optical alignment for a file that carries its own clear space. */
  className?: string;
}[] = [
  {
    name: "NVIDIA Inception Program",
    href: "https://www.nvidia.com/",
    src: "/members/nvidia-inception-program-badge.png",
    width: 722,
    height: 266,
    size: "h-14",
  },
  {
    name: "KI Bundesverband",
    href: "https://ki-verband.de/",
    src: {
      light: "/members/ki-bundesverband-black.png",
      dark: "/members/ki-bundesverband-white.png",
    },
    width: 2000,
    height: 384,
    size: "h-12",
    className: "-ml-2.5",
  },
];

const dateFormat = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

function formatStat(value: number) {
  return new Intl.NumberFormat("en-US").format(value);
}

export default async function HomePage() {
  const [latestRelease, githubRepoStats, downloadCount, releases] = await Promise.all([
    getLatestReleaseDownloads(),
    getGitHubRepoStats(),
    getGitHubDownloadCount(),
    getRecentReleases(4),
  ]);
  // Live numbers only. A source that is unavailable is left out, never faked.
  const stats = [
    ...(githubRepoStats ? [{ value: formatStat(githubRepoStats.stars), label: "GitHub stars" }] : []),
    ...(downloadCount !== null ? [{ value: formatStat(downloadCount), label: "Downloads" }] : []),
    { value: formatStat(REGISTRY_AGENTS.length), label: "Registry agents" },
    { value: "MIT", label: "License" },
  ];
  const downloadUrls = {
    macos: latestRelease.macosDmgUrl,
    windows: latestRelease.windowsExeUrl,
    linux: latestRelease.linuxAppImageUrl,
  };
  const structuredData = {
    "@context": "https://schema.org",
    "@graph": [
      organizationSchema(),
      websiteSchema(),
      softwareApplicationSchema({
        version: latestRelease.version,
        downloadUrl: latestRelease.releaseNotesUrl,
        operatingSystem: "Windows, macOS, Linux",
      }),
      webPageSchema({
        path: "/",
        name: HOME_TITLE,
        description: HOME_DESCRIPTION,
      }),
      breadcrumbSchema([{ name: "Home", path: "/" }]),
    ],
  };

  return (
    <MarketingShell landing>
      <JsonLd data={structuredData} />
      <section className={styles.hero}>
        <div className={`${wrap} ${styles.intro}`}>
          <div className="relative z-10 py-2 lg:py-12">
            {latestRelease.version ? (
              <a
                href={latestRelease.releaseNotesUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 text-sm font-medium text-brand-muted hover:text-brand-ink hover:underline"
              >
                {latestRelease.version} release notes <ArrowIcon diagonal />
              </a>
            ) : null}
            <h1 className={`font-display ${styles.title}`}>
              Sovereign local AI
              <br /> and agents for IT.
            </h1>
            <p className="max-w-[29rem] text-pretty text-lg leading-[1.6] tracking-[-0.01em] text-brand-muted max-sm:text-base">
              Find inactive Intune devices and investigate failed Entra sign-ins with open-source agents for
              Microsoft 365. Models run locally by default. You approve every change to your tenant.
            </p>
            <DownloadCta urls={downloadUrls} className="mt-8 max-[1024px]:[&>div]:justify-center">
              <a
                href={DOCS_URL}
                target="_blank"
                rel="noreferrer"
                className={`${buttonSecondary} h-12 px-5 text-[15px] max-[365px]:px-3`}
              >
                Read the docs <ArrowIcon diagonal />
              </a>
            </DownloadCta>
          </div>
          <div className={styles.diagram}>
            <StackDiagram />
          </div>
        </div>
      </section>

      <section className={wrap} aria-labelledby="providers">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <h2 id="providers" className="text-sm font-medium text-brand-muted">
            Works with the models you already use
          </h2>
          <Link className={textLink} href="/llm-providers">
            All providers <ArrowIcon />
          </Link>
        </div>
        <ul className={styles.models}>
          {WORKS_WITH.map(({ name, color }) => {
            const mark = BRAND_MARKS[name];
            return (
              <li key={name}>
                <span
                  style={{ ["--brand" as string]: color }}
                  className="brand-cell flex h-full min-h-20 items-center justify-center gap-2.5 px-2 py-4 text-center text-base font-medium tracking-[-0.025em] max-sm:text-sm"
                >
                  {mark ? (
                    <svg
                      aria-hidden
                      viewBox={mark.viewBox}
                      className={`size-6 shrink-0 fill-current ${mark.className ?? ""}`}
                    >
                      <path d={mark.d} />
                    </svg>
                  ) : null}
                  {name}
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      <section id="tour" className={`${wrap} ${spacing} scroll-mt-14`}>
        <h2 className={heading} data-reveal>
          Inside OpenAdminOS
        </h2>
        <div className="mt-12">
          <ProductTour items={TOUR} />
        </div>
        <h3 className="font-display mt-14 border-t border-brand-line pt-8 text-[min(1.65rem,11vw)] leading-tight text-balance">
          What OpenAdminOS connects to
        </h3>
        <dl className="mt-6 grid gap-8 md:grid-cols-3">
          {STACK.map(({ status, services }) => (
            <div key={status}>
              <dt className="font-medium">{status}</dt>
              <dd className="mt-2 text-pretty leading-7 text-brand-muted">{services}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="border-t border-brand-line bg-brand-surface">
        <div className={`${wrap} ${spacing}`}>
          <h2 data-reveal className={`${heading} text-center`}>
            How an agent works
          </h2>
          <div className="mt-12 grid gap-10 md:grid-cols-3 md:gap-6">
            {FIGURES.map(({ fig, title, text, Figure }) => (
              <article key={fig} data-reveal>
                <div className="brand-dots relative rounded-[14px] border border-brand-line bg-brand-bg p-6">
                  <span className="absolute left-5 top-4 font-mono text-xs text-brand-faint">{fig}</span>
                  <Figure />
                </div>
                <h3 className="font-display mt-7 text-[1.65rem] leading-tight">{title}</h3>
                <p className="mt-2 text-pretty leading-7 text-brand-muted">{text}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section id="enterprise" className={`${wrap} ${spacing} scroll-mt-16`}>
        <div className="flex flex-wrap items-center justify-between gap-5">
          <h2 className={heading}>For IT leaders and procurement</h2>
          <a href={`mailto:${SUPPORT_EMAIL}`} className={textLink}>
            {SUPPORT_EMAIL} <ArrowIcon diagonal />
          </a>
        </div>
        <div className="mt-10 grid gap-8 lg:grid-cols-3 lg:gap-12">
          <article className={styles.evaluation}>
            <h3 className="font-display">Access and approvals</h3>
            <p>
              Microsoft Graph limits access to the signed-in admin’s roles and the permissions your
              organization grants. Agents show proposed changes and wait for approval.
            </p>
            <a href={`${DOCS_URL}trust-model/authentication`} target="_blank" rel="noreferrer" className={textLink}>
              Authentication and permissions <ArrowIcon diagonal />
            </a>
            <a href="#security" className={textLink}>Compare data handling <ArrowIcon /></a>
          </article>
          <article className={styles.evaluation}>
            <h3 className="font-display">Managed deployment</h3>
            <p>
              Deploy a device policy through Intune or Jamf Pro. Choose allowed model providers,
              lock settings and use your own Entra app registration.
            </p>
            <a href={`${DOCS_URL}basics/managed-configuration`} target="_blank" rel="noreferrer" className={textLink}>
              Managed configuration <ArrowIcon diagonal />
            </a>
            <Link href="/download" className={textLink}>Installers and checksums <ArrowIcon /></Link>
          </article>
          <article className={styles.evaluation}>
            <h3 className="font-display">Licensing and costs</h3>
            <p>
              The desktop app is free under the MIT license. Microsoft services and any model providers
              you choose have separate terms and pricing.
            </p>
            <Link href="/terms" className={textLink}>License and terms <ArrowIcon /></Link>
            <Link href="/legal-notice" className={textLink}>Supplier information <ArrowIcon /></Link>
          </article>
        </div>
      </section>

      <section id="security" className="band-ink scroll-mt-16">
        <div className={`${wrap} ${spacing}`}>
          <div className="grid gap-6 lg:grid-cols-2 lg:items-end lg:gap-16">
            <h2 className={heading} data-reveal>
              Where does your data go?
            </h2>
            <p data-reveal className="text-pretty leading-7 text-brand-muted">
              OpenAdminOS looks for a local model first. If you choose a hosted model, the app names the
              provider before you send tenant data.
            </p>
          </div>
          <dl data-reveal className="mt-12 divide-y divide-brand-line border-y border-brand-line md:hidden">
            {DATA_ROWS.map((row) => (
              <div key={row.label} className="py-4">
                <dt className="text-sm text-brand-faint">{row.label}</dt>
                <dd className="mt-2 grid gap-4 text-[15px] min-[20rem]:grid-cols-2">
                  <span>
                    <span className="block text-xs text-brand-ok">Local model</span>
                    {row.local}
                  </span>
                  <span>
                    <span className="block text-xs text-brand-warn">Hosted model</span>
                    {row.hosted}
                  </span>
                </dd>
              </div>
            ))}
          </dl>
          <div data-reveal className="mt-14 hidden md:block">
            <table className="w-full table-fixed border-collapse text-left text-[15px] leading-6 [&_td]:px-5 [&_th]:px-5 [&_tr>*:nth-child(2)]:bg-brand-ok-surface">
              <thead>
                <tr className="border-b border-brand-line-strong">
                  <th scope="col" className="py-4 pr-6 font-normal text-brand-faint">
                    Data
                  </th>
                  <th scope="col" className="py-4 pr-6 font-medium">
                    <span className="inline-flex items-center gap-1.5 text-brand-ok">
                      <LockIcon />
                      Local model
                    </span>
                  </th>
                  <th scope="col" className="py-4 font-medium">
                    <span className="inline-flex items-center gap-1.5 text-brand-warn">
                      <span className="h-1.5 w-1.5 rounded-full bg-current" />
                      Hosted model
                    </span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {DATA_ROWS.map((row) => (
                  <tr key={row.label} className="border-b border-brand-line">
                    <th scope="row" className="py-4 pr-6 font-normal text-brand-muted">
                      {row.label}
                    </th>
                    <td className="py-4 pr-6">{row.local}</td>
                    <td className="py-4">{row.hosted}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-12 grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
            {GUARANTEES.map(([title, text]) => (
              <div key={title} data-reveal>
                <h3 className="font-medium">{title}</h3>
                <p className="mt-2 text-pretty text-[15px] leading-6 text-brand-muted">{text}</p>
              </div>
            ))}
          </div>
          <div className="mt-10 flex flex-wrap gap-8">
            <Link href="/trust-model" className={textLink}>
              Read the trust model <ArrowIcon />
            </Link>
            <Link href="/privacy" className={textLink}>
              Privacy policy <ArrowIcon />
            </Link>
          </div>
        </div>
      </section>

      <section className={`${wrap} ${spacing} grid items-center gap-10 lg:grid-cols-[1fr_1.2fr] lg:gap-20`}>
        <div data-reveal>
          <h2 className={heading}>You approve every change.</h2>
          <p className="mt-6 max-w-lg text-pretty leading-7 text-brand-muted">
            The Offboarding agent found two devices to retire. Review the affected devices and the proposed
            changes, then type the exact phrase to enable Apply.
          </p>
          <p className="mt-8 inline-flex items-center gap-2 rounded-lg border border-brand-danger-line bg-brand-danger-surface px-4 py-3 font-mono text-lg text-brand-danger">
            <LockIcon className="size-5" /> OFFBOARD 2 DEVICES
          </p>
          <p className="mt-4 text-sm text-brand-muted">
            Destructive actions always require typed confirmation.
          </p>
        </div>
        <Stage tone="clay" className="grid gap-5 overflow-hidden rounded-[18px] p-5 sm:p-10">
          <AppWindow
            screen="write-confirmation"
            alt="Offboarding review warning that two device retirements can interrupt access"
            crop={{ x: 660, y: 120, width: 1750, aspect: "1750 / 458" }}
          />
          <AppCrop
            screen="write-confirmation"
            alt="Confirmation instructions and a checkbox to acknowledge the flagged actions"
            x={660}
            y={1200}
            width={1120}
            aspect="1120 / 208"
            className="rounded-[12px] shadow-(--shadow-frame)"
          />
        </Stage>
      </section>

      <section className={`${wrap} border-t border-brand-line ${spacing}`}>
        <div className="mb-12 grid gap-6 lg:grid-cols-2 lg:gap-16" data-reveal>
          <h2 className={heading}>Explore the agent registry</h2>
          <div>
            <p className="text-pretty leading-7 text-brand-muted">
              Search by task, service or Microsoft Graph permission. Open an agent to check its access
              before you install it. You can also use a private registry or write your own agent in YAML.
            </p>
            <div className="mt-5 flex flex-wrap gap-x-8 gap-y-4">
              <Link href="/registry" className={textLink}>
                How the registry works <ArrowIcon />
              </Link>
              <a
                href={`${DOCS_URL}agents/build-your-own-agent`}
                target="_blank"
                rel="noreferrer"
                className={textLink}
              >
                Write an agent <ArrowIcon diagonal />
              </a>
            </div>
          </div>
        </div>
        <RegistryList agents={REGISTRY_AGENTS} />
      </section>

      <section id="build-call" className={`${wrap} scroll-mt-24`}>
        <div className="band-ink relative isolate overflow-hidden rounded-[18px] p-[28px] sm:p-14 lg:p-16">
          <div
            aria-hidden
            className="brand-dots absolute inset-0 -z-10 opacity-60 [mask-image:linear-gradient(90deg,black,transparent_65%)]"
          />
          <div className="grid gap-10 lg:grid-cols-[1.15fr_1fr] lg:gap-20">
            <div>
              <p className="mb-6 text-sm text-brand-muted">Free agent build call · Microsoft Teams</p>
              <h2 className={heading}>Build an agent with us.</h2>
              <p className="mt-5 max-w-md text-pretty leading-7 text-brand-muted">
                Bring a task you do by hand. We’ll build and test an agent together in your copy of
                OpenAdminOS.
              </p>
              <div className="mt-8 flex flex-wrap gap-4 sm:gap-6">
                <a
                  href={AGENT_BUILD_BOOKING_URL}
                  target="_blank"
                  rel="noreferrer"
                  className={`${buttonPrimary} h-12 px-5 text-[15px] max-[365px]:px-3`}
                >
                  Book a build call <ArrowIcon diagonal />
                </a>
                <Link href="/book#build" className={textLink}>
                  About the call <ArrowIcon />
                </Link>
              </div>
            </div>
            <ol className="divide-y divide-brand-line">
              {BUILD_CALL_STEPS.map((step, index) => (
                <li key={step.title} className="flex gap-5 py-5 first:pt-0 last:pb-0">
                  <span className="font-mono text-xs leading-6 text-brand-faint">0{index + 1}</span>
                  <div>
                    <h3 className="font-medium">{step.title}</h3>
                    <p className="mt-1 text-[15px] leading-6 text-brand-muted">{step.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>

      <section className={`${wrap} ${spacing} grid items-center gap-12 lg:grid-cols-2 lg:gap-20`}>
        <div data-reveal>
          <h2 className={heading}>Local vs. hosted models</h2>
          <p className="mt-6 max-w-xl text-pretty leading-7 text-brand-muted">
            We scored each model on the same {benchmarks.taskCount} Microsoft 365 administration tasks.{" "}
            {ownModel.name} runs locally and takes {ownModel.sizeOnDisk} on disk.
            {benchmarkLead > 0
              ? ` It passed ${benchmarkLead} more tasks than the best hosted model in this test.`
              : null}
          </p>
          <Link href="/benchmarks" className={`${textLink} mt-6`}>
            Read the benchmark <ArrowIcon />
          </Link>
        </div>
        <div className="space-y-7" data-reveal>
          {benchmarkTiles.map((model, index) => (
            <div key={model.id}>
              <div className="flex items-baseline justify-between gap-4 max-[20rem]:flex-wrap">
                <p className="font-medium">
                  {model.name}
                  <span className="ml-2 text-sm font-normal text-brand-muted">
                    {model.kind === "own" ? "local" : "hosted"}
                  </span>
                </p>
                <p className="font-display text-[2rem] leading-none tabular-nums">
                  {model.score}
                  <span className="text-base text-brand-faint">/{benchmarks.taskCount}</span>
                </p>
              </div>
              <div className="mt-3 h-2 overflow-hidden rounded-sm bg-brand-line-soft">
                <div
                  className="h-full"
                  style={{
                    width: `${(model.score / benchmarks.taskCount) * 100}%`,
                    backgroundColor: `var(--color-chart-${index + 1})`,
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="border-y border-brand-line bg-brand-surface">
        <div className={`${wrap} ${spacing}`}>
          <div className="flex flex-wrap items-center justify-between gap-6">
            <h2 className={heading}>Open source, from day one.</h2>
            <a href={GITHUB_URL} target="_blank" rel="noreferrer" className={textLink}>
              View on GitHub <ArrowIcon diagonal />
            </a>
          </div>
          <dl data-reveal className="mt-12 grid gap-y-8 min-[20rem]:grid-cols-2 md:flex">
            {stats.map((item) => (
              <div key={item.label} className="flex-1 border-l border-brand-line-strong px-5 sm:px-8">
                <dt className="text-sm text-brand-muted">{item.label}</dt>
                <dd className="font-display mt-5 text-[clamp(2rem,4vw,4rem)] leading-none tracking-tight tabular-nums">
                  {item.value}
                </dd>
              </div>
            ))}
          </dl>

          {releases.length > 0 ? (
            <div className="mt-16">
              <div className="flex flex-wrap items-center justify-between">
                <h3 className="font-medium">Changelog</h3>
                <a href={`${GITHUB_URL}/releases`} target="_blank" rel="noreferrer" className={textLink}>
                  All releases <ArrowIcon diagonal />
                </a>
              </div>
              <ul className="mt-5 divide-y divide-brand-line border-y border-brand-line">
                {releases.map((release) => (
                  <li key={release.version}>
                    <a
                      href={release.url}
                      target="_blank"
                      rel="noreferrer"
                      className="grid grid-cols-[1fr_auto_auto] items-center gap-x-5 gap-y-2 py-5 text-[15px] text-brand-muted transition-colors hover:bg-brand-hover md:grid-cols-[8rem_6rem_1fr_auto]"
                    >
                      <time dateTime={release.publishedAt}>
                        {dateFormat.format(new Date(release.publishedAt))}
                      </time>
                      <span className="font-mono text-sm text-brand-ink">{release.version}</span>
                      <span className="max-md:col-span-3 max-md:row-start-2">{release.summary}</span>
                      <ArrowIcon diagonal />
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </section>

      <section className={`${wrap} ${spacing}`}>
        <figure data-reveal className="mx-auto max-w-4xl text-center">
          <blockquote className="font-display text-balance text-[clamp(1.7rem,3vw,2.7rem)] leading-[1.18]">
            &ldquo;{TESTIMONIAL.quote}&rdquo;
          </blockquote>
          <figcaption className="mt-8 inline-flex items-center gap-3 text-left">
            <img
              src={TESTIMONIAL.image}
              alt=""
              width="44"
              height="44"
              loading="lazy"
              className="size-11 rounded-full object-cover"
            />
            <div className="text-sm">
              <a
                href={TESTIMONIAL.href}
                target="_blank"
                rel="noreferrer"
                className="font-medium hover:underline"
              >
                {TESTIMONIAL.name}
              </a>
              <p className="text-brand-muted">{TESTIMONIAL.role}</p>
            </div>
          </figcaption>
        </figure>

        <div className="mx-auto mt-14 flex max-w-3xl flex-col items-center justify-center gap-8 border-t border-brand-line pt-10 sm:flex-row">
          <h3 className="text-sm text-brand-faint">Member of</h3>
          <ul className="flex flex-wrap items-center justify-center gap-x-10 gap-y-6">
            {MEMBERSHIPS.map((member) => (
              <li key={member.name} className={member.className}>
                <Link
                  href={member.href}
                  target="_blank"
                  rel="noreferrer"
                  className="block rounded-md transition-opacity hover:opacity-75"
                >
                  {(typeof member.src === "string"
                    ? [{ src: member.src, theme: "" }]
                    : [
                        { src: member.src.light, theme: "theme-img-light" },
                        { src: member.src.dark, theme: "theme-img-dark" },
                      ]
                  ).map(({ src, theme }) => (
                    <img
                      key={src}
                      src={src}
                      alt={member.name}
                      width={member.width}
                      height={member.height}
                      loading="lazy"
                      decoding="async"
                      className={`${member.size} w-auto object-contain object-left ${theme}`}
                    />
                  ))}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className={`${wrap} ${spacing} border-t border-brand-line`}>
        <h2 className={heading} data-reveal>
          Frequently asked questions
        </h2>
        <div className="mt-12 border-t border-brand-line">
          {COMMON_QUESTIONS.map((item, index) => (
            <details key={item.question} open={index === 0} className="group border-b border-brand-line">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-6 hover:text-brand-ok [&::-webkit-details-marker]:hidden">
                <span className="text-lg font-medium tracking-tight sm:text-xl">{item.question}</span>
                <svg
                  aria-hidden
                  className="size-5 shrink-0"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  viewBox="0 0 20 20"
                >
                  <path d="M2 10h16" />
                  <path d="M10 2v16" className="group-open:hidden" />
                </svg>
              </summary>
              <p className="max-w-3xl text-pretty pb-7 leading-7 text-brand-muted">{item.answer}</p>
            </details>
          ))}
        </div>
      </section>

      <section className={`band-ink relative isolate px-6 text-center ${spacing}`}>
        <div
          aria-hidden
          className="brand-dots absolute inset-0 -z-10 [mask-image:radial-gradient(ellipse,transparent_24%,black)]"
        />
        <h2 className={heading}>Run your first local agent.</h2>
        <p className="mx-auto mt-5 max-w-lg text-pretty leading-7 text-brand-muted">
          Install OpenAdminOS, choose a model, and connect your tenant. Start with a read-only check.
        </p>
        <DownloadCta urls={downloadUrls} className="mt-8" centered />
        <Link href="/book#build" className={`${textLink} mt-8`}>
          Build an agent with us for free <ArrowIcon />
        </Link>
      </section>
    </MarketingShell>
  );
}
