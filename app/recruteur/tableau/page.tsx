import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { closeOffer, renewOffer } from "@/app/actions";
import { CsrfField } from "@/components/csrf";
import { LogoutButton, Notice } from "@/components/chrome";
import { JobStateBadge } from "@/components/state-badge";
import { countryName } from "@/lib/catalog";
import { prisma } from "@/lib/db";
import { jobState } from "@/lib/jobs";
import { getAccount } from "@/lib/session";
import { one } from "@/lib/text";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Tableau recruteur", robots: { index: false, follow: false } };

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const account = await getAccount();
  if (!account?.employer) redirect("/recruteur");
  const raw = await searchParams;
  const jobs = await prisma.job.findMany({
    where: { employerId: account.employer.id },
    include: { _count: { select: { applications: true } } },
    orderBy: { updatedAt: "desc" },
  });
  return (
    <main id="contenu" className="wrap page stack">
      <header className="section-head">
        <div>
          <p className="eyebrow">Recruteur</p>
          <h1>{account.employer.name}</h1>
          <p className="lede">
            <a href={`/entreprises/${account.employer.slug}`}>Page publique</a>
            {" · "}
            <a href="/recruteur/profil">Profil</a>
            {" · "}
            <a href="/publier">Nouvelle offre</a>
          </p>
        </div>
        <LogoutButton next="/recruteur" />
      </header>
      <Notice ok={one(raw.ok)} erreur={one(raw.erreur)} />
      {!account.emailVerifiedAt ? (
        <p className="notice err">
          Confirmez votre e-mail pour publier. <a href="/verifier">Renvoyer le lien</a>.
        </p>
      ) : null}
      {jobs.length === 0 ? (
        <p className="panel">Aucune offre pour le moment.</p>
      ) : (
        <div className="job-list">
          {jobs.map((job) => {
            const state = jobState(job);
            return (
              <article key={job.id} className="panel stack">
                <JobStateBadge job={job} />
                <h2>
                  <a href={`/recruteur/offres/${job.id}`}>{job.title}</a>
                </h2>
                <p className="job-meta">
                  {job.city}, {countryName(job.country)} · {job._count.applications} candidature
                  {job._count.applications > 1 ? "s" : ""}
                  {job.scamFlags ? ` · Signalé : ${job.scamFlags}` : ""}
                </p>
                <div className="actions">
                  <a className="btn btn-ghost" href={`/recruteur/offres/${job.id}`}>
                    Candidatures et modification
                  </a>
                  {state === "approved" ? (
                    <form action={closeOffer}>
                      <CsrfField />
                      <input type="hidden" name="id" value={job.id} />
                      <button className="btn btn-danger" type="submit">
                        Fermer
                      </button>
                    </form>
                  ) : null}
                  {state === "expired" || state === "closed" ? (
                    <form action={renewOffer}>
                      <CsrfField />
                      <input type="hidden" name="id" value={job.id} />
                      <button className="btn btn-sahel" type="submit">
                        Renouveler 30 jours
                      </button>
                    </form>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </main>
  );
}
