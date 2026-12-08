import { JobCard } from "@/components/job-card";
import { SearchForm } from "@/components/fields";
import { brand } from "@/lib/brand";
import { countries, sectors } from "@/lib/catalog";
import { prisma } from "@/lib/db";
import { publicJobWhere } from "@/lib/jobs";

export const dynamic = "force-dynamic";

const quickSectors = ["sante", "numerique", "ong", "agriculture", "education", "energie"];

export default async function HomePage() {
  const [counts, latest] = await Promise.all([
    prisma.job.groupBy({
      by: ["country"],
      where: publicJobWhere(),
      _count: { _all: true },
    }),
    prisma.job.findMany({
      where: publicJobWhere(),
      orderBy: { postedAt: "desc" },
      take: 4,
    }),
  ]);
  const byCountry = new Map(counts.map((row) => [row.country, row._count._all]));

  return (
    <main id="contenu" className="wrap page stack">
      <section className="hero">
        <p className="eyebrow">{brand.region}</p>
        <h1>Trouvez un travail près de chez vous.</h1>
        <p className="lede">
          Des offres au Mali, au Burkina Faso et au Niger. Cherchez un métier, un pays et une ville, sans
          application à installer.
        </p>
        <SearchForm />
      </section>

      <section>
        <div className="section-head">
          <h2>Offres par pays</h2>
        </div>
        <div className="country-grid">
          {countries.map((country) => (
            <a key={country.code} className="country-card" href={`/pays/${country.code}`}>
              <strong>{byCountry.get(country.code) ?? 0}</strong>
              <span>{country.name}</span>
            </a>
          ))}
        </div>
      </section>

      <section>
        <div className="section-head">
          <h2>Secteurs</h2>
          <a href="/offres">Tout voir</a>
        </div>
        <div className="chips">
          {sectors
            .filter((sector) => quickSectors.includes(sector.code))
            .map((sector) => (
              <a key={sector.code} className="chip" href={`/offres?secteur=${sector.code}`}>
                {sector.label}
              </a>
            ))}
          <a className="chip" href="/offres?contrat=stage">
            Stages
          </a>
          <a className="chip" href="/offres?contrat=benevolat">
            Bénévolat
          </a>
        </div>
      </section>

      <section>
        <div className="section-head">
          <h2>Dernières offres</h2>
          <a href="/offres">Toutes les offres</a>
        </div>
        <div className="job-list">
          {latest.map((job) => (
            <JobCard key={job.id} job={job} />
          ))}
        </div>
      </section>
    </main>
  );
}
