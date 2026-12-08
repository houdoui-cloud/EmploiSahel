import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { JobCard } from "@/components/job-card";
import { countryName, sectorLabel } from "@/lib/catalog";
import { prisma } from "@/lib/db";
import { publicJobWhere } from "@/lib/jobs";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const employer = await prisma.employerProfile.findUnique({ where: { slug: (await params).slug } });
  if (!employer) return { title: "Entreprise introuvable" };
  return { title: employer.name, description: employer.description.slice(0, 160) };
}

export default async function CompanyPage({ params }: Props) {
  const employer = await prisma.employerProfile.findUnique({ where: { slug: (await params).slug } });
  if (!employer) notFound();
  const jobs = await prisma.job.findMany({
    where: { AND: [publicJobWhere(), { employerId: employer.id }] },
    orderBy: { postedAt: "desc" },
  });
  return (
    <main id="contenu" className="wrap page stack">
      <header className="stack">
        {employer.logoKey ? (
          // Logo déposé par l'entreprise, déjà servi à taille fixe.
          // eslint-disable-next-line @next/next/no-img-element
          <img className="logo-thumb" src={`/fichiers/logo/${employer.id}`} alt="" />
        ) : null}
        <p className="eyebrow">{sectorLabel(employer.sector)}</p>
        <h1>{employer.name}</h1>
        <p className="job-meta">
          {employer.city}, {countryName(employer.country)}
        </p>
        <p>{employer.description}</p>
      </header>
      <section>
        <h2>Offres ouvertes</h2>
        {jobs.length === 0 ? <p>Aucune offre ouverte pour le moment.</p> : <div className="job-list">{jobs.map((job) => <JobCard key={job.id} job={job} />)}</div>}
      </section>
    </main>
  );
}
