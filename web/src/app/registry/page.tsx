import type { Metadata } from "next";
import Link from "next/link";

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

const TITLE = "OpenAdminOS agent registry for Microsoft 365 admins";
const DESCRIPTION =
  "The OpenAdminOS registry lists 19 agents and dashboards for Intune, Entra and Defender. Review permissions for 16 read entries and three write agents.";

export const metadata: Metadata = pageMetadata({
  title: TITLE,
  absoluteTitle: true,
  description: DESCRIPTION,
  path: "/registry",
});

const AGENT_GROUPS = [
  {
    name: "Investigation agents",
    examples: "Sign-in failure explainer, risky user triage, tenant health report",
    detail:
      "Read-only agents collect evidence from Microsoft Graph and produce an admin-readable report. They can run without a write confirmation because they do not change the tenant.",
  },
  {
    name: "Posture agents",
    examples: "Secure Score prioritizer, compliance overview, OS update posture",
    detail:
      "Posture agents rank configuration gaps and stale assets by tenant context. They are built for repeatable checks rather than one-off chat prompts.",
  },
  {
    name: "Write-plan agents",
    examples: "Stale guest cleanup, offboarding agent, Intune RBAC hardener",
    detail:
      "Write agents prepare a bounded change plan first. The desktop app always shows the diff before any Graph write runs, and destructive changes require typed confirmation.",
  },
];

export default function RegistryPage() {
  const structuredData = {
    "@context": "https://schema.org",
    "@graph": [
      organizationSchema(),
      websiteSchema(),
      softwareApplicationSchema(),
      webPageSchema({
        path: "/registry",
        name: TITLE,
        description: DESCRIPTION,
        dateModified: "2026-12-28",
      }),
      breadcrumbSchema([
        { name: "Home", path: "/" },
        { name: "Registry", path: "/registry" },
      ]),
      {
        "@type": "ItemList",
        "@id": "https://www.openadminos.com/registry#agent-groups",
        name: "OpenAdminOS agent registry categories",
        itemListElement: AGENT_GROUPS.map((group, index) => ({
          "@type": "ListItem",
          position: index + 1,
          name: group.name,
          description: group.detail,
        })),
      },
    ],
  };

  return (
    <MarketingShell>
      <JsonLd data={structuredData} />
      <PageIntro
        tone="sage"
        eyebrow="Agent registry"
        title={TITLE}
        description={DESCRIPTION}
      />

      <p className="mt-6 text-sm">
        <a href="https://docs.openadminos.com/agents/agent-catalog" className="font-medium text-link">
          View all 19 entries and their permissions in the agent catalog
        </a>
      </p>

      <section className="mt-12 grid gap-4 lg:grid-cols-3">
        {AGENT_GROUPS.map((group) => (
          <TextCard key={group.name} title={group.name}>
            <p>{group.detail}</p>
            <p className="mt-4 font-mono text-xs text-brand-muted">
              {group.examples}
            </p>
          </TextCard>
        ))}
      </section>

      <section className="mt-12 grid gap-5 border-t border-brand-line pt-12 md:grid-cols-[0.8fr_1.2fr]">
        <div>
          <p className="text-sm font-medium text-brand-faint">
            Manifest contract
          </p>
          <h2 className="font-display mt-4 text-balance text-[2rem] leading-[1.1] sm:text-[2.5rem]">
            The registry is inspectable before install.
          </h2>
        </div>
        <div className="space-y-5 text-sm leading-6 text-brand-muted">
          <p>
            Every public agent ships with a manifest that declares its Microsoft
            Graph scopes, read/write classification, model requirements,
            settings, and connector egress. The desktop app shows that contract
            before installation and again before a run needs new consent.
          </p>
          <p>
            Enterprises can point OpenAdminOS at their own curated registry
            instead of using the public catalog. The runtime stays the same; the
            trusted source of agent packages changes.
          </p>
          <Link
            href="/trust-model"
            className="inline-flex font-medium text-link"
          >
            See how registry trust is enforced
          </Link>
        </div>
      </section>
    </MarketingShell>
  );
}
