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

const TITLE = "AI agents for Intune device audits and offboarding";
const DESCRIPTION =
  "Use AI agents for Intune to find inactive devices, audit compliance and review proposed retirements. See the Graph permissions and approve each change.";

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
    text: "When you connect with the published OpenAdminOS app, you can review the Microsoft Graph read scopes for your selected services before continuing to Microsoft. A write agent requests any missing write scope when it starts. With your own app registration, an administrator manages its grants. OpenAdminOS uses delegated Graph permissions and requires no client secret.",
  },
  {
    title: "A write gate that cannot be skipped",
    text: "OpenAdminOS write agents show a diff and wait for confirmation before applying changes to devices, groups or policies. Destructive actions need a typed phrase such as OFFBOARD 47 DEVICES. There is no trust-this-agent setting.",
  },
  {
    title: "A clear data boundary",
    text: "With a model running on the admin machine, prompts and tenant data are processed there. With a hosted provider, OpenAdminOS identifies the destination before sending prompts and relevant tenant context for processing.",
  },
  {
    title: "Evidence you can check",
    text: "OpenAdminOS Tenant Chat is read-only. Its What ran trace shows the tools called and what they returned.",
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
      "OpenAdminOS Tenant Chat and read agents can inspect tenant data without changing it. Before applying proposed changes, a write agent shows a diff and waits for your confirmation. Destructive actions need a typed phrase.",
  },
  {
    question: "Does the agent see more than I can see?",
    answer:
      "OpenAdminOS makes Microsoft Graph calls on behalf of the signed-in account. Effective access is limited by both the app's consented scopes and the account's permissions, including applicable Intune scope tags.",
  },
  {
    question: "Does my Intune data leave my device?",
    answer:
      "Prompts and tenant data are processed on your device when the selected model runs there. A hosted provider receives prompts and relevant tenant context, and the app shows that destination before sending it. Public references you enable can receive words from your question, and connectors you configure can send run reports.",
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
        dateModified: "2026-12-28",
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
        title={TITLE}
        description="Use Find inactive devices to flag stale inventory and Intune Device Posture Auditor to check compliance and enrollment. The Offboarding agent shows proposed retirements and waits for typed confirmation."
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
            Each agent declares the Microsoft Graph permissions it needs.
            The run review shows the required scopes and keeps the selected
            tenant visible.
          </p>
          <p>
            When the selected model runs on the admin machine, Intune evidence
            and prompts are processed there. For hosted processing, the app
            shows where prompts and relevant tenant context go before sending
            them.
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
          <Link href="/compare" className="font-medium text-link">Compare IT admin tools</Link>{" "}
          or check{" "}
          <Link href="/compare/security-copilot-agents-intune" className="font-medium text-link">
            which Security Copilot agents are available in Intune
          </Link>.
        </p>
        <p className="mt-4 max-w-3xl text-sm leading-6 text-brand-muted">
          Read the{" "}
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
