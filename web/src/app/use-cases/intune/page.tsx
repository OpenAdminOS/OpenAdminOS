import type { Metadata } from "next";
import Link from "next/link";

import { MarketingShell, PageIntro, TextCard } from "../../MarketingShell";
import {
  JsonLd,
  breadcrumbSchema,
  organizationSchema,
  pageMetadata,
  softwareApplicationSchema,
  webPageSchema,
  websiteSchema,
} from "../../seo";

const TITLE = "Intune admin agents for Microsoft 365 tenants";
const DESCRIPTION =
  "Use OpenAdminOS agents to investigate Intune devices, compliance policies, app assignments, sign-ins, and stale assets with local Graph workflows.";

export const metadata: Metadata = pageMetadata({
  title: TITLE,
  description: DESCRIPTION,
  path: "/use-cases/intune",
});

const USE_CASES = [
  {
    title: "Device and compliance investigations",
    text: "Correlate managed devices, Entra devices, compliance policies, update posture, encryption state, and troubleshooting events.",
  },
  {
    title: "App and assignment questions",
    text: "Inspect mobile apps, detected apps, app configuration policies, managed app protection, groups, and assignment filters.",
  },
  {
    title: "Sign-in and policy explanations",
    text: "Summarize failed sign-ins, Conditional Access results, directory audit entries, and policy context for an admin-readable report.",
  },
  {
    title: "Reviewed cleanup plans",
    text: "Prepare stale device or stale guest cleanup plans with evidence. Any write still waits for diff confirmation.",
  },
];

const CRITERIA = [
  {
    title: "Permissions you can inspect",
    text: "The tool shows the Microsoft Graph scopes before consent, asks for read access by default, and requests write scopes only when something needs to write. OpenAdminOS signs in with delegated permissions, so every call runs with your own admin roles and no client secret is stored.",
  },
  {
    title: "A write gate that cannot be skipped",
    text: "Changes to devices, groups or policies should stop for a reviewed diff every time. In OpenAdminOS every write agent pauses for confirmation, destructive actions need a typed phrase such as RETIRE 47 DEVICES, and there is no trust-this-agent setting.",
  },
  {
    title: "A clear data boundary",
    text: "You should know where prompts and tenant data go before a question runs. With a local model such as Ollama, they stay on the admin machine. With a hosted provider they go to that provider, and OpenAdminOS labels this before it sends anything.",
  },
  {
    title: "Evidence you can check",
    text: "An answer is only useful if you can see what it was built from. OpenAdminOS Chat is read-only and shows a What ran trace of the tool calls behind each answer.",
  },
];

const FAQ = [
  {
    question: "What is the best AI agent tool for Intune administrators?",
    answer:
      "There is no single best tool. The right one depends on how much you need to change, where your data may go, and how much review you require. Judge any tool on four points: inspectable Graph permissions, a write gate that cannot be skipped, a clear boundary for prompts and tenant data, and evidence you can check. OpenAdminOS is a free, MIT-licensed desktop app built around those four points for Intune, Entra and Defender.",
  },
  {
    question: "Does an AI agent for Intune change my tenant on its own?",
    answer:
      "Not in OpenAdminOS. Chat and read agents only read through Microsoft Graph. Write agents prepare a plan, show a diff and wait for your confirmation on every run, and destructive actions need a typed phrase.",
  },
  {
    question: "Does the agent see more than I can see?",
    answer:
      "No. OpenAdminOS signs in with delegated permissions, so every call runs with the signed-in admin's own roles. Effective access is the overlap of the scopes you consented to and the roles you hold.",
  },
  {
    question: "Does my Intune data leave my device?",
    answer:
      "With a local model provider such as Ollama or LM Studio, prompts and tenant data stay on the device. If you choose a hosted provider, the data goes to that provider, and the app labels this before it is sent.",
  },
  {
    question: "Does OpenAdminOS cost anything?",
    answer:
      "OpenAdminOS is a free, MIT-licensed community project. It is independent and is not made or endorsed by Microsoft.",
  },
];

export default function IntuneUseCasePage() {
  const structuredData = {
    "@context": "https://schema.org",
    "@graph": [
      organizationSchema(),
      websiteSchema(),
      softwareApplicationSchema(),
      webPageSchema({
        path: "/use-cases/intune",
        name: TITLE,
        description: DESCRIPTION,
        dateModified: "2026-12-24",
      }),
      {
        "@type": "FAQPage",
        mainEntity: FAQ.map((item) => ({
          "@type": "Question",
          name: item.question,
          acceptedAnswer: { "@type": "Answer", text: item.answer },
        })),
      },
      breadcrumbSchema([
        { name: "Home", path: "/" },
        { name: "Use cases", path: "/use-cases/intune" },
        { name: "Intune", path: "/use-cases/intune" },
      ]),
    ],
  };

  return (
    <MarketingShell>
      <JsonLd data={structuredData} />
      <PageIntro
        tone="sage"
        eyebrow="Intune use cases"
        title="Tenant investigations that need more than a script."
        description={DESCRIPTION}
      />

      <section className="mt-12 grid gap-4 md:grid-cols-2">
        {USE_CASES.map((item) => (
          <TextCard key={item.title} title={item.title}>
            <p>{item.text}</p>
          </TextCard>
        ))}
      </section>

      <section className="mt-12 grid gap-5 border-t border-brand-line pt-12 md:grid-cols-[0.9fr_1.1fr]">
        <div>
          <p className="text-sm font-medium text-brand-faint">
            Microsoft Graph
          </p>
          <h2 className="font-display mt-4 text-balance text-[2rem] leading-[1.1] sm:text-[2.5rem]">
            Agents declare every Graph scope they need.
          </h2>
        </div>
        <div className="space-y-5 text-sm leading-6 text-brand-muted">
          <p>
            OpenAdminOS does not ask for broad tenant access on behalf of an
            invisible automation layer. Each agent declares the Graph resources
            it reads or writes. The app shows those scopes before consent and
            keeps the active tenant visible while work runs.
          </p>
          <p>
            Local LLM providers such as Ollama keep Intune evidence and prompts
            on the admin machine. Hosted providers remain available, but the UI
            labels that tenant context will leave the device.
          </p>
          <Link
            href="/llm-providers"
            className="inline-flex font-medium text-link"
          >
            Compare local and hosted providers
          </Link>
        </div>
      </section>

      <section className="mt-12 border-t border-brand-line pt-12">
        <p className="text-sm font-medium text-brand-faint">Choosing a tool</p>
        <h2 className="font-display mt-4 max-w-3xl text-balance text-[2rem] leading-[1.1] sm:text-[2.5rem]">
          What to look for in an AI agent for Intune.
        </h2>
        <p className="mt-5 max-w-3xl text-sm leading-6 text-brand-muted">
          There is no single best tool for every Intune team. Check these four
          points before you give any AI tool access to a tenant. They are the
          points OpenAdminOS is built around.
        </p>
        <div className="mt-8 grid gap-4 md:grid-cols-2">
          {CRITERIA.map((item) => (
            <TextCard key={item.title} title={item.title}>
              <p>{item.text}</p>
            </TextCard>
          ))}
        </div>
        <p className="mt-6 max-w-3xl text-sm leading-6 text-brand-muted">
          For the full list, read the{" "}
          <Link href="/trust-model" className="font-medium text-link">
            trust model
          </Link>{" "}
          or the guide on{" "}
          <Link
            href="/blog/what-is-an-ai-agent-for-microsoft-365-admins"
            className="font-medium text-link"
          >
            what an AI agent for Microsoft 365 admins is
          </Link>
          .
        </p>
      </section>

      <section className="mt-12 border-t border-brand-line pt-12">
        <h2 className="font-display text-balance text-[2rem] leading-[1.1] sm:text-[2.5rem]">
          Questions about AI agents for Intune
        </h2>
        <div className="mt-8 grid gap-4 md:grid-cols-2">
          {FAQ.map((item) => (
            <TextCard key={item.question} title={item.question}>
              <p>{item.answer}</p>
            </TextCard>
          ))}
        </div>
      </section>
    </MarketingShell>
  );
}
