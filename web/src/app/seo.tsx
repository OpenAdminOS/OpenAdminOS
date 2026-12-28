import type { Metadata } from "next";
import { headers } from "next/headers";

import { GITHUB_URL, SITE_URL } from "~/lib/site-urls";

export { GITHUB_URL, SITE_URL };

export const SITE_NAME = "OpenAdminOS";
export const SITE_HOME_URL = `${SITE_URL}/`;
export const DOCS_URL = "https://docs.openadminos.com/";
export const ROADMAP_URL = "https://roadmap.openadminos.com/";
export const LINKEDIN_URL = "https://www.linkedin.com/company/openadminos/";
export const SUPPORT_EMAIL = "support@openadminos.com";
/** Cal.com booking pages. Both calls are free and held on Microsoft Teams. */
export const DEMO_BOOKING_URL = "https://cal.com/ugur-koc/openadminos-demo";
export const AGENT_BUILD_BOOKING_URL =
  "https://cal.com/ugur-koc/openadminos-agent-build";
/** The company behind OpenAdminOS. The product name stays OpenAdminOS. */
export const LEGAL_ENTITY_NAME = "Ugurlabs UG (haftungsbeschränkt)";
/** Short form for running text, after the full name has been introduced. */
export const LEGAL_ENTITY_SHORT_NAME = "Ugurlabs";
export const MANAGING_DIRECTOR_NAME = "Ugur Koc";
export const LEGAL_ENTITY_REGISTER = {
  court: "Amtsgericht Düsseldorf",
  // Non-breaking space: the register number should not wrap.
  number: "HRB\u00a0113979",
} as const;
/** USt-IdNr. under § 27a UStG. */
export const LEGAL_ENTITY_VAT_ID = "DE464886395";
/**
 * Trademark and relationship notice, shared by the footer, legal notice, and
 * terms so the wording cannot drift. Ugurlabs is a Microsoft partner; the
 * product itself is independent of Microsoft.
 */
export const MICROSOFT_NOTICE =
  "Microsoft 365, Intune, Entra, and Microsoft Graph are trademarks of the Microsoft group of companies. Ugurlabs is a member of the Microsoft AI Cloud Partner Program. OpenAdminOS is an independent product and is not made, endorsed, or sponsored by Microsoft.";
export const LEGAL_ENTITY_ADDRESS = {
  streetAddress: "Fährstraße 217",
  postalCode: "40221",
  addressLocality: "Düsseldorf",
  addressCountry: "DE",
} as const;
export const LEGAL_ENTITY_ADDRESS_LINES = [
  LEGAL_ENTITY_NAME,
  LEGAL_ENTITY_ADDRESS.streetAddress,
  `${LEGAL_ENTITY_ADDRESS.postalCode} ${LEGAL_ENTITY_ADDRESS.addressLocality}`,
  "Germany",
] as const;

export const HOME_TITLE =
  "OpenAdminOS - Sovereign local AI and agents for IT";
export const HOME_DESCRIPTION =
  "Open-source desktop app for IT admins. Local models process tenant data on your machine, and you approve every change. For Microsoft 365, Intune, and Entra.";

export const SOCIAL_IMAGE_PATH = "/opengraph-image.png";
export const TWITTER_IMAGE_PATH = "/twitter-image.png";

interface PageMetadataInput {
  title: string;
  description: string;
  path: string;
  absoluteTitle?: boolean;
}

export function absoluteUrl(path: string) {
  return new URL(path, SITE_URL).toString();
}

export function pageMetadata({
  title,
  description,
  path,
  absoluteTitle = false,
}: PageMetadataInput): Metadata {
  const url = absoluteUrl(path);

  return {
    title: absoluteTitle ? { absolute: title } : title,
    description,
    alternates: {
      canonical: url,
    },
    openGraph: {
      title,
      description,
      url,
      siteName: SITE_NAME,
      type: "website",
      images: [
        {
          url: absoluteUrl(SOCIAL_IMAGE_PATH),
          width: 1200,
          height: 630,
          alt: "OpenAdminOS social preview",
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [absoluteUrl(TWITTER_IMAGE_PATH)],
    },
  };
}

export async function JsonLd({ data }: { data: unknown }) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <script
      type="application/ld+json"
      nonce={nonce}
      dangerouslySetInnerHTML={{
        __html: JSON.stringify(data).replace(/</g, "\\u003c"),
      }}
    />
  );
}

export function organizationSchema() {
  return {
    "@type": "Organization",
    "@id": `${SITE_URL}/#organization`,
    name: SITE_NAME,
    alternateName: "Open Admin OS",
    description: "OpenAdminOS makes an open-source desktop app for IT admins to run agents with on-device models and review every proposed change.",
    legalName: LEGAL_ENTITY_NAME,
    vatID: LEGAL_ENTITY_VAT_ID,
    employee: {
      "@type": "Person",
      name: MANAGING_DIRECTOR_NAME,
      jobTitle: "Managing director",
    },
    url: SITE_HOME_URL,
    logo: absoluteUrl("/apple-icon.png"),
    sameAs: [GITHUB_URL, "https://github.com/OpenAdminOS", LINKEDIN_URL, DOCS_URL],
    parentOrganization: {
      "@type": "Organization",
      name: LEGAL_ENTITY_SHORT_NAME,
      url: "https://ugurlabs.com",
      sameAs: ["https://www.linkedin.com/company/ugurlabs/"],
    },
    address: {
      "@type": "PostalAddress",
      ...LEGAL_ENTITY_ADDRESS,
    },
    contactPoint: {
      "@type": "ContactPoint",
      email: SUPPORT_EMAIL,
      contactType: "support",
    },
  };
}

export function websiteSchema() {
  return {
    "@type": "WebSite",
    "@id": `${SITE_URL}/#website`,
    name: SITE_NAME,
    alternateName: "Open Admin OS",
    url: SITE_HOME_URL,
    publisher: { "@id": `${SITE_URL}/#organization` },
    inLanguage: "en",
  };
}

const softwareIdentity = {
  "@type": "SoftwareApplication",
  "@id": `${SITE_URL}/#software`,
  name: SITE_NAME,
};

export function softwareApplicationSchema(input?: {
  version?: string | null;
  downloadUrl?: string;
  operatingSystem?: string;
  availability?: string;
}) {
  return {
    ...softwareIdentity,
    applicationCategory: "BusinessApplication",
    applicationSubCategory: "IT administration",
    operatingSystem: input?.operatingSystem ?? "Windows, macOS, Linux",
    softwareVersion: input?.version ?? undefined,
    description: HOME_DESCRIPTION,
    isAccessibleForFree: true,
    license: `${GITHUB_URL}/blob/main/LICENSE`,
    codeRepository: GITHUB_URL,
    downloadUrl: input?.downloadUrl ?? `${GITHUB_URL}/releases/latest`,
    publisher: { "@id": `${SITE_URL}/#organization` },
    offers: {
      "@type": "Offer",
      price: "0",
      priceCurrency: "USD",
      availability: input?.availability ?? "https://schema.org/InStock",
    },
  };
}

export function webPageSchema(input: {
  path: string;
  name: string;
  description: string;
  dateModified?: string;
}) {
  const url = absoluteUrl(input.path);

  return {
    "@type": "WebPage",
    "@id": `${url}#webpage`,
    url,
    name: input.name,
    description: input.description,
    isPartOf: { "@id": `${SITE_URL}/#website` },
    about: softwareIdentity,
    ...(input.dateModified ? { dateModified: input.dateModified } : {}),
    inLanguage: "en",
  };
}

export function breadcrumbSchema(
  items: Array<{
    name: string;
    path: string;
  }>,
) {
  return {
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: absoluteUrl(item.path),
    })),
  };
}
