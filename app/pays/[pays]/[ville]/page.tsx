import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { JobCard } from "@/components/job-card";
import { countryByCode } from "@/lib/catalog";
import { prisma } from "@/lib/db";
import { citySlug, publicJobWhere } from "@/lib/jobs";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ pays: string; ville: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { pays, ville } = await params;
  const country = countryByCode(pays);
  const city = country?.cities.find((item) => citySlug(item) === ville);
  if (!country || !city) return { title: "Ville introuvable" };
  return { title: `Emplois à ${city}`, description: `Offres d'emploi à ${city}, ${country.name}.` };
}

export default async function CityPage({ params }: Props) {
  const { pays, ville } = await params;
  const country = countryByCode(pays);
  const city = country?.cities.find((item) => citySlug(item) === ville);
  if (!country || !city) notFound();
  const jobs = await prisma.job.findMany({
    where: { AND: [publicJobWhere(), { country: country.code, city }] },
    orderBy: { postedAt: "desc" },
  });
  return (
    <main id="contenu" className="wrap page stack">
      <p className="eyebrow">
        <a href={`/pays/${country.code}`}>{country.name}</a>
      </p>
      <h1>Emplois à {city}</h1>
      {jobs.length === 0 ? (
        <p>
          Aucune offre ouverte à {city}. <a href={`/offres?pays=${country.code}`}>Voir le pays</a>.
        </p>
      ) : (
        <div className="job-list">
          {jobs.map((job) => (
            <JobCard key={job.id} job={job} />
          ))}
        </div>
      )}
    </main>
  );
}
