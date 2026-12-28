import Link from "next/link";

import { DataTable } from "../DataTable";
import { MarketingShell, PageIntro, TextCard } from "../MarketingShell";
import { JsonLd, pageMetadata } from "../seo";
import { CHECKED, THREE_WAY, comparisonGraph, comparisons, hub } from "./comparisons";

export const metadata = pageMetadata(hub);

export default function ComparePage() {
  return (
    <MarketingShell>
      <JsonLd data={comparisonGraph()} />
      <PageIntro
        eyebrow="Compare"
        title="Which tool fits your Microsoft 365 admin work?"
        description="Use Microsoft MCP Server for IT Admins for Entra changes from your MCP client and Security Copilot in Intune for vulnerability guidance. Use Lokka to test Graph and Azure Resource Manager calls, or OpenAdminOS to review and approve Intune device retirements."
      />
      <p className="my-6 text-sm text-brand-muted">
        Checked on <time dateTime={CHECKED}>{CHECKED}</time> · We make OpenAdminOS.
        Microsoft does not make, endorse or support OpenAdminOS.
        OpenAdminOS is not affiliated with or endorsed by the author of Lokka.
      </p>
      <DataTable
        wide
        headers={["Tool", "Where you work", "Task", "Limit to check"]}
        rows={[
          ["Microsoft MCP Server for IT Admins", "Your MCP client and a hosted server", "Read Intune data or change Entra objects", "No Intune writes or reporting APIs"],
          ["Security Copilot agents in Intune", "Intune admin center", "Prioritize CVEs and get remediation guidance", "Requires Security Copilot capacity and Defender Vulnerability Management"],
          ["Lokka", "Your MCP client and a local server", "Test Microsoft Graph and Azure Resource Manager calls", "Lokka's FAQ advises against production use"],
          ["OpenAdminOS", "Desktop app", "Investigate tenant data and review proposed changes", "Public preview with delegated Microsoft 365 access"],
        ]}
      />
      <div className="mt-12 grid gap-4 lg:grid-cols-3">
        {comparisons.map((page) => (
          <TextCard key={page.slug} title={page.title}>
            <Link className="text-link" href={`/compare/${page.slug}`}>{page.question}</Link>
          </TextCard>
        ))}
      </div>
      <div className="mt-8">
        <TextCard title="Related guides">
          <ul className="space-y-2">
            <li><Link className="text-link" href={THREE_WAY}>Microsoft MCP Server for IT Admins vs Lokka vs OpenAdminOS</Link></li>
            <li><Link className="text-link" href="/blog/powershell-vs-logic-apps-vs-ai-agents">PowerShell vs Logic Apps vs AI agents</Link></li>
          </ul>
        </TextCard>
      </div>
    </MarketingShell>
  );
}
