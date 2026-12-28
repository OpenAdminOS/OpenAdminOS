import type { Metadata } from "next";
import Link from "next/link";

import { MarketingShell, PageIntro } from "../MarketingShell";
import {
  AGENT_BUILD_BOOKING_URL,
  JsonLd,
  breadcrumbSchema,
  organizationSchema,
  pageMetadata,
  webPageSchema,
  websiteSchema,
} from "../seo";
import { buttonPrimary, card, eyebrow } from "../ui";

const TITLE = "Book an agent build call";
const DESCRIPTION =
  "Bring one recurring admin task to a free 60-minute call. We’ll build and test an agent with you in your own copy of OpenAdminOS.";

export const metadata: Metadata = pageMetadata({
  title: TITLE,
  description: DESCRIPTION,
  path: "/book",
});

export default function BookPage() {
  const structuredData = {
    "@context": "https://schema.org",
    "@graph": [
      organizationSchema(),
      websiteSchema(),
      webPageSchema({
        path: "/book",
        name: TITLE,
        description: DESCRIPTION,
        dateModified: "2026-12-28",
      }),
      breadcrumbSchema([
        { name: "Home", path: "/" },
        { name: TITLE, path: "/book" },
      ]),
    ],
  };

  return (
    <MarketingShell>
      <JsonLd data={structuredData} />
      <PageIntro
        tone="clay"
        eyebrow="Agent build call"
        title="Build an agent with us."
        description={DESCRIPTION}
      />

      <section
        id="build"
        aria-labelledby="build-title"
        className={`${card} mt-12 grid scroll-mt-24 gap-8 p-6 sm:p-8 md:grid-cols-2`}
        data-reveal
      >
        <div>
          <p className={eyebrow}>60 minutes · Free · Microsoft Teams</p>
          <h2 id="build-title" className="font-display mt-4 text-[2rem] leading-tight">
            What should the agent do?
          </h2>
          <p className="mt-3 max-w-md leading-7 text-brand-muted">
            Tell us when you book. You might need a weekly compliance report, a device
            cleanup plan or an access review.
          </p>
          <a
            href={AGENT_BUILD_BOOKING_URL}
            target="_blank"
            rel="noreferrer"
            className={`${buttonPrimary} mt-8 h-12 px-5 text-[15px]`}
          >
            Book a build call <span aria-hidden>↗</span>
          </a>
        </div>
        <ol className="divide-y divide-brand-line text-[15px] leading-6 text-brand-muted">
          <li className="pb-5">
            <h3 className="mb-1 font-medium text-brand-ink">Before the call</h3>
            Install OpenAdminOS and use an account that can grant admin consent in your tenant.
          </li>
          <li className="py-5">
            <h3 className="mb-1 font-medium text-brand-ink">During the call</h3>
            You share your screen and run each step. We never sign in to your tenant,
            ask for your password or record the call.
          </li>
          <li className="pt-5">
            <h3 className="mb-1 font-medium text-brand-ink">After the call</h3>
            The agent stays on your device. You can run it on a schedule.
            Every write plan still waits for your approval.
          </li>
        </ol>
      </section>
      <p className="mt-6 text-sm text-brand-muted">
        Booking runs on Cal.com. For details, see the{" "}
        <Link href="/privacy" className="text-link">privacy policy</Link>.
      </p>
    </MarketingShell>
  );
}
