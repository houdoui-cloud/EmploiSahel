import type { Metadata } from "next";
import { ApplicationBadge } from "@/components/state-badge";
import { Notice } from "@/components/chrome";
import { countryName } from "@/lib/catalog";
import { prisma } from "@/lib/db";
import { getAccount } from "@/lib/session";
import { one } from "@/lib/text";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Mes candidatures", robots: { index: false, follow: false } };

export default async function ApplicationsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = await searchParams;
  const account = await getAccount();
  if (!account?.candidate) {
    return (
      <main id="contenu" className="wrap page stack">
        <h1>Mes candidatures</h1>
        <p>
          <a className="btn btn-primary" href="/candidat">
            Connectez-vous
          </a>
        </p>
      </main>
    );
  }
  const applications = await prisma.application.findMany({
    where: { candidateId: account.candidate.id },
    include: { job: true },
    orderBy: { createdAt: "desc" },
  });
  return (
    <main id="contenu" className="wrap page stack">
      <header>
        <p className="eyebrow">Candidat</p>
        <h1>Mes candidatures</h1>
      </header>
      <Notice ok={one(raw.ok)} erreur={one(raw.erreur)} />
      {applications.length === 0 ? (
        <p className="panel">Aucune candidature pour le moment.</p>
      ) : (
        <div className="job-list">
          {applications.map((application) => (
            <article key={application.id} className="panel stack">
              <ApplicationBadge status={application.status} />
              <h2>
                <a href={`/offres/${application.job.slug}`}>{application.job.title}</a>
              </h2>
              <p>
                {application.job.company} · {application.job.city}, {countryName(application.job.country)}
              </p>
              {application.message ? <p>{application.message}</p> : null}
              <a href={`/fichiers/candidature/${application.id}`}>CV envoyé</a>
            </article>
          ))}
        </div>
      )}
    </main>
  );
}
