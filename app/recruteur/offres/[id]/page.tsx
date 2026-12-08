import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { editJob, reviewApplication } from "@/app/actions";
import { CsrfField } from "@/components/csrf";
import { Notice } from "@/components/chrome";
import { JobFields } from "@/components/job-fields";
import { ApplicationBadge } from "@/components/state-badge";
import { fr } from "@/lib/i18n/fr";
import { getJobByRef } from "@/lib/jobs";
import { prisma } from "@/lib/db";
import { getAccount } from "@/lib/session";
import { one, postedLabel } from "@/lib/text";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Candidatures", robots: { index: false, follow: false } };

export default async function EmployerOfferPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const account = await getAccount();
  if (!account?.employer) redirect("/recruteur");
  const job = await getJobByRef((await params).id);
  if (!job || job.employerId !== account.employer.id) notFound();
  const raw = await searchParams;
  const applications = await prisma.application.findMany({
    where: { jobId: job.id },
    include: { candidate: true },
    orderBy: { createdAt: "desc" },
  });
  return (
    <main id="contenu" className="wrap page stack">
      <p className="eyebrow">
        <a href="/recruteur/tableau">Tableau</a>
      </p>
      <h1>{job.title}</h1>
      <Notice ok={one(raw.ok)} erreur={one(raw.erreur)} />
      <section className="stack">
        <h2>Candidatures ({applications.length})</h2>
        {job.applyMode !== "internal" ? (
          <p className="hint">Cette offre utilise un contact externe. Les candidatures sur le site ne sont pas ouvertes.</p>
        ) : null}
        {applications.length === 0 ? (
          <p className="panel">Aucune candidature pour le moment.</p>
        ) : (
          <div className="job-list">
            {applications.map((application) => (
              <article key={application.id} className="panel stack">
                <ApplicationBadge status={application.status} />
                <h3>{application.candidate.fullName}</h3>
                <p>
                  {application.candidate.headline} · {postedLabel(application.createdAt)}
                </p>
                {application.message ? <p>{application.message}</p> : null}
                <p>
                  <a href={`/fichiers/candidature/${application.id}`}>Télécharger le CV</a>
                </p>
                <form action={reviewApplication} className="actions">
                  <CsrfField />
                  <input type="hidden" name="id" value={application.id} />
                  <input type="hidden" name="offre" value={job.id} />
                  <select name="statut" defaultValue={application.status} aria-label="Statut">
                    {Object.entries(fr.applicationState).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <button className="btn btn-sahel" type="submit">
                    Enregistrer le statut
                  </button>
                </form>
              </article>
            ))}
          </div>
        )}
      </section>
      <section className="stack">
        <h2>Modifier l’offre</h2>
        <p className="hint">Une modification renvoie l’annonce en validation avant qu’elle reste visible.</p>
        <form className="form-grid panel" action={editJob} data-search="">
          <CsrfField />
          <input type="hidden" name="id" value={job.id} />
          <JobFields values={job} />
          <button className="btn btn-primary" type="submit">
            Enregistrer et renvoyer en validation
          </button>
        </form>
      </section>
    </main>
  );
}
