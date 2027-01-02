import "@fontsource-variable/geist/wght.css";
import "@fontsource-variable/geist-mono/wght.css";
import "@fontsource-variable/newsreader/opsz.css";
import "~/styles/globals.css";

import { type Metadata, type Viewport } from "next";
import { headers } from "next/headers";

import { RevealObserver } from "./RevealObserver";
import { THEME_INIT_SCRIPT } from "./theme";
import {
  HOME_DESCRIPTION,
  HOME_TITLE,
  SITE_NAME,
  SITE_URL,
  SOCIAL_IMAGE_PATH,
  TWITTER_IMAGE_PATH,
  absoluteUrl,
} from "./seo";
import { SiteAnalytics } from "./SiteAnalytics";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  applicationName: SITE_NAME,
  title: {
    default: HOME_TITLE,
    template: `%s - ${SITE_NAME}`,
  },
  description: HOME_DESCRIPTION,
  category: "technology",
  keywords: [
    "OpenAdminOS",
    "sovereign AI",
    "sovereign local AI",
    "IT admin agents",
    "local AI agents for IT administration",
    "Microsoft 365 admin agents",
    "Intune agents",
    "Entra agents",
    "local LLM",
    "Microsoft Graph",
    "tenant automation",
  ],
  openGraph: {
    title: HOME_TITLE,
    description: HOME_DESCRIPTION,
    siteName: SITE_NAME,
    type: "website",
    images: [
      {
        url: absoluteUrl(SOCIAL_IMAGE_PATH),
        width: 1200,
        height: 630,
        alt: "OpenAdminOS for IT administration",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: HOME_TITLE,
    description: HOME_DESCRIPTION,
    images: [absoluteUrl(TWITTER_IMAGE_PATH)],
  },
  icons: {
    icon: [
      {
        url: "/favicon-48.png",
        sizes: "48x48",
        type: "image/png",
      },
      {
        url: "/icon.svg",
        type: "image/svg+xml",
      },
    ],
    apple: [
      {
        url: "/apple-icon.png",
        sizes: "180x180",
        type: "image/png",
      },
    ],
  },
  robots: {
    index: true,
    follow: true,
  },
};

export const viewport: Viewport = {
  colorScheme: "light dark",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#FAF9F6" },
    { media: "(prefers-color-scheme: dark)", color: "#17191D" },
  ],
};

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const requestHeaders = await headers();
  const nonce = requestHeaders.get("x-nonce") ?? undefined;

  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="bg-brand-bg font-sans text-brand-ink antialiased">
        {children}
        <RevealObserver />
        {requestHeaders.get("x-site-analytics") === "on" ? <SiteAnalytics nonce={nonce} /> : null}
      </body>
    </html>
  );
}
