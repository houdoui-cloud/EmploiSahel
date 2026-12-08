import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { JobCard } from "@/components/job-card";
import { countries, countryByCode } from "@/lib/catalog";
import { prisma } from "@/lib/db";
import { citySlug, publicJobWhere } from "@/lib/jobs";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ pays: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const country = countryByCode((await params).pays);
  if (!country) return { title: "Pays introuvable" };
  return { title: `Emplois au ${country.name === "Niger" ? "Niger" : country.name}`, description: `Offres d'emploi au ${country.name}.` };
}

export default async function CountryPage({ params }: Props) {
  const country = countryByCode((await params).pays);
  if (!country) notFound();
  const jobs = await prisma.job.findMany({
    where: { AND: [publicJobWhere(), { country: country.code }] },
    orderBy: { postedAt: "desc" },
    take: 20,
  });
  const title = country.code === "niger" ? "Emplois au Niger" : `Emplois au ${country.name}`;
  return (
    <main id="contenu" className="wrap page stack">
      <p className="eyebrow">
        <a href="/offres">Toutes les offres</a>
      </p>
      <h1>{title}</h1>
      <div className="chips">
        {country.cities.map((city) => (
          <a key={city} className="chip" href={`/pays/${country.code}/${citySlug(city)}`}>
            {city}
          </a>
        ))}
      </div>
      {jobs.length === 0 ? <p>Aucune offre ouverte pour le moment.</p> : <div className="job-list">{jobs.map((job) => <JobCard key={job.id} job={job} />)}</div>}
      <p className="hint">Pays couverts : {countries.map((item) => item.name).join(", ")}.</p>
    </main>
  );
}
