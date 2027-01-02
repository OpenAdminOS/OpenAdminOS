import {
  breadcrumbSchema,
  organizationSchema,
  softwareApplicationSchema,
  webPageSchema,
  websiteSchema,
} from "../seo";

export const CHECKED = "2026-12-28";
export const THREE_WAY = "/blog/microsoft-mcp-server-for-it-admins-vs-lokka-vs-openadminos";
const microsoftMcp = "https://learn.microsoft.com/en-us/graph/mcp-server";
const intune = "https://learn.microsoft.com/en-us/intune/copilot/";
const security = "https://learn.microsoft.com/en-us/copilot/security";
const docs = "https://docs.openadminos.com";
const mcpSources = [
  ["Microsoft MCP Server for IT Admins overview", `${microsoftMcp}/overview`],
  ["Microsoft server setup and client requirements", `${microsoftMcp}/get-started`],
] as const;
const threeWayLink = ["Microsoft MCP Server for IT Admins, Lokka and OpenAdminOS", THREE_WAY] as const;

export const hub = {
  path: "/compare",
  title: "Compare AI agents and MCP servers for Microsoft 365 admins",
  description: "Compare Microsoft MCP Server for IT Admins, Security Copilot agents in Intune, Lokka and OpenAdminOS by task, permissions and write approval.",
};

type LinkPair = readonly [label: string, href: string];

interface Comparison {
  slug: string;
  checked?: string;
  title: string;
  description: string;
  question: string;
  answer: string;
  headers: string[];
  rows: string[][];
  guidance: [heading: string, text: string][];
  limits: string;
  faq: [question: string, answer: string][];
  sources: LinkPair[];
  related: LinkPair[];
}

export function checkedOn(page?: Comparison): string {
  return page?.checked ?? CHECKED;
}

export const comparisons: Comparison[] = [
  {
    slug: "microsoft-mcp-server-for-it-admins",
    title: "Microsoft MCP Server for IT Admins vs OpenAdminOS",
    description: "Decide whether to connect your MCP client to Microsoft's hosted server or use a desktop app for Entra changes and Intune device retirement.",
    question: "Should I use Microsoft MCP Server for IT Admins or a desktop AI admin app?",
    answer: "Use Microsoft's hosted server with your MCP client to read Intune data or make Entra changes. Intune access on the server is read-only. Choose the OpenAdminOS desktop app if you also need to review and approve Intune changes such as device retirement.",
    headers: ["Decision", "Microsoft MCP Server for IT Admins", "OpenAdminOS"],
    rows: [
      ["Where you work", "Your MCP client connects to https://mcp.svc.cloud.microsoft/admin in the global cloud.", "Desktop app for Windows, macOS and Linux with a model on your device or a hosted provider."],
      ["Access", "Delegated Entra reads and writes. Intune reads exclude reporting APIs. No mail, files or Teams.", "Delegated Microsoft 365 access to Intune, Entra and Defender. Chat is read-only."],
      ["Approval", "You confirm each Entra write in your MCP client through MCP elicitation.", "You review a diff in the app for every write. Destructive actions require a typed phrase."],
      ["Data handling", "Your MCP client may store prompts and returned data. Enable Microsoft Graph activity logs to see calls.", "A model running on your device processes prompts and tenant data there. A hosted provider receives prompts and relevant context."],
      ["Licensing", "No extra cost or separate server license. You need licenses for the data you access.", "Free and MIT licensed. Microsoft data licensing requirements still apply."],
    ],
    guidance: [
      ["When the Microsoft server fits", "Use it to check a device's compliance or update an Entra group from your MCP client. The server allows up to 100 requests per minute per user. If your client lacks CIMD support, register an app in the tenant and get admin consent for MCP.Server.Access."],
      ["When OpenAdminOS fits", "Use it to review stale devices against Intune sync and Entra sign-in records. The Offboarding agent plans up to 100 retire actions per run by default. Check the diff and type OFFBOARD N DEVICES with the proposed count to proceed."],
    ],
    limits: "OpenAdminOS has no app-only Microsoft 365 sign-in. Exchange, SharePoint and Teams as services are planned and unavailable. Scheduled writes still wait for approval, and Linux schedules require the app to stay open.",
    faq: [
      ["Can I use Microsoft MCP Server for IT Admins to retire Intune devices?", "No. The server supports Intune reads and excludes the reporting APIs. The OpenAdminOS Offboarding agent can retire devices after you review the diff and type the confirmation phrase."],
      ["Why did the Microsoft server deny an Entra write?", "One possible cause is client support. The server denies writes if your MCP client lacks elicitation on MCP protocol version 2026-07-28."],
      ["Which Microsoft endpoint should I use?", "Use https://mcp.svc.cloud.microsoft/admin. Microsoft MCP Server for IT Admins replaces Microsoft MCP Server for Enterprise. Microsoft deprecated the /enterprise endpoint."],
      ["Can I keep using my MCP client with OpenAdminOS?", "Yes. Enable the optional local MCP gateway, which is off by default. Your client can read one connected tenant and propose changes. You still confirm changes in the desktop app."],
    ],
    sources: [
      ...mcpSources,
      ["OpenAdminOS Offboarding agent", `${docs}/agents/offboarding-agent`],
      ["OpenAdminOS write confirmation", `${docs}/trust-model/write-confirmation`],
    ],
    related: [threeWayLink, ["Intune use cases", "/use-cases/intune"]],
  },
  {
    slug: "security-copilot-agents-intune",
    checked: "2027-01-02",
    title: "OpenAdminOS vs Security Copilot agents in Intune",
    description: "See which Security Copilot agents in Intune are retired, alternatives to the Policy Configuration Agent and how OpenAdminOS licensing compares.",
    question: "Which Security Copilot agents can I use in Intune now?",
    answer: "Only the Vulnerability Remediation Agent. Microsoft retired the Device Offboarding Agent on June 1, 2026, and the Policy Configuration Agent and Change Review Agent on August 31, 2026. OpenAdminOS has an Offboarding agent for stale devices and no equivalent to the Vulnerability Remediation Agent.",
    headers: ["Decision", "Vulnerability Remediation Agent", "OpenAdminOS Offboarding agent"],
    rows: [
      ["Task", "Prioritize vulnerabilities in Windows and apps in Intune using Defender Vulnerability Management data.", "Identify stale devices from Intune sync and Entra sign-in records."],
      ["Action", "An admin applies the step-by-step guidance in Intune and can mark a suggestion as applied.", "An admin reviews proposed Intune retire actions and types OFFBOARD N DEVICES with the device count to approve."],
      ["Licensing", "Intune Plan 1, Security Copilot with enough security compute units (SCUs) and Defender Vulnerability Management.", "Free and MIT licensed, with no SCUs required. Microsoft licenses for the data still apply. A hosted provider may charge for model use."],
      ["Identity", "A Microsoft Entra agentic identity with permissions you delegate. Public cloud required.", "The signed-in admin's delegated permissions in Microsoft Graph."],
      ["Data", "Security Copilot stores prompts, retrieved information and responses as Customer Data in the selected workspace location. If data sharing is on, Customer Data other than uploaded files may be stored outside it. Sharing settings are configurable.", "Choose a model running on your device or a hosted provider. Sign-in and Graph calls go to Microsoft."],
    ],
    guidance: [
      ["When Security Copilot fits", "Use the Vulnerability Remediation Agent, in public preview, to decide which CVEs to address first. The preview does not support scope tags, so admins may see results outside their assigned scope. Copilot in Intune also offers chat, policy summaries, device troubleshooting and data exploration separately in the admin center. These Copilot features use Security Copilot capacity and respect Intune RBAC and scope tags."],
      ["When OpenAdminOS fits", "Use the Offboarding agent when you need to check which devices have stopped syncing and review a retirement plan. The default limit is 100 actions per run. You can schedule the review, and the write waits for confirmation."],
      ["If you used the Policy Configuration Agent", "Microsoft's Intune agents overview names no replacement. To draft policies now, build them in the settings catalog, where Copilot can explain individual settings, or export a Windows settings catalog policy as JSON and import it as a new policy. OpenAdminOS has no agent that turns a requirements document into Intune policies."],
      ["Where a local model can help with policies", "Use a local model to compare a written requirement with your exported settings, and check each suggested setting and value in the settings catalog. OpenAdminOS Chat can read the configuration policies in your tenant and answer questions about them with a model running on your device. Chat is read-only, so you make the change in Intune."],
      ["How to check capacity", "Microsoft 365 E5 and E7 include 400 security compute units (SCUs) per month per 1,000 paid user licenses, capped at 10,000 per month. Microsoft is rolling this out in phases. Without E5 or E7, provision SCUs."],
    ],
    limits: "OpenAdminOS does not provide the Vulnerability Remediation Agent's CVE prioritization and remediation workflow. It requires delegated sign-in and the Microsoft licenses for the data you read.",
    faq: [
      ["Is the Intune Policy Configuration Agent still available?", "No. Microsoft retired the Policy Configuration Agent and the Change Review Agent from the Intune admin center on August 31, 2026. As of 2027-01-02, their former documentation addresses redirect to the agents overview, which lists only the Vulnerability Remediation Agent."],
      ["What licenses does the Vulnerability Remediation Agent need?", "You need Intune Plan 1, Security Copilot with sufficient SCUs and Defender Vulnerability Management through Defender for Endpoint P2 or the standalone product. The agentic user also needs a license if your tenant does not allow admins without an Intune license."],
      ["What happened to the Device Offboarding Agent?", "Microsoft closed new setup on April 30, 2026, and removed the agent from the Intune admin center on June 1, 2026."],
      ["Does OpenAdminOS need SCUs?", "No. OpenAdminOS uses the model you select. A hosted provider's own account limits may apply."],
    ],
    sources: [
      ["Security Copilot agents in Intune", `${intune}agents/`],
      ["Retirement dates for Intune agents (third-party status page)", "https://www.zakitpro.com/security/security-copilot-agents-intune/"],
      ["Intune settings catalog", "https://learn.microsoft.com/en-us/intune/device-configuration/settings-catalog/"],
      ["Vulnerability Remediation Agent", `${intune}agents/vulnerability-remediation-agent`],
      ["Archived Microsoft Device Offboarding Agent notice", `https://web.archive.org/web/20260617234128/${intune}agents/device-offboarding-agent`],
      ["Security Copilot inclusion and SCU allocation", `${security}/security-copilot-inclusion`],
      ["Security Copilot privacy and data security", `${security}/privacy-data-security`],
      ["Copilot in Intune", intune],
      ["OpenAdminOS Offboarding agent", `${docs}/agents/offboarding-agent`],
      ["OpenAdminOS Chat for Intune", `${docs}/features/intune-chat`],
    ],
    related: [
      ["AI agents for Intune", "/use-cases/intune"],
      ["Find inactive, stale and orphaned devices", "/blog/find-inactive-stale-orphaned-devices-intune"],
    ],
  },
  {
    slug: "lokka-alternatives",
    title: "Lokka alternatives for Microsoft Graph and Intune",
    description: "Compare Lokka with Microsoft's hosted MCP server and OpenAdminOS for Graph access, Azure Resource Manager, service principals and reviewed writes.",
    question: "Which Lokka alternatives cover the APIs and sign-in I use?",
    answer: "For delegated Entra access and Intune reads, you can connect your MCP client to Microsoft MCP Server for IT Admins. For reviewed Intune changes in a desktop app, consider OpenAdminOS. Stay with Lokka for tests that require Azure Resource Manager or service principal sign-in.",
    headers: ["Decision", "Lokka", "Microsoft MCP Server for IT Admins", "OpenAdminOS"],
    rows: [
      ["Setup", "Local MCP server with your MCP client.", "Microsoft-hosted server with your MCP client.", "Desktop app with an optional local MCP gateway, off by default."],
      ["Coverage", "Microsoft Graph and Azure Resource Manager in global and US Government clouds.", "Entra reads and writes, Intune reads excluding reporting APIs, in the global cloud.", "Intune, Entra and Defender through Graph. Chat also connects to Splashtop."],
      ["Sign-in", "User or service principal with a secret or certificate.", "Delegated user access.", "Delegated user access for Microsoft 365."],
      ["Write controls", "Experimental guardrails are off by default.", "Your MCP client must support elicitation on protocol version 2026-07-28 to confirm each write.", "A diff and confirmation for each write, plus a typed phrase for destructive actions."],
    ],
    guidance: [
      ["When to stay with Lokka", "If your tests span both Azure resources and Graph, Lokka lets you use the same local server for both. Lokka's FAQ recommends test environments and advises against production use."],
      ["When the Microsoft server fits", "Choose it for delegated Entra changes from your existing MCP client when you want Microsoft to run the server. Check your client's confirmation support and data retention policy first."],
      ["When OpenAdminOS fits", "Choose it for recurring investigations and change plans. You can run read agents on a schedule and review proposed writes in the app. A scheduled write cannot skip confirmation."],
    ],
    limits: "OpenAdminOS has no Azure Resource Manager support or app-only Microsoft 365 sign-in. Its local MCP gateway gives a client access to one connected tenant at a time.",
    faq: [
      ["Is Lokka a Microsoft product?", "No. Lokka is a personal project by Merill Fernando."],
      ["Is Lokka open source?", "Versions 0.3.0 and earlier use the MIT license. Lokka 2.x is free for personal and commercial use under its own license agreement. Its source is not public."],
      ["Can I use either alternative with a service principal?", "No. Microsoft MCP Server for IT Admins and OpenAdminOS both use delegated permissions for Microsoft 365."],
    ],
    sources: [
      ["Lokka FAQ", "https://lokka.dev/docs/faq"],
      ["Lokka apps and guardrails", "https://lokka.dev/docs/apps"],
      ["Lokka 2.2.0 package metadata", "https://registry.npmjs.org/@merill/lokka/2.2.0"],
      ...mcpSources,
      ["OpenAdminOS authentication", `${docs}/trust-model/authentication`],
    ],
    related: [threeWayLink, ["Microsoft's hosted server and Intune writes", "/compare/microsoft-mcp-server-for-it-admins"]],
  },
];

export function comparisonGraph(page?: Comparison) {
  const { title, description } = page ?? hub;
  const path = page ? `/compare/${page.slug}` : hub.path;
  return {
    "@context": "https://schema.org",
    "@graph": [
      organizationSchema(),
      websiteSchema(),
      softwareApplicationSchema(),
      webPageSchema({ path, name: title, description, dateModified: checkedOn(page) }),
      breadcrumbSchema([
        { name: "Home", path: "/" },
        { name: "Compare", path: hub.path },
        ...(page ? [{ name: page.question, path }] : []),
      ]),
      ...(page ? [faqSchema(page)] : []),
    ],
  };
}

function faqSchema(page: Comparison) {
  return {
    "@type": "FAQPage",
    mainEntity: page.faq.map(([name, text]) => ({
      "@type": "Question",
      name,
      acceptedAnswer: { "@type": "Answer", text },
    })),
  };
}
