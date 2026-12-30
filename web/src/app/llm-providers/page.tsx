import type { Metadata } from "next";
import Link from "next/link";

import { DataTable } from "../DataTable";
import { MarketingShell, PageIntro } from "../MarketingShell";
import {
  JsonLd,
  breadcrumbSchema,
  organizationSchema,
  pageMetadata,
  softwareApplicationSchema,
  webPageSchema,
  websiteSchema,
} from "../seo";

const TITLE = "Local and hosted LLM providers for IT admin work";
const DESCRIPTION =
  "Compare local and hosted LLM providers for IT admin work. See where each model processes tenant data and which credentials OpenAdminOS stores.";

export const metadata: Metadata = pageMetadata({
  title: TITLE,
  description: DESCRIPTION,
  path: "/llm-providers",
});

const cliSignIn = "No API key. Uses your existing CLI sign-in.";
const PROVIDERS = [
  ["Ollama", "On this device when you select an on-device model", "No API key"],
  ["LM Studio", "Local LM Studio server", "No API key"],
  ["Lemonade", "Local Lemonade server with a downloaded chat model", "No API key"],
  ["Apple Foundation Models", "On a compatible Mac", "No API key"],
  ["OpenAI through Codex CLI", "OpenAI", cliSignIn],
  ["Anthropic through Claude Code CLI", "Anthropic", cliSignIn],
  ["GitHub Copilot CLI", "Selected model service through GitHub Copilot", cliSignIn],
  ["Google Gemini CLI", "Google", cliSignIn],
  ["Azure OpenAI", "Your Azure OpenAI deployment", "One encrypted key stored locally"],
];

export default function LlmProvidersPage() {
  const structuredData = {
    "@context": "https://schema.org",
    "@graph": [
      organizationSchema(),
      websiteSchema(),
      softwareApplicationSchema(),
      webPageSchema({
        path: "/llm-providers",
        name: TITLE,
        description: DESCRIPTION,
        dateModified: "2026-12-30",
      }),
      breadcrumbSchema([
        { name: "Home", path: "/" },
        { name: "LLM providers", path: "/llm-providers" },
      ]),
    ],
  };

  return (
    <MarketingShell>
      <JsonLd data={structuredData} />
      <PageIntro
        tone="clay"
        eyebrow="Provider model"
        title={TITLE}
        description="OpenAdminOS is local-first, with Ollama, LM Studio, Lemonade and Apple Foundation Models for on-device use. Hosted options include OpenAI, Anthropic, GitHub Copilot, Google Gemini and Azure OpenAI."
      />

      <div className="mt-12">
        <DataTable
          wide
          headers={["Provider", "Where it runs", "Stored credential"]}
          rows={PROVIDERS}
        />
      </div>

      <section className="mt-12 grid gap-5 border-t border-brand-line pt-12 md:grid-cols-[0.9fr_1.1fr]">
        <div>
          <p className="text-sm font-medium text-brand-faint">
            Provider trust
          </p>
          <h2 className="font-display mt-4 text-balance text-[2rem] leading-[1.1] sm:text-[2.5rem]">
            The selected model changes the data boundary.
          </h2>
        </div>
        <div className="space-y-5 text-sm leading-6 text-brand-muted">
          <p>
            Choose a model that runs on this device to process prompts and tenant
            data here. Check the model as well as the provider. Ollama can also
            offer cloud models. OpenAdminOS excludes models that Lemonade routes
            to a cloud API.
          </p>
          <p>
            With a hosted provider, the app identifies the destination before
            sending prompts and relevant tenant context. With Copilot Fusion,
            GitHub can send a prompt to several model services.
          </p>
          <p>
            Sign-in and Graph calls still go to Microsoft. Public references you
            enable can receive words from a question, and delivery rules or
            connector steps you configure can send run reports.
          </p>
          <p>
            Ollama runs the model, and another program has to sign in and call
            Graph. See{" "}
            <Link
              href="/blog/use-local-llm-ollama-with-microsoft-graph"
              className="font-medium text-link"
            >
              how to use Ollama with Microsoft Graph
            </Link>
            .
          </p>
          <Link
            href="/trust-model"
            className="inline-flex font-medium text-link"
          >
            Read the full trust model
          </Link>
        </div>
      </section>
    </MarketingShell>
  );
}
