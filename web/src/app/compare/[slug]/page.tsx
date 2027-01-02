import Link from "next/link";
import { notFound } from "next/navigation";

import { DataTable } from "../../DataTable";
import { MarketingShell, PageIntro, TextCard } from "../../MarketingShell";
import { JsonLd, pageMetadata } from "../../seo";
import { sectionTitle } from "../../ui";
import { checkedOn, comparisonGraph, comparisons } from "../comparisons";

type Props = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return comparisons.map(({ slug }) => ({ slug }));
}

async function getComparison({ params }: Props) {
  const { slug } = await params;
  return comparisons.find((page) => page.slug === slug) ?? notFound();
}

export async function generateMetadata(props: Props) {
  const { title, description, slug } = await getComparison(props);
  return pageMetadata({
    title,
    description,
    path: `/compare/${slug}`,
    absoluteTitle: title.includes("OpenAdminOS"),
  });
}

export default async function ComparisonPage(props: Props) {
  const page = await getComparison(props);
  return (
    <MarketingShell>
      <JsonLd data={comparisonGraph(page)} />
      <PageIntro tone="sage" eyebrow="Compare" title={page.question} description={page.answer} />
      <p className="my-6 text-sm leading-6 text-brand-muted">
        Checked on <time dateTime={checkedOn(page)}>{checkedOn(page)}</time> · We make OpenAdminOS.
        Microsoft does not make, endorse or support OpenAdminOS.
        {page.slug === "lokka-alternatives" && " OpenAdminOS is not affiliated with or endorsed by the author of Lokka."}
      </p>
      <DataTable wide headers={page.headers} rows={page.rows} />

      <div className="mt-12 grid gap-4 md:grid-cols-2">
        {page.guidance.map(([heading, text]) => (
          <TextCard key={heading} title={heading}><p>{text}</p></TextCard>
        ))}
        <TextCard title="Limits of OpenAdminOS"><p>{page.limits}</p></TextCard>
      </div>

      <section className="mt-12 border-t border-brand-line pt-12">
        <h2 className={sectionTitle}>Frequently asked questions</h2>
        <div className="mt-6 grid gap-4 md:grid-cols-2">
          {page.faq.map(([question, answer]) => (
            <TextCard key={question} title={question}><p>{answer}</p></TextCard>
          ))}
        </div>
      </section>

      <div className="mt-12 grid gap-4 md:grid-cols-2">
        <TextCard title="Sources">
          <ul className="space-y-2">
            {page.sources.map(([label, href]) => (
              <li key={href}><a className="text-link" href={href}>{label}</a></li>
            ))}
          </ul>
        </TextCard>
        <TextCard title="Related guides">
          <ul className="space-y-2">
            <li><Link className="text-link" href="/compare">Compare IT admin tools</Link></li>
            {page.related.map(([label, href]) => (
              <li key={href}><Link className="text-link" href={href}>{label}</Link></li>
            ))}
          </ul>
        </TextCard>
      </div>
    </MarketingShell>
  );
}
