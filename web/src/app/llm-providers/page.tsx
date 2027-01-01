import type { Metadata } from "next";
import Link from "next/link";

import { DataTable } from "../DataTable";
import { MarketingShell, PageIntro, TextCard } from "../MarketingShell";
import {
  JsonLd,
  breadcrumbSchema,
  organizationSchema,
  pageMetadata,
  softwareApplicationSchema,
  webPageSchema,
  websiteSchema,
} from "../seo";
import { eyebrow, sectionTitle } from "../ui";

const PATH = "/llm-providers";
const TITLE = "Local LLM providers and hosted models for IT admins";
const DESCRIPTION =
  "Compare Ollama, LM Studio, Lemonade and six hosted LLM providers by where prompts go, the default local address and the credential stored.";
const CHECKED = "2027-01-01";

export const metadata: Metadata = pageMetadata({
  title: TITLE,
  description: DESCRIPTION,
  path: PATH,
});

const NO_API_KEY = "No API key";
const CLI_SIGN_IN = "No API key. Uses your existing CLI sign-in.";
const AZURE_KEY = "One encrypted key stored locally";

const LOCAL_PROVIDERS = [
  [
    "Ollama",
    "Ollama with an installed on-device model",
    "http://127.0.0.1:11434",
    NO_API_KEY,
  ],
  [
    "LM Studio",
    "LM Studio with its local server running and a model loaded",
    "http://127.0.0.1:1234/v1",
    NO_API_KEY,
  ],
  [
    "Lemonade",
    "Lemonade Server with a downloaded chat model",
    "http://127.0.0.1:13305/v1",
    NO_API_KEY,
  ],
  [
    "Apple Foundation Models",
    "A compatible Mac",
    "No local server address",
    NO_API_KEY,
  ],
];

const HOSTED_PROVIDERS = [
  ["Ollama Cloud", "Signed-in Ollama server on your computer", "Ollama, on ollama.com", "No API key. Uses your existing Ollama sign-in."],
  ["OpenAI", "Codex CLI", "OpenAI", CLI_SIGN_IN],
  ["Anthropic", "Claude Code CLI", "Anthropic", CLI_SIGN_IN],
  [
    "GitHub Copilot",
    "Copilot CLI 1.0.83 or newer",
    "Selected model service through GitHub Copilot",
    CLI_SIGN_IN,
  ],
  ["Google Gemini", "Gemini CLI 0.59.0 or newer, after a connection test", "Google", CLI_SIGN_IN],
  ["Azure OpenAI", "Your deployment and its API key", "Your Azure OpenAI deployment", AZURE_KEY],
];

const FAQ = [
  [
    "What is a local LLM provider?",
    "A local LLM provider is software that runs a language model on your computer and lets other programs use it. Examples include Ollama, LM Studio, Lemonade and Apple Foundation Models.",
  ],
  [
    "Is Ollama always local?",
    "No. Ollama runs on-device models on your computer. Ollama Cloud models run on ollama.com even when the Ollama server is local. They include models ending in -cloud or :cloud and aliases that Ollama reports as remote.",
  ],
  [
    "Does OpenAdminOS need an API key?",
    "Not for local providers with their default settings, or for hosted providers that use your existing Ollama or CLI sign-in. Azure OpenAI requires an API key. OpenAdminOS stores one encrypted key locally.",
  ],
  [
    "Does any tenant traffic leave the computer with a local model?",
    "Yes. Sign-in and Microsoft Graph calls still go to Microsoft. Public references you enable can receive words from a question. Delivery rules you configure can send run reports.",
  ],
] as const;

export default function LlmProvidersPage() {
  const structuredData = {
    "@context": "https://schema.org",
    "@graph": [
      organizationSchema(),
      websiteSchema(),
      softwareApplicationSchema(),
      webPageSchema({
        path: PATH,
        name: TITLE,
        description: DESCRIPTION,
        dateModified: CHECKED,
      }),
      breadcrumbSchema([
        { name: "Home", path: "/" },
        { name: "LLM providers", path: PATH },
      ]),
      {
        "@type": "FAQPage",
        mainEntity: FAQ.map(([name, text]) => ({
          "@type": "Question",
          name,
          acceptedAnswer: { "@type": "Answer", text },
        })),
      },
    ],
  };

  return (
    <MarketingShell>
      <JsonLd data={structuredData} />
      <PageIntro
        tone="clay"
        eyebrow="Provider model"
        title={TITLE}
        description="OpenAdminOS works with four local providers: Ollama, LM Studio, Lemonade and Apple Foundation Models. It works with six hosted providers: Ollama Cloud, OpenAI, Anthropic, GitHub Copilot, Google Gemini and Azure OpenAI. With an on-device model, prompts and tenant data are processed on your computer."
      />
      <p className="my-6 text-sm leading-6 text-brand-muted">
        Checked on <time dateTime={CHECKED}>{CHECKED}</time> against OpenAdminOS 0.8.1.
      </p>

      <section>
        <h2 className={sectionTitle}>Local LLM providers</h2>
        <div className="mt-6">
          <DataTable
            wide
            headers={["Provider", "What you need", "Default local address", "Stored credential"]}
            rows={LOCAL_PROVIDERS}
          />
        </div>
      </section>

      <section className="mt-12">
        <h2 className={sectionTitle}>Hosted LLM providers</h2>
        <div className="mt-6">
          <DataTable
            wide
            headers={["Provider", "How it connects", "Who receives prompts", "Stored credential"]}
            rows={HOSTED_PROVIDERS}
          />
        </div>
      </section>

      <section className="mt-12 grid gap-5 border-t border-brand-line pt-12 md:grid-cols-[0.9fr_1.1fr]">
        <div>
          <p className={eyebrow}>Provider trust</p>
          <h2 className={`mt-4 ${sectionTitle}`}>
            A local address does not prove local processing
          </h2>
        </div>
        <div className="space-y-5 text-sm leading-6 text-brand-muted">
          <p>
            An on-device model processes prompts and tenant data on your computer.
            Ollama Cloud models run on ollama.com even when the Ollama server is
            local. They include models ending in <code>-cloud</code> or{" "}
            <code>:cloud</code> and aliases that Ollama reports as remote.
            LM Studio can use a model on another computer through{" "}
            <a className="text-link" href="https://lmstudio.ai/docs/developer/core/lmlink">LM Link</a>.
            OpenAdminOS excludes models that Lemonade routes to a cloud API.
            Check the selected model before sending a prompt.
          </p>
          <p>
            With a hosted provider, OpenAdminOS identifies the destination before
            sending prompts and relevant tenant context. With Copilot Fusion,
            GitHub can send a prompt to several model services.
          </p>
          <p>
            Sign-in and Graph calls still go to Microsoft. Public references you
            enable can receive words from a question. Delivery rules or
            connector steps you configure can send run reports.
          </p>
          <p>
            Ollama runs the model. Another program has to sign in and call Graph.
            See{" "}
            <Link
              href="/blog/use-local-llm-ollama-with-microsoft-graph"
              className="font-medium text-link"
            >
              how to use Ollama with Microsoft Graph
            </Link>
            .
          </p>
          <Link href="/trust-model" className="inline-flex font-medium text-link">
            Read the full trust model
          </Link>
        </div>
      </section>

      <section className="mt-12 border-t border-brand-line pt-12">
        <h2 className={sectionTitle}>How to choose</h2>
        <div className="mt-6 grid gap-4 md:grid-cols-2">
          <TextCard title="Keep prompts on the computer">
            <p>Choose an on-device model. Check the model, not just the provider.</p>
          </TextCard>
          <TextCard title="Use an existing vendor plan">
            <p>Use your existing CLI sign-in. Vendor quotas and policies apply.</p>
          </TextCard>
          <TextCard title="Use your own Azure deployment">
            <p>
              Prompts go to your Azure OpenAI deployment. OpenAdminOS stores one
              encrypted key locally.
            </p>
          </TextCard>
          <TextCard title="Check model quality">
            <p>
              See the <Link className="text-link" href="/benchmarks">model benchmarks</Link>.
            </p>
          </TextCard>
        </div>
      </section>

      <section className="mt-12 border-t border-brand-line pt-12">
        <h2 className={sectionTitle}>Frequently asked questions</h2>
        <div className="mt-6 grid gap-4 md:grid-cols-2">
          {FAQ.map(([question, answer]) => (
            <TextCard key={question} title={question}>
              <p>{answer}</p>
            </TextCard>
          ))}
        </div>
      </section>

      <div className="mt-12">
        <TextCard title="Related links">
          <ul className="space-y-2">
            <li>
              <Link className="text-link" href="/blog/use-local-llm-ollama-with-microsoft-graph">
                Use Ollama with Microsoft Graph
              </Link>
            </li>
            <li>
              <Link className="text-link" href="/blog/does-ai-agent-for-intune-send-tenant-data-to-cloud">
                Does an AI agent for Intune send tenant data to the cloud?
              </Link>
            </li>
            <li>
              <Link className="text-link" href="/benchmarks">Model benchmarks</Link>
            </li>
            <li>
              <Link className="text-link" href="/trust-model">Trust model</Link>
            </li>
            <li>
              <a className="text-link" href="https://docs.openadminos.com/developers/llm-provider-matrix">
                LLM provider matrix
              </a>
            </li>
          </ul>
        </TextCard>
      </div>
    </MarketingShell>
  );
}
